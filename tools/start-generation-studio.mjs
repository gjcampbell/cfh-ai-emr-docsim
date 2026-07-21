import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const studioUrl = 'http://127.0.0.1:4310/generation-studio';
const healthUrl = 'http://127.0.0.1:4310/health';
const hostBridgeHealthUrl = 'http://127.0.0.1:4312/health';

function command(executable, arguments_, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, arguments_, {
      cwd: process.cwd(),
      stdio: 'inherit',
      windowsHide: true,
      ...options,
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${executable} ${arguments_.join(' ')} exited with code ${code}.`));
    });
  });
}

async function waitForStudio(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  let lastDetail = 'The API has not answered yet.';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(healthUrl);
      const body = await response.text();
      if (response.ok) return;
      lastDetail = `Health returned ${response.status}: ${body}`;
    } catch (error) {
      lastDetail = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Generation Studio did not become ready within 3 minutes. ${lastDetail}`);
}

async function bridgeToken() {
  return (
    await readFile(path.join(process.cwd(), 'deployments', 'local', 'secrets', 'api_token'), 'utf8')
  ).trim();
}

async function bridgeIsReady(token) {
  try {
    const response = await fetch(hostBridgeHealthUrl, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(1_000),
    });
    return response.ok && (await response.text()) === 'synthetic-emr-studio-host-folder-bridge';
  } catch {
    return false;
  }
}

async function ensureHostFolderBridge(token) {
  if (await bridgeIsReady(token)) return;
  const tsxCli = fileURLToPath(import.meta.resolve('tsx/cli'));
  const child = spawn(process.execPath, [tsxCli, 'apps/generator-api/src/host-folder-bridge.ts'], {
    cwd: process.cwd(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await bridgeIsReady(token)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('The host folder bridge did not become ready.');
}

function openStudio() {
  const target =
    process.platform === 'win32'
      ? { executable: 'explorer.exe', arguments: [studioUrl] }
      : process.platform === 'darwin'
        ? { executable: 'open', arguments: [studioUrl] }
        : { executable: 'xdg-open', arguments: [studioUrl] };
  const child = spawn(target.executable, target.arguments, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  child.once('error', () => {
    process.stdout.write(`Open ${studioUrl} in your browser.\n`);
  });
}

try {
  process.stdout.write('Preparing the local Generation Studio…\n');
  await command(process.execPath, ['tools/init-service-secrets.mjs']);
  await ensureHostFolderBridge(await bridgeToken());
  await command('docker', ['compose', 'up', '-d', '--build', '--remove-orphans']);
  process.stdout.write('Waiting for the API and document services…\n');
  await waitForStudio();
  process.stdout.write(`\nGeneration Studio is ready: ${studioUrl}\n`);
  process.stdout.write('View service logs: pnpm ui:logs\n');
  process.stdout.write('Stop the local services: pnpm ui:stop\n\n');
  if (!process.argv.includes('--no-open')) openStudio();
} catch (error) {
  process.stderr.write(
    `\nUnable to start Generation Studio: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.stderr.write('Check Docker Desktop, then run `pnpm ui:logs` for service details.\n');
  process.exitCode = 1;
}
