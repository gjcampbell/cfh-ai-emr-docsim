import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { sha256 } from '@synthetic-emr/domain-kernel';
import { EvidenceStore, ProviderError } from '@synthetic-emr/provider-contracts';

export class FilesystemEvidenceStore extends EvidenceStore {
  private readonly root: string;

  public constructor(root: string) {
    super();
    this.root = path.resolve(root);
  }

  private target(relativePath: string): string {
    const target = path.resolve(this.root, relativePath);
    if (!target.startsWith(`${this.root}${path.sep}`)) {
      throw new ProviderError(
        'ResearchPolicyError',
        'Evidence path escapes its store root.',
        false,
      );
    }
    return target;
  }

  override async putJson(relativePath: string, value: unknown): Promise<string> {
    const target = this.target(relativePath);
    const contentHash = sha256(value);
    try {
      const existing = JSON.parse(await readFile(target, 'utf8')) as unknown;
      if (sha256(existing) !== contentHash) {
        throw new ProviderError(
          'EvidenceConflictError',
          `Immutable evidence path already contains different content: ${relativePath}.`,
          false,
        );
      }
      return contentHash;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
    return contentHash;
  }

  override async readJson<T>(relativePath: string): Promise<T> {
    return JSON.parse(await readFile(this.target(relativePath), 'utf8')) as T;
  }

  override async exists(relativePath: string): Promise<boolean> {
    try {
      await readFile(this.target(relativePath));
      return true;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }
}
