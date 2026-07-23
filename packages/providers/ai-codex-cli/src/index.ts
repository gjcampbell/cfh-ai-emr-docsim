import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Ajv } from 'ajv';

import { sha256 } from '@synthetic-emr/domain-kernel';
import {
  LanguageModelProvider,
  ProviderError,
  type LanguageModelRequest,
  type LanguageModelResponse,
  type ProviderCapabilities,
} from '@synthetic-emr/provider-contracts';

export interface CodexCliConfiguration {
  readonly executable: string;
  readonly model: string | null;
  readonly reasoningEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  readonly timeoutMs: number;
}

export function codexGenerationArguments(
  schemaPath: string,
  resultPath: string,
  model: string | null,
  reasoningEffort: CodexCliConfiguration['reasoningEffort'],
): string[] {
  const args = [
    'exec',
    '-',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--strict-config',
    '--sandbox',
    'read-only',
    '-c',
    'approval_policy="never"',
    '-c',
    'web_search="disabled"',
    '-c',
    `model_reasoning_effort="${reasoningEffort}"`,
    '--output-schema',
    schemaPath,
    '--output-last-message',
    resultPath,
  ];
  if (model) args.push('--model', model);
  return args;
}

interface ProcessResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

function safeCodexDiagnostic(stderr: string): string {
  const detail = stderr
    .split(/\r?\n/)
    .filter((line) => /(?:error|invalid|schema|unsupported)/i.test(line))
    .slice(-2)
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 800);
  return detail ? ` ${detail}` : '';
}

const inheritedEnvironmentKeys = [
  'APPDATA',
  'CODEX_HOME',
  'COMSPEC',
  'HOME',
  'LOCALAPPDATA',
  'NO_COLOR',
  'PATH',
  'PATHEXT',
  'RUST_LOG',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'WINDIR',
] as const;

export function sanitizedCodexEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = {};
  for (const key of inheritedEnvironmentKeys) {
    const value = source[key];
    if (value !== undefined) sanitized[key] = value;
  }
  return sanitized;
}

function execute(
  executable: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly stdin?: string; readonly timeoutMs: number },
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: sanitizedCodexEnvironment(process.env),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new ProviderError('ProviderTimeoutError', 'Codex CLI timed out.', true));
    }, options.timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.stderr.on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new ProviderError('ProviderUnavailableError', error.message, false));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? -1, stdout, stderr });
    });
    child.stdin.end(options.stdin ?? '');
  });
}

export class CodexCliLanguageModelProvider extends LanguageModelProvider {
  public constructor(private readonly configuration: CodexCliConfiguration) {
    super();
  }

  override async generateStructured<T>(
    request: LanguageModelRequest,
  ): Promise<LanguageModelResponse<T>> {
    const started = performance.now();
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'synthetic-emr-codex-'));
    try {
      const initialized = await execute('git', ['init', '--quiet'], {
        cwd: workspace,
        timeoutMs: 10_000,
      });
      if (initialized.exitCode !== 0) {
        throw new ProviderError(
          'ProviderConfigurationError',
          'Unable to initialize isolated Codex workspace.',
          false,
        );
      }
      const schemaPath = path.join(workspace, 'output.schema.json');
      const resultPath = path.join(workspace, 'result.json');
      await writeFile(schemaPath, JSON.stringify(request.outputSchema, null, 2), 'utf8');
      const args = codexGenerationArguments(
        schemaPath,
        resultPath,
        this.configuration.model,
        this.configuration.reasoningEffort,
      );
      const processResult = await execute(this.configuration.executable, args, {
        cwd: workspace,
        stdin: request.prompt,
        timeoutMs: Math.min(request.timeoutMs, this.configuration.timeoutMs),
      });
      if (processResult.exitCode !== 0) {
        throw new ProviderError(
          'ProviderExecutionError',
          `Codex CLI exited ${processResult.exitCode}.${safeCodexDiagnostic(processResult.stderr)}`,
          true,
        );
      }
      const value = JSON.parse(await readFile(resultPath, 'utf8')) as T;
      const validator = new Ajv({ allErrors: true, strict: true }).compile(request.outputSchema);
      if (!validator(value)) {
        throw new ProviderError(
          'ProviderResponseValidationError',
          `Codex CLI result failed local schema validation: ${JSON.stringify(validator.errors)}`,
          false,
        );
      }
      const version = await this.version(workspace);
      return {
        value,
        provider: 'codex-cli',
        providerVersion: version,
        model: this.configuration.model,
        promptHash: sha256(request.prompt),
        schemaHash: sha256(request.outputSchema),
        durationMs: Math.round(performance.now() - started),
        cached: false,
      };
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      const version = await this.version(process.cwd());
      return { healthy: true, detail: `Codex CLI ${version} is available.` };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  override getCapabilities(): ProviderCapabilities {
    return {
      structuredOutput: true,
      textOutput: true,
      deterministic: false,
      networkPolicy: ['offline'],
    };
  }

  private async version(cwd: string): Promise<string> {
    const result = await execute(this.configuration.executable, ['--version'], {
      cwd,
      timeoutMs: 10_000,
    });
    if (result.exitCode !== 0) {
      throw new ProviderError('ProviderUnavailableError', 'Codex CLI version check failed.', false);
    }
    return result.stdout.trim();
  }
}
