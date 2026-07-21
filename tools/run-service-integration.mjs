import { spawnSync } from 'node:child_process';

const pnpmScript = process.env.npm_execpath;
if (!pnpmScript) throw new Error('pnpm executable path is unavailable.');
for (const packageName of [
  '@synthetic-emr/persistence-postgres',
  '@synthetic-emr/run-bundle-publisher-filesystem',
]) {
  const result = spawnSync(process.execPath, [pnpmScript, '--filter', packageName, 'test'], {
    stdio: 'inherit',
    env: { ...process.env, SYNTHETICEMR_SERVICE_INTEGRATION: '1' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
