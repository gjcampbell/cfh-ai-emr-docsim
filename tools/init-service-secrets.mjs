import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const directory = path.join(root, 'deployments', 'local', 'secrets');
await mkdir(directory, { recursive: true });

async function readOrCreate(name, createValue) {
  const file = path.join(directory, name);
  try {
    const existing = (await readFile(file, 'utf8')).trim();
    if (!existing) throw new Error(`${name} secret file is empty.`);
    return existing;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const value = createValue();
  try {
    await writeFile(file, `${value}\n`, { flag: 'wx', mode: 0o600 });
    return value;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    return (await readFile(file, 'utf8')).trim();
  }
}

await readOrCreate('api_token', () => randomBytes(32).toString('base64url'));
const postgresPassword = await readOrCreate('postgres_password', () =>
  randomBytes(24).toString('base64url'),
);
await readOrCreate(
  'postgres_connection',
  () =>
    `postgresql://synthetic_service:${encodeURIComponent(postgresPassword)}@postgres:5432/synthetic_emr`,
);
await readOrCreate(
  'postgres_connection_host',
  () =>
    `postgresql://synthetic_service:${encodeURIComponent(postgresPassword)}@127.0.0.1:5432/synthetic_emr`,
);

process.stdout.write(`Local service secrets are initialized under ${directory}.\n`);
