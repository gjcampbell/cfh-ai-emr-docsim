import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

function command(executable, arguments_) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, arguments_, {
      cwd: process.cwd(),
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${executable} ${arguments_.join(' ')} exited with code ${code}.`));
    });
  });
}

async function stopHostBridge() {
  try {
    const token = (
      await readFile(
        path.join(process.cwd(), 'deployments', 'local', 'secrets', 'api_token'),
        'utf8',
      )
    ).trim();
    await fetch('http://127.0.0.1:4312/shutdown', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2_000),
    });
  } catch {
    // The companion may already be stopped; Docker services still need to be stopped.
  }
}

try {
  await command('docker', ['compose', 'down', '--remove-orphans']);
  await stopHostBridge();
} catch (error) {
  process.stderr.write(
    `Unable to stop Generation Studio: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
