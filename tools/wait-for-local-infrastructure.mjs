import { spawn } from 'node:child_process';

const checks = [
  {
    name: 'PostgreSQL',
    arguments: [
      'compose',
      'exec',
      '-T',
      'postgres',
      'pg_isready',
      '-U',
      'synthetic_service',
      '-d',
      'synthetic_emr',
    ],
  },
  {
    name: 'OpenTelemetry Collector',
    arguments: ['compose', 'exec', '-T', 'otel-collector', '/otelcol-contrib', 'components'],
  },
];

function succeeds(arguments_) {
  return new Promise((resolve) => {
    const child = spawn('docker', arguments_, {
      cwd: process.cwd(),
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', () => resolve(false));
    child.once('exit', (code) => resolve(code === 0));
  });
}

async function waitFor(check, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await succeeds(check.arguments)) {
      process.stdout.write(`${check.name} is ready.\n`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`${check.name} did not become ready within 2 minutes.`);
}

for (const check of checks) {
  await waitFor(check);
}
