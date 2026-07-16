import { describe, expect, it } from 'vitest';

import type { ClinicalArchetypeDraftRecord, GenerationRunRecord } from '@synthetic-emr/contracts';

import { createMemoryServiceProviders } from './index.js';

const primaryScope = {
  tenantId: 'syn-tenant-generation-studio',
  workspaceId: 'syn-workspace-primary',
};

function run(
  generationRunRecordId: string,
  workspaceId = primaryScope.workspaceId,
): GenerationRunRecord {
  return {
    schemaVersion: '1.0',
    generationRunRecordId,
    campaignId: 'syn-campaign-generation-studio',
    workItemId: `syn-work-item-${generationRunRecordId}`,
    tenantId: primaryScope.tenantId,
    workspaceId,
    scenarioId: 'HH-GENERATION-STUDIO-001',
    scenarioContentHash: 'a'.repeat(64),
    status: 'queued',
    requestedAt: '2026-07-16T12:00:00.000Z',
    startedAt: null,
    completedAt: null,
    attempt: 0,
    bundleLocators: [],
    lastError: null,
  };
}

const draft: ClinicalArchetypeDraftRecord = {
  schemaVersion: '1.0',
  draftId: 'syn-clinical-archetype-draft-123456789abc',
  ...primaryScope,
  revision: 1,
  candidate: {
    archetypeId: 'synthetic-cardiopulmonary-recovery',
    displayName: 'Synthetic cardiopulmonary recovery',
    summary: 'A controlled synthetic archetype proposal for post-acute authoring tests.',
    programs: ['home-health'],
    careSettings: ['home'],
    ageRange: [65, 90],
    complexity: 'high',
    documentObligations: [
      'start-of-care-assessment',
      'rn-visit-note',
      'medication-profile',
      'plan-of-care',
    ],
    contentTargets: {
      assessmentDomains: ['cardiopulmonary', 'functional', 'medication-management'],
      minimumAssessmentFindings: 24,
      minimumMedications: 4,
      minimumOrders: 4,
      minimumCarePlanProblems: 3,
      narrativeDensity: 'dense',
    },
    sourceProvenance: [
      {
        sourceId: 'generation-studio-test-input',
        sourceType: 'synthetic-authoring-input',
        location: 'synthetic://generation-studio-test',
        retrievedAt: '2026-07-16',
        licenseNote: 'Repository-authored synthetic test input.',
      },
    ],
  },
  candidateContentHash: 'b'.repeat(64),
  authoredBy: 'syn-user-generation-studio',
  createdAt: '2026-07-16T12:00:00.000Z',
  generationEligibility: 'not-published',
  reviewRequirement: 'clinical-and-visual',
  synthetic: true,
  dataClassification: 'synthetic',
};

describe('in-memory Generation Studio state', () => {
  it('lists runs only inside the requested tenant workspace', async () => {
    const providers = createMemoryServiceProviders();
    await providers.runs.save(run('syn-generation-run-record-primary'));
    await providers.runs.save(run('syn-generation-run-record-other', 'syn-workspace-other'));

    await expect(providers.runs.list(primaryScope)).resolves.toEqual([
      run('syn-generation-run-record-primary'),
    ]);
  });

  it('stores immutable archetype draft revisions inside one workspace', async () => {
    const providers = createMemoryServiceProviders();
    await providers.archetypeDrafts.save(draft);
    await expect(providers.archetypeDrafts.list(primaryScope)).resolves.toEqual([draft]);
    await expect(
      providers.archetypeDrafts.save({
        ...draft,
        candidateContentHash: 'c'.repeat(64),
      }),
    ).rejects.toThrow('immutable');
  });
});
