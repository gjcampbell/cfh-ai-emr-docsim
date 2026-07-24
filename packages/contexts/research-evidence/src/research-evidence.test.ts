import { describe, expect, it } from 'vitest';

import type { ProfileEvidenceSet, ResearchSource, ResearchTask } from '@synthetic-emr/contracts';

import {
  assertEvidenceSet,
  assertResearchTaskPolicy,
  changedSourceIds,
  researchEnvelope,
} from './index.js';

const task: ResearchTask = {
  schemaVersion: '1.0',
  taskId: 'research-task-example',
  requestedAt: '2026-07-16T00:00:00.000Z',
  purpose: 'vendor-profile-public-evidence',
  networkPolicy: 'research-allowlist',
  dataClassification: 'public-evidence',
  allowedDomains: ['docs.example.test'],
  patientDataIncluded: false,
  sources: [
    {
      sourceId: 'source-example',
      url: 'https://docs.example.test/public',
      publisher: 'Example',
      sourceType: 'official-product-documentation',
      licenseNote: 'Public documentation; metadata and hash only.',
    },
  ],
};

const source: ResearchSource = {
  schemaVersion: '1.0',
  sourceId: 'source-example',
  canonicalUrl: 'https://docs.example.test/public',
  publisher: 'Example',
  sourceType: 'official-product-documentation',
  officialDomain: 'docs.example.test',
  retrievedAt: task.requestedAt,
  licenseNote: 'Public documentation; metadata and hash only.',
  redistributionPolicy: 'metadata-and-hash-only',
  accessStatus: 'captured',
  snapshot: {
    snapshotId: 'snapshot-example',
    contentHash: 'a'.repeat(64),
    mediaType: 'text/html',
    byteLength: 10,
    contentStored: false,
  },
};

const evidence: ProfileEvidenceSet = {
  schemaVersion: '1.0',
  evidenceSetId: 'evidence-set-example',
  profileId: 'generic-post-acute-v1',
  profileVersion: '1.0.0',
  createdAt: task.requestedAt,
  reviewStatus: 'repository-reviewed-public-evidence',
  sourceIds: [source.sourceId],
  claims: [
    {
      claimId: 'claim-example',
      propertyPath: '/presentation/eyebrow',
      statement: 'A repository-authored generic label is used.',
      classification: 'public-evidence',
      confidence: 'high',
      citations: [
        {
          sourceId: source.sourceId,
          snapshotId: source.snapshot.snapshotId,
          locator: 'Public section',
        },
      ],
    },
  ],
};

describe('research evidence', () => {
  it('enforces allowlisted public sources and exact snapshot citations', () => {
    expect(() => assertResearchTaskPolicy(task)).not.toThrow();
    expect(() => assertEvidenceSet(evidence, [source])).not.toThrow();
  });

  it('detects source drift by immutable byte hash', () => {
    const changed: ResearchSource = {
      ...source,
      snapshot: { ...source.snapshot, contentHash: 'b'.repeat(64) },
    };
    expect(changedSourceIds([source], [changed])).toEqual(['source-example']);
  });

  it('rejects non-allowlisted sources', () => {
    expect(() =>
      assertResearchTaskPolicy({
        ...task,
        sources: [{ ...task.sources[0]!, url: 'https://untrusted.example.test/public' }],
      }),
    ).toThrow(/allowlisted/);
  });

  it('accepts offline user-supplied vendor documents and preserves confidential classification', () => {
    const userSuppliedTask: ResearchTask = {
      ...task,
      taskId: 'research-task-user-supplied-example',
      purpose: 'vendor-profile-user-supplied-evidence',
      networkPolicy: 'offline-user-supplied',
      dataClassification: 'customer-authorized-confidential',
      allowedDomains: [],
      sources: [
        {
          sourceId: 'source-user-supplied-example',
          url: 'user-supplied://vendor.example/reference.pdf',
          publisher: 'Example Vendor',
          sourceType: 'user-supplied-official-document',
          licenseNote: 'User-authorized metadata and hash only; source bytes are not retained.',
        },
      ],
    };

    expect(() => assertResearchTaskPolicy(userSuppliedTask)).not.toThrow();
    expect(
      researchEnvelope(userSuppliedTask, 'example', { retained: false }, 'c'.repeat(64)),
    ).toMatchObject({
      dataClassification: 'customer-authorized-confidential',
      scope: { researchTaskId: userSuppliedTask.taskId },
    });
  });
});
