import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  CampaignPlan,
  ClinicalArchetypeDraftRecord,
  ServiceWorkItem,
} from '@synthetic-emr/contracts';

import { createPostgresServiceProviders } from './index.js';

const enabled = process.env['SYNTHETICEMR_SERVICE_INTEGRATION'] === '1';
const integration = enabled ? describe : describe.skip;

integration('PostgreSQL service state integration', () => {
  it('enforces scope isolation and exclusive work leasing', async () => {
    const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');
    const configured = (
      await readFile(
        path.join(repositoryRoot, 'deployments/local/secrets/postgres_connection'),
        'utf8',
      )
    ).trim();
    const providers = createPostgresServiceProviders(
      configured.replace('@postgres:', '@127.0.0.1:'),
    );
    const suffix = `${Date.now()}-${process.pid}`;
    const scope = {
      tenantId: `syn-tenant-pg-${process.pid}`,
      workspaceId: 'syn-workspace-default',
    };
    const campaign: CampaignPlan = {
      schemaVersion: '1.0',
      campaignId: `syn-campaign-${suffix}`,
      ...scope,
      createdAt: '2026-07-16T12:00:00.000Z',
      createdBy: 'syn-user-integration',
      requestIdempotencyKey: `postgres-integration-${suffix}`,
      status: 'planned',
      dataClassification: 'synthetic',
      maximumConcurrency: 1,
      scenarios: [],
      requestContentHash: 'a'.repeat(64),
      planContentHash: 'b'.repeat(64),
    };
    const item: ServiceWorkItem = {
      schemaVersion: '1.0',
      workItemId: `syn-work-item-${suffix}`,
      campaignId: campaign.campaignId,
      ...scope,
      scenarioId: `PG-INTEGRATION-${process.pid}`,
      scenarioContentHash: 'c'.repeat(64),
      scenario: { scenarioId: `PG-INTEGRATION-${process.pid}` } as ServiceWorkItem['scenario'],
      idempotencyKey: 'd'.repeat(64),
      priority: 1,
      status: 'queued',
      attempt: 0,
      maximumAttempts: 3,
      availableAt: campaign.createdAt,
      lease: null,
      resultRunIds: [],
      lastError: null,
      createdAt: campaign.createdAt,
      updatedAt: campaign.createdAt,
    };
    const draft: ClinicalArchetypeDraftRecord = {
      schemaVersion: '1.0',
      draftId: `syn-clinical-archetype-draft-${'1'.repeat(12)}`,
      ...scope,
      revision: 1,
      candidate: {
        archetypeId: `postgres-integration-${process.pid}`,
        displayName: 'PostgreSQL synthetic integration archetype',
        summary: 'A controlled synthetic clinical archetype proposal for PostgreSQL isolation.',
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
            sourceId: 'postgres-integration-test',
            sourceType: 'synthetic-authoring-input',
            location: 'synthetic://postgres-integration-test',
            retrievedAt: '2026-07-16',
            licenseNote: 'Repository-authored synthetic integration input.',
          },
        ],
      },
      candidateContentHash: '8'.repeat(64),
      authoredBy: 'syn-user-integration',
      createdAt: campaign.createdAt,
      generationEligibility: 'not-published',
      reviewRequirement: 'clinical-and-visual',
      synthetic: true,
      dataClassification: 'synthetic',
    };
    try {
      await providers.submissions.submit(campaign, [item]);
      const duplicateCampaign: CampaignPlan = {
        ...campaign,
        campaignId: `syn-campaign-duplicate-${suffix}`,
        requestIdempotencyKey: `postgres-duplicate-${suffix}`,
        requestContentHash: 'e'.repeat(64),
        planContentHash: 'f'.repeat(64),
      };
      const duplicateItem: ServiceWorkItem = {
        ...item,
        campaignId: duplicateCampaign.campaignId,
        workItemId: `syn-work-item-duplicate-${suffix}`,
        idempotencyKey: '9'.repeat(64),
      };
      await providers.submissions.submit(duplicateCampaign, [duplicateItem]);
      expect(await providers.campaigns.get(scope, campaign.campaignId)).toEqual(campaign);
      expect(
        await providers.campaigns.get(
          { ...scope, workspaceId: 'syn-workspace-isolated' },
          campaign.campaignId,
        ),
      ).toBeNull();
      await expect(providers.archetypeDrafts.save(draft)).resolves.toBeUndefined();
      await expect(providers.archetypeDrafts.save(draft)).resolves.toBeUndefined();
      await expect(
        providers.archetypeDrafts.save({
          ...draft,
          candidate: {
            ...draft.candidate,
            displayName: 'Changed content under an existing immutable draft identifier',
          },
        }),
      ).rejects.toThrow('A clinical archetype draft revision is immutable.');
      expect(await providers.archetypeDrafts.list(scope)).toContainEqual(draft);
      expect(
        await providers.archetypeDrafts.list({
          ...scope,
          workspaceId: 'syn-workspace-isolated',
        }),
      ).toEqual([]);
      const claims = await Promise.all([
        providers.queue.claim(scope, 'syn-worker-one', campaign.createdAt, 30),
        providers.queue.claim(scope, 'syn-worker-two', campaign.createdAt, 30),
      ]);
      expect(claims.filter(Boolean)).toHaveLength(1);
      const claimed = claims.find((value) => value !== null)!;
      await providers.queue.complete(
        scope,
        claimed.workItemId,
        claimed.lease!.workerId,
        '2026-07-16T12:00:01.000Z',
        ['syn-run-postgres-integration'],
      );
      expect(
        await providers.queue.claim(
          scope,
          'syn-worker-after-completion',
          '2026-07-16T12:00:02.000Z',
          30,
        ),
      ).not.toBeNull();
    } finally {
      await providers.close();
    }
  });
});
