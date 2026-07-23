import { randomUUID } from 'node:crypto';

import { Pool, type PoolClient } from 'pg';

import type {
  CampaignPlan,
  StoredPatientProfileRecord,
  GenerationRunRecord,
  HumanReviewRecord,
  RetentionEvaluation,
  ServiceWorkItem,
} from '@synthetic-emr/contracts';
import {
  CampaignRepository,
  CampaignSubmissionProvider,
  ClinicalArchetypeDraftRepository,
  HumanReviewRepository,
  RetentionEvaluationRepository,
  RunRepository,
  type TenantWorkspaceScope,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';

interface JsonRow<T> {
  readonly record: T;
}

interface JsonMatchRow {
  readonly matches: boolean;
}

async function scoped<T>(
  pool: Pool,
  scope: TenantWorkspaceScope,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [scope.tenantId]);
    await client.query("SELECT set_config('app.workspace_id', $1, true)", [scope.workspaceId]);
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function workItemKey(scope: TenantWorkspaceScope, workItemId: string): readonly string[] {
  return [scope.tenantId, scope.workspaceId, workItemId];
}

function assertActiveLease(item: ServiceWorkItem, workerId: string, now: string): void {
  if (
    item.status !== 'running' ||
    !item.lease ||
    item.lease.workerId !== workerId ||
    Date.parse(item.lease.expiresAt) <= Date.parse(now)
  ) {
    throw new Error(`Worker ${workerId} does not hold an active lease for ${item.workItemId}.`);
  }
}

export class PostgresCampaignRepository extends CampaignRepository {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async save(plan: CampaignPlan): Promise<void> {
    await scoped(this.pool, plan, async (client) => {
      await client.query(
        `INSERT INTO service_campaigns
          (tenant_id, workspace_id, campaign_id, request_idempotency_key, request_content_hash, record)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, workspace_id, campaign_id) DO NOTHING`,
        [
          plan.tenantId,
          plan.workspaceId,
          plan.campaignId,
          plan.requestIdempotencyKey,
          plan.requestContentHash,
          plan,
        ],
      );
      const existing = await client.query<JsonRow<CampaignPlan>>(
        `SELECT record FROM service_campaigns
         WHERE tenant_id=$1 AND workspace_id=$2 AND campaign_id=$3`,
        [plan.tenantId, plan.workspaceId, plan.campaignId],
      );
      if (existing.rows[0]?.record.requestContentHash !== plan.requestContentHash) {
        throw new Error('Campaign idempotency conflict: content hash differs.');
      }
    });
  }

  override async get(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<CampaignPlan | null> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<CampaignPlan>>(
        `SELECT record FROM service_campaigns
         WHERE tenant_id=$1 AND workspace_id=$2 AND campaign_id=$3`,
        [scope.tenantId, scope.workspaceId, campaignId],
      );
      return result.rows[0]?.record ?? null;
    });
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly CampaignPlan[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<CampaignPlan>>(
        `SELECT record FROM service_campaigns
         WHERE tenant_id=$1 AND workspace_id=$2 ORDER BY campaign_id`,
        [scope.tenantId, scope.workspaceId],
      );
      return result.rows.map((row) => row.record);
    });
  }
}

