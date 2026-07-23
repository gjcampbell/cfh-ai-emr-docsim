#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { realpath, readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { CodexCliLanguageModelProvider } from '@synthetic-emr/ai-codex-cli';
import { loadConfiguration } from '@synthetic-emr/configuration';
import type { LanguageModelRequest } from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const bridgeHost = '127.0.0.1';
const bridgePort = 4312;
const maximumBodyBytes = 1_048_576;

function authorized(request: IncomingMessage, token: string): boolean {
  const supplied = Buffer.from(request.headers.authorization ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function requestBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maximumBodyBytes) throw new Error('The host bridge request is too large.');
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export async function resolveHostOutputDirectory(
  outputRoot: string,
  relativePath: string,
): Promise<string> {
  const segments = relativePath.split('/');
  if (
    ![4, 5].includes(segments.length) ||
    segments.some(
      (segment) => segment === '.' || segment === '..' || !/^[A-Za-z0-9._-]+$/.test(segment),
    ) ||
    segments.at(-2) !== 'documents' ||
    segments.at(-1) !== 'pdf'
  ) {
    throw new Error('The requested path is not a bundle PDF directory.');
  }
  const [resolvedRoot, resolvedTarget] = await Promise.all([
    realpath(path.resolve(outputRoot)),
    realpath(path.resolve(outputRoot, ...segments)),
  ]);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('The requested folder resolves outside the shared output repository.');
  }
  if (!(await stat(resolvedTarget)).isDirectory()) {
    throw new Error('The requested bundle PDF path is not a directory.');
  }
  return resolvedTarget;
}

async function openDirectory(directory: string): Promise<void> {
  const command =
    process.platform === 'win32'
      ? { executable: 'explorer.exe', arguments: [directory] }
      : process.platform === 'darwin'
        ? { executable: 'open', arguments: [directory] }
        : { executable: 'xdg-open', arguments: [directory] };
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command.executable, command.arguments, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function text(response: ServerResponse, statusCode: number, value: string): void {
  response.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(value);
}

function json(response: ServerResponse, statusCode: number, value: unknown): void {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(value)}\n`);
}

export async function main(): Promise<void> {
  const repositoryRoot = process.cwd();
  const outputRoot = path.join(repositoryRoot, 'output', 'runs');
  const token = (
    await readFile(
      path.join(repositoryRoot, 'deployments', 'local', 'secrets', 'api_token'),
      'utf8',
    )
  ).trim();
  if (!token) throw new Error('The local Studio host-bridge token is empty.');
  const configuration = await loadConfiguration(repositoryRoot);
  const schemas = await SchemaRegistry.load(repositoryRoot);
  const languageModel = new CodexCliLanguageModelProvider(configuration.ai.codexCli);

  const server = createServer(async (request, response) => {
    try {
      if (!authorized(request, token)) {
        text(response, 401, 'Unauthorized.');
        return;
      }
      const url = new URL(request.url ?? '/', `http://${bridgeHost}:${bridgePort}`);
      if (request.method === 'GET' && url.pathname === '/health') {
        text(response, 200, 'synthetic-emr-studio-host-folder-bridge');
        return;
      }
      if (request.method === 'POST' && url.pathname === '/shutdown') {
        response.writeHead(204);
        response.end();
        server.close();
        return;
      }
      if (request.method === 'POST' && url.pathname === '/reveal') {
        const body = await requestBody(request);
        if (
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          Object.keys(body).length !== 1 ||
          typeof (body as { readonly relativePath?: unknown }).relativePath !== 'string'
        ) {
          throw new Error('The folder reveal request is invalid.');
        }
        const directory = await resolveHostOutputDirectory(
          outputRoot,
          (body as { readonly relativePath: string }).relativePath,
        );
        await openDirectory(directory);
        response.writeHead(204);
        response.end();
        return;
      }
      if (request.method === 'GET' && url.pathname === '/language-model/health') {
        json(response, 200, await languageModel.healthCheck());
        return;
      }
      if (request.method === 'POST' && url.pathname === '/language-model') {
        const value = await requestBody(request);
        const validation = schemas.validate(SchemaIds.languageModelRequest, value);
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        const languageModelRequest = value as LanguageModelRequest;
        if (
          ![
            'patient-profile-authoring',
            'scenario-authoring',
            'targeted-variant-authoring',
          ].includes(languageModelRequest.taskType)
        ) {
          throw new Error('The local host bridge only permits synthetic authoring tasks.');
        }
        json(response, 200, await languageModel.generateStructured(languageModelRequest));
        return;
      }
      text(response, 404, 'Not found.');
    } catch (error) {
      text(response, 400, error instanceof Error ? error.message : String(error));
    }
  });

  server.listen(bridgePort, bridgeHost, () => {
    process.stdout.write(
      `Generation Studio host folder bridge listening on ${bridgeHost}:${bridgePort}.\n`,
    );
  });
  const shutdown = (): void => {
    server.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
