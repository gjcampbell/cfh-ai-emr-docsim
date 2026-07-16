import { access, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { sha256, stableStringify } from '@synthetic-emr/domain-kernel';
import { ArtifactStore } from '@synthetic-emr/provider-contracts';

export class FilesystemArtifactStore extends ArtifactStore {
  public constructor(private readonly rootDirectory: string) {
    super();
  }

  override async prepareDirectory(relativePath: string): Promise<void> {
    const target = this.safePath(relativePath);
    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
  }

  override async publishDirectory(
    stagingRelativePath: string,
    finalRelativePath: string,
  ): Promise<void> {
    const staging = this.safePath(stagingRelativePath);
    const final = this.safePath(finalRelativePath);
    const backup = this.safePath(`${finalRelativePath}.backup-${process.pid}`);
    const publishable = this.safePath(`${finalRelativePath}.publish-${process.pid}`);
    await mkdir(path.dirname(final), { recursive: true });
    await rm(backup, { recursive: true, force: true });
    await rm(publishable, { recursive: true, force: true });
    // Copy into an unheld directory before the atomic swap. On Windows, a PDF
    // reader can briefly retain a handle that prevents renaming the staging
    // directory even though all of its files are readable and complete.
    await cp(staging, publishable, { recursive: true, force: false, errorOnExist: true });
    const finalExists = await this.pathExists(final);
    if (finalExists) {
      await cp(final, backup, { recursive: true, force: false, errorOnExist: true });
      await rm(final, { recursive: true, force: true });
    }
    try {
      await cp(publishable, final, { recursive: true, force: false, errorOnExist: true });
    } catch (error) {
      await rm(final, { recursive: true, force: true });
      if (finalExists && (await this.pathExists(backup))) {
        await cp(backup, final, { recursive: true, force: false, errorOnExist: true });
      }
      throw error;
    }
    await rm(staging, { recursive: true, force: true });
    await rm(publishable, { recursive: true, force: true });
    await rm(backup, { recursive: true, force: true });
  }

  override async discardDirectory(relativePath: string): Promise<void> {
    await rm(this.safePath(relativePath), { recursive: true, force: true });
  }

  override async writeJson(relativePath: string, value: unknown): Promise<string> {
    await this.atomicWrite(
      relativePath,
      `${JSON.stringify(JSON.parse(stableStringify(value)), null, 2)}\n`,
    );
    return sha256(value);
  }

  override async writeText(relativePath: string, value: string): Promise<string> {
    await this.atomicWrite(relativePath, value);
    return sha256(value);
  }

  override async writeBytes(relativePath: string, value: Uint8Array): Promise<string> {
    await this.atomicWrite(relativePath, value);
    return sha256(Array.from(value));
  }

  override async readJson<T>(relativePath: string): Promise<T> {
    return JSON.parse(await readFile(this.safePath(relativePath), 'utf8')) as T;
  }

  override async exists(relativePath: string): Promise<boolean> {
    try {
      await access(this.safePath(relativePath));
      return true;
    } catch {
      return false;
    }
  }

  private safePath(relativePath: string): string {
    const root = path.resolve(this.rootDirectory);
    const target = path.resolve(root, relativePath);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error(`Artifact path escapes configured root: ${relativePath}`);
    }
    return target;
  }

  private async atomicWrite(relativePath: string, value: string | Uint8Array): Promise<void> {
    const target = this.safePath(relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, value);
    await rename(temporary, target);
  }

  private async pathExists(target: string): Promise<boolean> {
    try {
      await access(target);
      return true;
    } catch {
      return false;
    }
  }
}