export class PostgresCampaignSubmissionProvider extends CampaignSubmissionProvider {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async submit(
    plan: CampaignPlan,
    items: readonly ServiceWorkItem[],
  ): Promise<{ readonly plan: CampaignPlan; readonly items: readonly ServiceWorkItem[] }> {
    return scoped(this.pool, plan, async (client) => {
      const existing = await client.query<JsonRow<CampaignPlan>>(
        `SELECT record FROM service_campaigns
         WHERE tenant_id=$1 AND workspace_id=$2 AND request_idempotency_key=$3
         FOR UPDATE`,
        [plan.tenantId, plan.workspaceId, plan.requestIdempotencyKey],
      );
      const existingPlan = existing.rows[0]?.record;
      if (existingPlan) {
        if (existingPlan.requestContentHash !== plan.requestContentHash) {
          throw new Error('Campaign idempotency conflict: content hash differs.');
        }
        const existingItems = await client.query<JsonRow<ServiceWorkItem>>(
          `SELECT record FROM service_work_items
           WHERE tenant_id=$1 AND workspace_id=$2 AND campaign_id=$3 ORDER BY work_item_id`,
          [plan.tenantId, plan.workspaceId, existingPlan.campaignId],
        );
        return { plan: existingPlan, items: existingItems.rows.map((row) => row.record) };
      }
      await client.query(
        `INSERT INTO service_campaigns
          (tenant_id, workspace_id, campaign_id, request_idempotency_key, request_content_hash, record)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          plan.tenantId,
          plan.workspaceId,
          plan.campaignId,
          plan.requestIdempotencyKey,
          plan.requestContentHash,
          plan,
        ],
      );
      for (const item of items) {
        if (
          item.tenantId !== plan.tenantId ||
          item.workspaceId !== plan.workspaceId ||
          item.campaignId !== plan.campaignId
        ) {
          throw new Error('Campaign submission contains an out-of-scope work item.');
        }
        await client.query(
          `INSERT INTO service_work_items
            (tenant_id, workspace_id, work_item_id, campaign_id, idempotency_key, status,
             priority, available_at, lease_worker_id, lease_expires_at, record)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,NULL,$9)`,
          [
            item.tenantId,
            item.workspaceId,
            item.workItemId,
            item.campaignId,
            item.idempotencyKey,
            item.status,
            item.priority,
            item.availableAt,
            item,
          ],
        );
      }
      await client.query(
        `INSERT INTO service_outbox
          (event_id, tenant_id, workspace_id, event_type, aggregate_id, payload)
         VALUES ($1,$2,$3,'CampaignPlanned',$4,$5)`,
        [
          randomUUID(),
          plan.tenantId,
          plan.workspaceId,
          plan.campaignId,
          { campaignId: plan.campaignId },
        ],
      );
      return { plan, items };
    });
  }
}

export class PostgresWorkQueue extends WorkQueue {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async enqueue(items: readonly ServiceWorkItem[]): Promise<readonly ServiceWorkItem[]> {
    if (!items.length) return [];
    const first = items[0]!;
    return scoped(this.pool, first, async (client) => {
      const results: ServiceWorkItem[] = [];
      for (const item of items) {
        if (item.tenantId !== first.tenantId || item.workspaceId !== first.workspaceId) {
          throw new Error('A queue batch cannot cross tenant/workspace scope.');
        }
        const result = await client.query<JsonRow<ServiceWorkItem>>(
          `INSERT INTO service_work_items
            (tenant_id, workspace_id, work_item_id, campaign_id, idempotency_key, status,
             priority, available_at, lease_worker_id, lease_expires_at, record)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,NULL,$9)
           ON CONFLICT (tenant_id, workspace_id, idempotency_key)
           DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key
           RETURNING record`,
          [
            item.tenantId,
            item.workspaceId,
            item.workItemId,
            item.campaignId,
            item.idempotencyKey,
            item.status,
            item.priority,
            item.availableAt,
            item,
          ],
        );
        const saved = result.rows[0]?.record;
        if (!saved) throw new Error('PostgreSQL did not return the queued work item.');
        if (saved.scenarioContentHash !== item.scenarioContentHash) {
          throw new Error('Work-item idempotency conflict: scenario hash differs.');
        }
        results.push(saved);
      }
      return results;
    });
  }

  override async claim(
    scope: TenantWorkspaceScope,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem | null> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<ServiceWorkItem>>(
        `SELECT candidate.record FROM service_work_items candidate
         WHERE candidate.tenant_id=$1 AND candidate.workspace_id=$2
           AND candidate.status='queued' AND candidate.available_at <= $3
           AND NOT EXISTS (
             SELECT 1 FROM service_work_items active
             WHERE active.tenant_id=candidate.tenant_id
               AND active.workspace_id=candidate.workspace_id
               AND active.status='running'
               AND active.record->>'scenarioContentHash' = candidate.record->>'scenarioContentHash'
           )
         ORDER BY candidate.priority DESC, candidate.available_at, candidate.work_item_id
         FOR UPDATE OF candidate SKIP LOCKED LIMIT 1`,
        [scope.tenantId, scope.workspaceId, now],
      );
      const current = result.rows[0]?.record;
      if (!current) return null;
      const expiresAt = new Date(Date.parse(now) + leaseSeconds * 1000).toISOString();
      const updated: ServiceWorkItem = {
        ...current,
        status: 'running',
        attempt: current.attempt + 1,
        lease: { workerId, acquiredAt: now, expiresAt },
        lastError: null,
        updatedAt: now,
      };
      await this.update(client, updated);
      return updated;
    });
  }

  override async heartbeat(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem> {
    return this.transition(scope, workItemId, async (client, current) => {
      assertActiveLease(current, workerId, now);
      const updated: ServiceWorkItem = {
        ...current,
        lease: {
          workerId,
          acquiredAt: current.lease!.acquiredAt,
          expiresAt: new Date(Date.parse(now) + leaseSeconds * 1000).toISOString(),
        },
        updatedAt: now,
      };
      await this.update(client, updated);
      return updated;
    });
  }

  override async complete(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    resultRunIds: readonly string[],
  ): Promise<ServiceWorkItem> {
    return this.transition(scope, workItemId, async (client, current) => {
      assertActiveLease(current, workerId, now);
      const updated: ServiceWorkItem = {
        ...current,
        status: 'completed',
        lease: null,
        resultRunIds: [...new Set(resultRunIds)],
        updatedAt: now,
      };
      await this.update(client, updated);
      return updated;
    });
  }

  override async fail(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    error: NonNullable<ServiceWorkItem['lastError']>,
  ): Promise<ServiceWorkItem> {
    return this.transition(scope, workItemId, async (client, current) => {
      assertActiveLease(current, workerId, now);
      const retry = error.retryable && current.attempt < current.maximumAttempts;
      const updated: ServiceWorkItem = {
        ...current,
        status: retry ? 'queued' : 'failed',
        availableAt: now,
        lease: null,
        lastError: error,
        updatedAt: now,
      };
      await this.update(client, updated);
      return updated;
    });
  }

  override async recoverExpired(scope: TenantWorkspaceScope, now: string): Promise<number> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<ServiceWorkItem>>(
        `SELECT record FROM service_work_items
         WHERE tenant_id=$1 AND workspace_id=$2 AND status='running' AND lease_expires_at <= $3
         FOR UPDATE SKIP LOCKED`,
        [scope.tenantId, scope.workspaceId, now],
      );
      for (const row of result.rows) {
        const retry = row.record.attempt < row.record.maximumAttempts;
        await this.update(client, {
          ...row.record,
          status: retry ? 'queued' : 'failed',
          availableAt: now,
          lease: null,
          lastError: {
            type: 'LeaseExpiredError',
            message: 'The worker lease expired before completion.',
            retryable: retry,
          },
          updatedAt: now,
        });
      }
      return result.rowCount ?? 0;
    });
  }

  override async resume(
    scope: TenantWorkspaceScope,
    workItemId: string,
    now: string,
  ): Promise<ServiceWorkItem> {
    return this.transition(scope, workItemId, async (client, current) => {
      if (current.status === 'queued') return current;
      if (
        current.status === 'running' &&
        current.lease &&
        Date.parse(current.lease.expiresAt) > Date.parse(now)
      ) {
        throw new Error('A generation run with an active worker lease cannot be resumed.');
      }
      if (current.status === 'completed') {
        throw new Error('A completed generation run cannot be resumed.');
      }
      if (current.attempt >= current.maximumAttempts) {
        throw new Error('The generation run exhausted its configured attempts.');
      }
      const updated: ServiceWorkItem = {
        ...current,
        status: 'queued',
        availableAt: now,
        lease: null,
        updatedAt: now,
      };
      await this.update(client, updated);
      return updated;
    });
  }

  override async list(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly ServiceWorkItem[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<ServiceWorkItem>>(
        `SELECT record FROM service_work_items
         WHERE tenant_id=$1 AND workspace_id=$2 AND campaign_id=$3 ORDER BY work_item_id`,
        [scope.tenantId, scope.workspaceId, campaignId],
      );
      return result.rows.map((row) => row.record);
    });
  }

  private async transition(
    scope: TenantWorkspaceScope,
    workItemId: string,
    action: (client: PoolClient, current: ServiceWorkItem) => Promise<ServiceWorkItem>,
  ): Promise<ServiceWorkItem> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<ServiceWorkItem>>(
        `SELECT record FROM service_work_items
         WHERE tenant_id=$1 AND workspace_id=$2 AND work_item_id=$3 FOR UPDATE`,
        [...workItemKey(scope, workItemId)],
      );
      const current = result.rows[0]?.record;
      if (!current) throw new Error(`Work item ${workItemId} was not found in this workspace.`);
      return action(client, current);
    });
  }

  private async update(client: PoolClient, item: ServiceWorkItem): Promise<void> {
    await client.query(
      `UPDATE service_work_items SET status=$4, priority=$5, available_at=$6,
       lease_worker_id=$7, lease_expires_at=$8, record=$9, updated_at=now()
       WHERE tenant_id=$1 AND workspace_id=$2 AND work_item_id=$3`,
      [
        item.tenantId,
        item.workspaceId,
        item.workItemId,
        item.status,
        item.priority,
        item.availableAt,
        item.lease?.workerId ?? null,
        item.lease?.expiresAt ?? null,
        item,
      ],
    );
  }
}

export class PostgresRunRepository extends RunRepository {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async save(record: GenerationRunRecord): Promise<void> {
    await scoped(this.pool, record, async (client) => {
      const current = await client.query<JsonRow<GenerationRunRecord>>(
        `SELECT record FROM service_generation_runs
         WHERE tenant_id=$1 AND workspace_id=$2 AND generation_run_record_id=$3 FOR UPDATE`,
        [record.tenantId, record.workspaceId, record.generationRunRecordId],
      );
      const existing = current.rows[0]?.record;
      if (existing?.status === 'completed' && JSON.stringify(existing) !== JSON.stringify(record)) {
        throw new Error('A completed generation run record is immutable.');
      }
      await client.query(
        `INSERT INTO service_generation_runs
          (tenant_id,workspace_id,generation_run_record_id,campaign_id,work_item_id,status,record)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id,workspace_id,generation_run_record_id)
         DO UPDATE SET status=EXCLUDED.status, record=EXCLUDED.record, updated_at=now()`,
        [
          record.tenantId,
          record.workspaceId,
          record.generationRunRecordId,
          record.campaignId,
          record.workItemId,
          record.status,
          record,
        ],
      );
    });
  }

  override async get(
    scope: TenantWorkspaceScope,
    generationRunRecordId: string,
  ): Promise<GenerationRunRecord | null> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<GenerationRunRecord>>(
        `SELECT record FROM service_generation_runs
         WHERE tenant_id=$1 AND workspace_id=$2 AND generation_run_record_id=$3`,
        [scope.tenantId, scope.workspaceId, generationRunRecordId],
      );
      return result.rows[0]?.record ?? null;
    });
  }

  override async listForCampaign(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly GenerationRunRecord[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<GenerationRunRecord>>(
        `SELECT record FROM service_generation_runs
         WHERE tenant_id=$1 AND workspace_id=$2 AND campaign_id=$3
         ORDER BY generation_run_record_id`,
        [scope.tenantId, scope.workspaceId, campaignId],
      );
      return result.rows.map((row) => row.record);
    });
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly GenerationRunRecord[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<GenerationRunRecord>>(
        `SELECT record FROM service_generation_runs
         WHERE tenant_id=$1 AND workspace_id=$2
         ORDER BY (record->>'requestedAt') DESC,generation_run_record_id`,
        [scope.tenantId, scope.workspaceId],
      );
      return result.rows.map((row) => row.record);
    });
  }
}

export class PostgresClinicalArchetypeDraftRepository extends ClinicalArchetypeDraftRepository {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async save(record: StoredPatientProfileRecord): Promise<void> {
    const profileId = 'profileId' in record ? record.profileId : record.draftId;
    const profileKey =
      ('name' in record ? record.name : record.candidate.archetypeId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || profileId;
    const contentHash =
      'profileContentHash' in record ? record.profileContentHash : record.candidateContentHash;
    await scoped(this.pool, record, async (client) => {
      await client.query(
        `INSERT INTO service_clinical_archetype_drafts
          (tenant_id,workspace_id,draft_id,archetype_id,revision,candidate_content_hash,record,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (tenant_id,workspace_id,draft_id) DO NOTHING`,
        [
          record.tenantId,
          record.workspaceId,
          profileId,
          profileKey,
          record.revision,
          contentHash,
          record,
          record.createdAt,
        ],
      );
      const existing = await client.query<JsonMatchRow>(
        `SELECT record = $4::jsonb AS matches FROM service_clinical_archetype_drafts
         WHERE tenant_id=$1 AND workspace_id=$2 AND draft_id=$3`,
        [record.tenantId, record.workspaceId, profileId, record],
      );
      if (existing.rows[0]?.matches !== true) {
        throw new Error('A clinical archetype draft revision is immutable.');
      }
    });
  }

  override async get(
    scope: TenantWorkspaceScope,
    profileId: string,
  ): Promise<StoredPatientProfileRecord | null> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<StoredPatientProfileRecord>>(
        `SELECT record FROM service_clinical_archetype_drafts
         WHERE tenant_id=$1 AND workspace_id=$2 AND draft_id=$3`,
        [scope.tenantId, scope.workspaceId, profileId],
      );
      return result.rows[0]?.record ?? null;
    });
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly StoredPatientProfileRecord[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<StoredPatientProfileRecord>>(
        `SELECT record FROM service_clinical_archetype_drafts
         WHERE tenant_id=$1 AND workspace_id=$2
         ORDER BY archetype_id,revision DESC`,
        [scope.tenantId, scope.workspaceId],
      );
      return result.rows.map((row) => row.record);
    });
  }
}

export class PostgresHumanReviewRepository extends HumanReviewRepository {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async save(record: HumanReviewRecord): Promise<void> {
    await scoped(this.pool, record, async (client) => {
      const existing = await client.query<JsonRow<HumanReviewRecord>>(
        `SELECT record FROM service_human_reviews
         WHERE tenant_id=$1 AND workspace_id=$2 AND review_id=$3 FOR UPDATE`,
        [record.tenantId, record.workspaceId, record.reviewId],
      );
      const previous = existing.rows[0]?.record;
      if (
        previous &&
        (previous.targetContentHash !== record.targetContentHash ||
          previous.targetId !== record.targetId ||
          previous.targetType !== record.targetType)
      ) {
        throw new Error('A review target and content hash are immutable.');
      }
      await client.query(
        `INSERT INTO service_human_reviews
          (tenant_id,workspace_id,review_id,target_content_hash,status,record)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id,workspace_id,review_id)
         DO UPDATE SET status=EXCLUDED.status,record=EXCLUDED.record,updated_at=now()`,
        [
          record.tenantId,
          record.workspaceId,
          record.reviewId,
          record.targetContentHash,
          record.status,
          record,
        ],
      );
    });
  }

  override async get(
    scope: TenantWorkspaceScope,
    reviewId: string,
  ): Promise<HumanReviewRecord | null> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<HumanReviewRecord>>(
        `SELECT record FROM service_human_reviews
         WHERE tenant_id=$1 AND workspace_id=$2 AND review_id=$3`,
        [scope.tenantId, scope.workspaceId, reviewId],
      );
      return result.rows[0]?.record ?? null;
    });
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly HumanReviewRecord[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<HumanReviewRecord>>(
        `SELECT record FROM service_human_reviews
         WHERE tenant_id=$1 AND workspace_id=$2 ORDER BY review_id`,
        [scope.tenantId, scope.workspaceId],
      );
      return result.rows.map((row) => row.record);
    });
  }
}

export class PostgresRetentionEvaluationRepository extends RetentionEvaluationRepository {
  public constructor(private readonly pool: Pool) {
    super();
  }

  override async save(evaluation: RetentionEvaluation): Promise<void> {
    await scoped(this.pool, evaluation, async (client) => {
      await client.query(
        `INSERT INTO service_retention_evaluations
          (tenant_id,workspace_id,evaluation_id,record,evaluated_at)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id,workspace_id,evaluation_id) DO NOTHING`,
        [
          evaluation.tenantId,
          evaluation.workspaceId,
          evaluation.evaluationId,
          evaluation,
          evaluation.evaluatedAt,
        ],
      );
    });
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly RetentionEvaluation[]> {
    return scoped(this.pool, scope, async (client) => {
      const result = await client.query<JsonRow<RetentionEvaluation>>(
        `SELECT record FROM service_retention_evaluations
         WHERE tenant_id=$1 AND workspace_id=$2 ORDER BY evaluated_at,evaluation_id`,
        [scope.tenantId, scope.workspaceId],
      );
      return result.rows.map((row) => row.record);
    });
  }
}

export interface PostgresServiceProviders {
  readonly archetypeDrafts: PostgresClinicalArchetypeDraftRepository;
  readonly pool: Pool;
  readonly campaigns: PostgresCampaignRepository;
  readonly submissions: PostgresCampaignSubmissionProvider;
  readonly queue: PostgresWorkQueue;
  readonly runs: PostgresRunRepository;
  readonly reviews: PostgresHumanReviewRepository;
  readonly retention: PostgresRetentionEvaluationRepository;
  readonly healthCheck: () => Promise<{ readonly healthy: boolean; readonly detail: string }>;
  readonly close: () => Promise<void>;
}

export function createPostgresServiceProviders(connectionString: string): PostgresServiceProviders {
  const pool = new Pool({ connectionString, max: 10, application_name: 'synthetic-emr-service' });
  return {
    archetypeDrafts: new PostgresClinicalArchetypeDraftRepository(pool),
    pool,
    campaigns: new PostgresCampaignRepository(pool),
    submissions: new PostgresCampaignSubmissionProvider(pool),
    queue: new PostgresWorkQueue(pool),
    runs: new PostgresRunRepository(pool),
    reviews: new PostgresHumanReviewRepository(pool),
    retention: new PostgresRetentionEvaluationRepository(pool),
    healthCheck: async () => {
      try {
        await pool.query('SELECT 1');
        return { healthy: true, detail: 'PostgreSQL service state is available.' };
      } catch (error) {
        return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
      }
    },
    close: async () => pool.end(),
  };
}
