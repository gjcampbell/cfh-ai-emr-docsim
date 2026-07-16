import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const directory = path.join(root, 'deployments', 'local', 'secrets');
await mkdir(directory, { recursive: true });

const postgresPassword = randomBytes(24).toString('base64url');
const values = {
  api_token: randomBytes(32).toString('base64url'),
  postgres_password: postgresPassword,
  postgres_connection: `postgresql://synthetic_service:${encodeURIComponent(postgresPassword)}@postgres:5432/synthetic_emr`,
  minio_access_key: `synlocal${randomBytes(8).toString('hex')}`,
  minio_secret_key: randomBytes(32).toString('base64url'),
};

for (const [name, value] of Object.entries(values)) {
  const file = path.join(directory, name);
  try {
    await writeFile(file, `${value}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
}

process.stdout.write(`Local service secrets are initialized under ${directory}.\n`);
