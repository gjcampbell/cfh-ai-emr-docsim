import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type {
  ArtifactEnvelope,
  RunBundleManifest,
  ScenarioSpecification,
  TargetedVariantRequest,
} from '@synthetic-emr/contracts';
import { validateBundle } from '@synthetic-emr/generator-cli';
import {
  GenerationWorkCoordinator,
  type ClaimedGenerationWork,
} from '@synthetic-emr/productization';
import type {
  RunBundlePublisher,
  TenantWorkspaceScope,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';
import type { SchemaRegistry } from '@synthetic-emr/schema-registry';

interface BundleResult {
  readonly relativeDirectory: string;
  readonly manifest: RunBundleManifest;
}

export interface GenerationEngine {
  generate(
    scenario: ScenarioSpecification,
    targetedVariantRequest?: TargetedVariantRequest,
  ): Promise<readonly BundleResult[]>;
}

export interface WorkerExecutionOptions {
  readonly application: GenerationEngine;
  readonly coordinator: GenerationWorkCoordinator;
  readonly queue: WorkQueue;
  readonly publisher: RunBundlePublisher;
  readonly schemas: SchemaRegistry;
  readonly scope: TenantWorkspaceScope;
  readonly workerId: string;
  readonly outputRootDirectory: string;
  readonly leaseSeconds: number;
  readonly heartbeatSeconds: number;
  readonly now: () => string;
}

export type WorkerExecutionResult = 'completed' | 'failed' | 'idle';

function localBundle(root: string, relativeDirectory: string): string {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, relativeDirectory);
  if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Generated bundle path escapes the configured worker scratch root.');
  }
  return target;
}

function generationError(error: unknown): NonNullable<ClaimedGenerationWork['item']['lastError']> {
  const message = error instanceof Error ? error.message : String(error);
  const retryable = /timeout|temporar|unavailable|rate.?limit|connection|ECONN/i.test(message);
  return {
    type: error instanceof Error ? error.name : 'GenerationExecutionError',
    message,
    retryable,
  };
}

export async function executeOne(options: WorkerExecutionOptions): Promise<WorkerExecutionResult> {
  const claimed = await options.coordinator.claim({
    scope: options.scope,
    workerId: options.workerId,
    now: options.now(),
    leaseSeconds: options.leaseSeconds,
  });
  if (!claimed) return 'idle';

  let stopped = false;
  let heartbeatFailure: unknown = null;
  let heartbeats = Promise.resolve();
  const timer = setInterval(() => {
    heartbeats = heartbeats.then(async () => {
      if (stopped || heartbeatFailure) return;
      try {
        await options.queue.heartbeat(
          options.scope,
          claimed.item.workItemId,
          options.workerId,
          options.now(),
          options.leaseSeconds,
        );
      } catch (error) {
        heartbeatFailure = error;
      }
    });
  }, options.heartbeatSeconds * 1000);
  timer.unref();

  try {
    const results = await options.application.generate(
      claimed.item.scenario,
      claimed.item.targetedVariantRequest,
    );
    const locators = [];
    for (const result of results) {
      if (heartbeatFailure) throw heartbeatFailure;
      const directory = localBundle(options.outputRootDirectory, result.relativeDirectory);
      await validateBundle(directory, options.schemas);
      const envelope = JSON.parse(
        await readFile(path.join(directory, 'manifest.json'), 'utf8'),
      ) as ArtifactEnvelope<RunBundleManifest>;
      locators.push(
        await options.publisher.publish({
          ...options.scope,
          runId: result.manifest.runId,
          localBundleDirectory: directory,
          manifestContentHash: envelope.contentHash,
          publishedAt: options.now(),
        }),
      );
    }
    stopped = true;
    clearInterval(timer);
    await heartbeats;
    if (heartbeatFailure) throw heartbeatFailure;
    await options.coordinator.complete({
      claimed,
      workerId: options.workerId,
      now: options.now(),
      bundleLocators: locators,
    });
    return 'completed';
  } catch (error) {
    stopped = true;
    clearInterval(timer);
    await heartbeats;
    try {
      await options.coordinator.fail({
        claimed,
        workerId: options.workerId,
        now: options.now(),
        error: generationError(error),
      });
    } catch {
      // Lease loss is already recoverable through queue expiry; do not overwrite another worker.
    }
    return 'failed';
  }
}
