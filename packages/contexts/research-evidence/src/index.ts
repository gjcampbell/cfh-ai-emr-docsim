import type {
  ProfileEvidenceSet,
  ResearchArtifactEnvelope,
  ResearchSource,
  ResearchTask,
} from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

export function assertResearchTaskPolicy(task: ResearchTask): void {
  if (task.patientDataIncluded) throw new Error('Research tasks must not contain patient data.');
  if (task.purpose === 'vendor-profile-user-supplied-evidence') {
    if (
      task.networkPolicy !== 'offline-user-supplied' ||
      task.dataClassification !== 'customer-authorized-confidential' ||
      task.allowedDomains.length !== 0
    ) {
      throw new Error(
        'User-supplied evidence tasks must be offline, confidential, and have no network allowlist.',
      );
    }
    for (const source of task.sources) {
      const url = new URL(source.url);
      if (
        url.protocol !== 'user-supplied:' ||
        source.sourceType !== 'user-supplied-official-document'
      ) {
        throw new Error(
          `User-supplied evidence must use a user-supplied locator and source type: ${source.sourceId}`,
        );
      }
      if (url.username || url.password) {
        throw new Error(`Research source URL must not contain credentials: ${source.sourceId}`);
      }
    }
  } else {
    if (
      task.networkPolicy !== 'research-allowlist' ||
      task.dataClassification !== 'public-evidence' ||
      task.allowedDomains.length === 0
    ) {
      throw new Error(
        'Public-evidence tasks must use the network allowlist and public-evidence classification.',
      );
    }
    const allowed = new Set(task.allowedDomains.map((domain) => domain.toLowerCase()));
    for (const source of task.sources) {
      const url = new URL(source.url);
      if (url.protocol === 'repository:') {
        if (source.sourceType !== 'repository-design-authority') {
          throw new Error(
            `Only repository design authorities may use repository URLs: ${source.sourceId}`,
          );
        }
      } else if (url.protocol !== 'https:') {
        throw new Error(`Research source must use HTTPS or a repository locator: ${source.url}`);
      }
      if (!allowed.has(url.hostname.toLowerCase())) {
        throw new Error(`Research source domain is not explicitly allowlisted: ${url.hostname}`);
      }
      if (url.username || url.password) {
        throw new Error(`Research source URL must not contain credentials: ${source.sourceId}`);
      }
    }
  }
  const sourceIds = task.sources.map((source) => source.sourceId);
  if (new Set(sourceIds).size !== sourceIds.length) {
    throw new Error('Research task source IDs must be unique.');
  }
}

export function assertEvidenceSet(
  evidenceSet: ProfileEvidenceSet,
  sources: readonly ResearchSource[],
): void {
  const sourceById = new Map(sources.map((source) => [source.sourceId, source]));
  const claimIds = evidenceSet.claims.map((claim) => claim.claimId);
  if (new Set(claimIds).size !== claimIds.length) {
    throw new Error('Evidence claim IDs must be unique.');
  }
  if (new Set(evidenceSet.sourceIds).size !== evidenceSet.sourceIds.length) {
    throw new Error('Evidence-set source IDs must be unique.');
  }
  const userSupplied = evidenceSet.reviewStatus === 'repository-reviewed-user-supplied-evidence';
  if (
    evidenceSet.claims.some(
      (claim) =>
        claim.classification !== 'interpretation' &&
        (claim.classification === 'user-supplied-evidence') !== userSupplied,
    )
  ) {
    throw new Error('Evidence claim classification does not match the evidence-set review status.');
  }
  for (const sourceId of evidenceSet.sourceIds) {
    const source = sourceById.get(sourceId);
    if (!source) throw new Error(`Evidence set references unknown source ${sourceId}.`);
    if ((source.sourceType === 'user-supplied-official-document') !== userSupplied) {
      throw new Error('Evidence source type does not match the evidence-set review status.');
    }
  }
  for (const claim of evidenceSet.claims) {
    for (const citation of claim.citations) {
      const source = sourceById.get(citation.sourceId);
      if (!source)
        throw new Error(`Claim ${claim.claimId} cites unknown source ${citation.sourceId}.`);
      if (!evidenceSet.sourceIds.includes(citation.sourceId)) {
        throw new Error(`Claim ${claim.claimId} cites a source outside its evidence set.`);
      }
      if (source.snapshot.snapshotId !== citation.snapshotId) {
        throw new Error(`Claim ${claim.claimId} cites a snapshot that is not currently locked.`);
      }
    }
  }
}

export function changedSourceIds(
  previous: readonly ResearchSource[],
  current: readonly ResearchSource[],
): string[] {
  const previousHashes = new Map(
    previous.map((source) => [source.sourceId, source.snapshot.contentHash]),
  );
  return current
    .filter(
      (source) =>
        previousHashes.has(source.sourceId) &&
        previousHashes.get(source.sourceId) !== source.snapshot.contentHash,
    )
    .map((source) => source.sourceId)
    .sort();
}

export function researchEnvelope<T>(
  task: ResearchTask,
  artifactType: string,
  data: T,
  configurationHash: string,
  sourceArtifactIds: readonly string[] = [],
): ResearchArtifactEnvelope<T> {
  const contentHash = sha256(data);
  return {
    schemaVersion: '2.0',
    artifactId: syntheticId('research-artifact', {
      taskId: task.taskId,
      artifactType,
      contentHash,
    }),
    artifactType,
    createdAt: task.requestedAt,
    contentHash,
    producer: 'synthetic-emr-factory-research',
    producerVersion: '0.3.0',
    sourceArtifactIds,
    configurationHash,
    scope: { kind: 'research', researchTaskId: task.taskId },
    dataClassification: task.dataClassification,
    data,
  };
}

export function validateResearchArtifacts(
  schemas: SchemaRegistry,
  task: ResearchTask,
  sources: readonly ResearchSource[],
  evidenceSet?: ProfileEvidenceSet,
): void {
  schemas.assert(SchemaIds.researchTask, task);
  assertResearchTaskPolicy(task);
  for (const source of sources) schemas.assert(SchemaIds.researchSource, source);
  if (evidenceSet) {
    schemas.assert(SchemaIds.profileEvidenceSet, evidenceSet);
    assertEvidenceSet(evidenceSet, sources);
  }
}
