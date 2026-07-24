import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type {
  DocumentAst,
  ProfileEvidenceSet,
  ResearchArtifactEnvelope,
  ResearchSource,
  VendorProfile,
  VendorProfileLock,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';

import { VendorProfileService } from './index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

async function json<T>(relativePath: string): Promise<T> {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8')) as T;
}

async function fixture(profileName: string, sourcePaths: readonly string[]) {
  const profile = await json<VendorProfile>(`catalogs/vendor-profiles/${profileName}.json`);
  const evidence = await json<ResearchArtifactEnvelope<ProfileEvidenceSet>>(
    `vendor-evidence/evidence-sets/${profileName}.json`,
  );
  const sources = await Promise.all(
    sourcePaths.map(
      async (sourcePath) => (await json<ResearchArtifactEnvelope<ResearchSource>>(sourcePath)).data,
    ),
  );
  const lockDirectory = path.join(root, 'vendor-evidence', 'profile-locks', profileName);
  const lockFiles = await readdir(lockDirectory);
  const locks = await Promise.all(
    lockFiles.map((lockFile) =>
      json<ResearchArtifactEnvelope<VendorProfileLock>>(
        `vendor-evidence/profile-locks/${profileName}/${lockFile}`,
      ),
    ),
  );
  const lock = locks.find(
    (candidate) =>
      candidate.data.profileContentHash === sha256(profile) &&
      candidate.data.evidenceSetContentHash === evidence.contentHash,
  );
  if (!lock) throw new Error(`Missing current lock for ${profileName}.`);
  return { profile, evidence: evidence.data, sources, lock: lock.data };
}

const document: DocumentAst = {
  schemaVersion: '1.0',
  documentId: 'syn-document-example',
  documentType: 'rn-visit-note',
  title: 'RN Visit Note',
  status: 'final',
  patientId: 'syn-patient-example',
  episodeId: 'syn-episode-example',
  encounterId: 'syn-encounter-example',
  authorId: 'syn-actor-example',
  authoredAt: '2026-07-16T10:00:00.000Z',
  signedAt: '2026-07-16T10:00:00.000Z',
  synthetic: true,
  watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
  sourceFactIds: ['syn-fact-example'],
  sections: [
    {
      sectionId: 'assessment-and-interventions',
      heading: 'Assessment and Interventions',
      blocks: [
        {
          type: 'narrative',
          text: 'Controlled synthetic narrative.',
          evidenceAnchorId: 'anchor-example',
          sourceFactIds: ['syn-fact-example'],
        },
      ],
    },
  ],
  addenda: [],
};

describe('evidence-gated vendor profiles', () => {
  it('revalidates all committed profiles and reproduces their lock IDs', async () => {
    const schemas = await SchemaRegistry.load(root);
    const service = new VendorProfileService(schemas);
    const fixtures = await Promise.all([
      fixture('generic-post-acute-v1', [
        'vendor-evidence/sources/source-agent-implementation-guide-2026-07-16/snapshot-6fcc8c8d3cec5842.json',
      ]),
      fixture('wellsky-inspired-public-v1', [
        'vendor-evidence/sources/source-wellsky-focus-of-care-training-2026-07-16/snapshot-db6aa2a664f90b58.json',
        'vendor-evidence/sources/source-wellsky-home-health-training-2026-07-16/snapshot-8ad88bec82097af0.json',
      ]),
      fixture('alayacare-inspired-public-v1', [
        'vendor-evidence/sources/source-alayacare-platform-functionality-2026-07-16/snapshot-ae3b75ef2b018b48.json',
      ]),
      fixture('careficient-inspired-authorized-v1', [
        'vendor-evidence/sources/source-careficient-rn-soc-oasis-user-supplied-2026-07-23/snapshot-340180aabd47.json',
        'vendor-evidence/sources/source-careficient-rn-oasis-recertification-user-supplied-2026-07-23/snapshot-1c8f2b1dc565.json',
        'vendor-evidence/sources/source-careficient-rn-routine-visit-user-supplied-2026-07-23/snapshot-afe8b634b074.json',
      ]),
    ]);
    for (const item of fixtures) {
      expect(() => service.validate(item.profile, item.evidence, item.sources)).not.toThrow();
      expect(
        service.lock(item.profile, item.evidence, item.sources, item.lock.lockedAt).lockId,
      ).toBe(item.lock.lockId);
    }
  });

  it('applies evidenced order and generic fallbacks without mutating clinical AST', async () => {
    const schemas = await SchemaRegistry.load(root);
    const service = new VendorProfileService(schemas);
    const wellsky = await fixture('wellsky-inspired-public-v1', [
      'vendor-evidence/sources/source-wellsky-focus-of-care-training-2026-07-16/snapshot-db6aa2a664f90b58.json',
      'vendor-evidence/sources/source-wellsky-home-health-training-2026-07-16/snapshot-8ad88bec82097af0.json',
    ]);
    const before = JSON.stringify(document);
    const presentation = service.presentationFor(
      wellsky.profile,
      wellsky.evidence,
      wellsky.sources,
      wellsky.lock,
      document,
    );
    expect(presentation.sectionOrder).toEqual([
      'Since Last In-Home Visit',
      'Current Status',
      'Skilled Need/Focus of Care',
      "Response to Today's Visit",
      'Plan for Next Visit',
    ]);
    expect(presentation.accentColor).toBe('#1e5b74');
    expect(presentation.syntheticPreviewTheme).toBe('synthetic-sidebar');
    expect(presentation.syntheticPreviewDisclosure).toContain('not evidence of vendor appearance');
    expect(presentation.unresolvedPropertyPaths).toContain('/presentation/accentColor');
    expect(JSON.stringify(document)).toBe(before);
    expect(
      service.conformance(
        wellsky.profile,
        wellsky.evidence,
        wellsky.sources,
        wellsky.lock,
        document,
        presentation,
      ),
    ).toMatchObject({ clinicalSemanticsPreserved: true, errors: [] });
  });

  it('rejects compatibility claims without approved review and publication', async () => {
    const schemas = await SchemaRegistry.load(root);
    const service = new VendorProfileService(schemas);
    const wellsky = await fixture('wellsky-inspired-public-v1', [
      'vendor-evidence/sources/source-wellsky-focus-of-care-training-2026-07-16/snapshot-db6aa2a664f90b58.json',
      'vendor-evidence/sources/source-wellsky-home-health-training-2026-07-16/snapshot-8ad88bec82097af0.json',
    ]);
    expect(() =>
      service.validate(
        { ...wellsky.profile, fidelityLevel: 'vendor-compatible' },
        wellsky.evidence,
        wellsky.sources,
      ),
    ).toThrow(/approved legal review/);
  });

  it('applies the evidence-backed dense form layout without copying source content', async () => {
    const schemas = await SchemaRegistry.load(root);
    const service = new VendorProfileService(schemas);
    const careficient = await fixture('careficient-inspired-authorized-v1', [
      'vendor-evidence/sources/source-careficient-rn-soc-oasis-user-supplied-2026-07-23/snapshot-340180aabd47.json',
      'vendor-evidence/sources/source-careficient-rn-oasis-recertification-user-supplied-2026-07-23/snapshot-1c8f2b1dc565.json',
      'vendor-evidence/sources/source-careficient-rn-routine-visit-user-supplied-2026-07-23/snapshot-afe8b634b074.json',
    ]);

    const presentation = service.presentationFor(
      careficient.profile,
      careficient.evidence,
      careficient.sources,
      careficient.lock,
      document,
    );

    expect(presentation).toMatchObject({
      profileId: 'careficient-inspired-authorized-v1',
      syntheticPreviewTheme: 'synthetic-dense-form',
      layoutPattern: 'dense-monochrome-form',
      accentColor: '#bfbfbf',
    });
    expect(presentation.syntheticPreviewDisclosure).toContain(
      'not vendor-compatible or pixel-accurate',
    );
    expect(presentation.evidenceClaimIds).toEqual(
      expect.arrayContaining([
        'claim-careficient-accent-color',
        'claim-careficient-layout-pattern',
      ]),
    );
    expect(JSON.stringify(document)).not.toContain('RN Routine Visit.pdf');
  });
});
