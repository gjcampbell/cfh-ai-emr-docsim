import type {
  CampaignPlan,
  StoredPatientProfileRecord,
  GenerationRunRecord,
  HumanReviewRecord,
  RetentionEvaluation,
  ServiceTelemetryEvent,
  ServiceWorkItem,
} from '@synthetic-emr/contracts';
import {
  CampaignRepository,
  CampaignSubmissionProvider,
  ClinicalArchetypeDraftRepository,
  HumanReviewRepository,
  RetentionEvaluationRepository,
  RunRepository,
  TelemetryProvider,
  type TenantWorkspaceScope,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';

interface MemoryState {
  readonly archetypeDrafts: Map<string, StoredPatientProfileRecord>;
  readonly campaigns: Map<string, CampaignPlan>;
  readonly workItems: Map<string, ServiceWorkItem>;
  readonly reviews: Map<string, HumanReviewRecord>;
  readonly retentionEvaluations: Map<string, RetentionEvaluation>;
  readonly runs: Map<string, GenerationRunRecord>;
  readonly telemetryEvents: ServiceTelemetryEvent[];
}

function createState(): MemoryState {
  return {
    archetypeDrafts: new Map(),
    campaigns: new Map(),
    workItems: new Map(),
    reviews: new Map(),
    retentionEvaluations: new Map(),
    runs: new Map(),
    telemetryEvents: [],
  };
}

function scopeKey(scope: TenantWorkspaceScope): string {
  return `${scope.tenantId}/${scope.workspaceId}`;
}

function leaseExpiry(now: string, leaseSeconds: number): string {
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1 || leaseSeconds > 3600) {
    throw new Error('Lease seconds must be an integer from 1 through 3600.');
  }
  return new Date(Date.parse(now) + leaseSeconds * 1000).toISOString();
}

export class MemoryCampaignRepository extends CampaignRepository {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async save(plan: CampaignPlan): Promise<void> {
    const key = `${scopeKey(plan)}/${plan.campaignId}`;
    const existing = this.state.campaigns.get(key);
    if (existing && existing.requestContentHash !== plan.requestContentHash) {
      throw new Error('Campaign ID is already bound to different content.');
    }
    this.state.campaigns.set(key, plan);
  }

  override async get(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<CampaignPlan | null> {
    return this.state.campaigns.get(`${scopeKey(scope)}/${campaignId}`) ?? null;
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly CampaignPlan[]> {
    return [...this.state.campaigns.values()]
      .filter(
        (campaign) =>
          campaign.tenantId === scope.tenantId && campaign.workspaceId === scope.workspaceId,
      )
      .sort((left, right) => left.campaignId.localeCompare(right.campaignId));
  }
}

export class MemoryRunRepository extends RunRepository {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async save(record: GenerationRunRecord): Promise<void> {
    const key = `${scopeKey(record)}/${record.generationRunRecordId}`;
    const existing = this.state.runs.get(key);
    if (
      existing &&
      existing.status === 'completed' &&
      JSON.stringify(existing) !== JSON.stringify(record)
    ) {
      throw new Error('A completed generation run record is immutable.');
    }
    this.state.runs.set(key, record);
  }

  override async get(
    scope: TenantWorkspaceScope,
    generationRunRecordId: string,
  ): Promise<GenerationRunRecord | null> {
    return this.state.runs.get(`${scopeKey(scope)}/${generationRunRecordId}`) ?? null;
  }

  override async listForCampaign(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly GenerationRunRecord[]> {
    return [...this.state.runs.values()]
      .filter(
        (run) =>
          run.tenantId === scope.tenantId &&
          run.workspaceId === scope.workspaceId &&
          run.campaignId === campaignId,
      )
      .sort((left, right) => left.generationRunRecordId.localeCompare(right.generationRunRecordId));
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly GenerationRunRecord[]> {
    return [...this.state.runs.values()]
      .filter((run) => run.tenantId === scope.tenantId && run.workspaceId === scope.workspaceId)
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt));
  }
}

export class MemoryClinicalArchetypeDraftRepository extends ClinicalArchetypeDraftRepository {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async save(record: StoredPatientProfileRecord): Promise<void> {
    const recordId = 'profileId' in record ? record.profileId : record.draftId;
    const key = `${scopeKey(record)}/${recordId}`;
    const existing = this.state.archetypeDrafts.get(key);
    if (existing && JSON.stringify(existing) !== JSON.stringify(record)) {
      throw new Error('A clinical archetype draft revision is immutable.');
    }
    this.state.archetypeDrafts.set(key, record);
  }

  override async get(
    scope: TenantWorkspaceScope,
    profileId: string,
  ): Promise<StoredPatientProfileRecord | null> {
    return this.state.archetypeDrafts.get(`${scopeKey(scope)}/${profileId}`) ?? null;
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly StoredPatientProfileRecord[]> {
    return [...this.state.archetypeDrafts.values()]
      .filter(
        (draft) => draft.tenantId === scope.tenantId && draft.workspaceId === scope.workspaceId,
      )
      .sort(
        (left, right) =>
          ('name' in left ? left.name : left.candidate.displayName).localeCompare(
            'name' in right ? right.name : right.candidate.displayName,
          ) || right.revision - left.revision,
      );
  }
}

export class MemoryHumanReviewRepository extends HumanReviewRepository {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async save(record: HumanReviewRecord): Promise<void> {
    const key = `${scopeKey(record)}/${record.reviewId}`;
    const existing = this.state.reviews.get(key);
    if (
      existing &&
      (existing.targetContentHash !== record.targetContentHash ||
        existing.targetId !== record.targetId ||
        existing.targetType !== record.targetType)
    ) {
      throw new Error('A review target and content hash are immutable.');
    }
    this.state.reviews.set(key, record);
  }

  override async get(
    scope: TenantWorkspaceScope,
    reviewId: string,
  ): Promise<HumanReviewRecord | null> {
    return this.state.reviews.get(`${scopeKey(scope)}/${reviewId}`) ?? null;
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly HumanReviewRecord[]> {
    return [...this.state.reviews.values()]
      .filter(
        (review) => review.tenantId === scope.tenantId && review.workspaceId === scope.workspaceId,
      )
      .sort((left, right) => left.reviewId.localeCompare(right.reviewId));
  }
}

export class MemoryRetentionEvaluationRepository extends RetentionEvaluationRepository {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async save(evaluation: RetentionEvaluation): Promise<void> {
    const key = `${scopeKey(evaluation)}/${evaluation.evaluationId}`;
    const existing = this.state.retentionEvaluations.get(key);
    if (existing && JSON.stringify(existing) !== JSON.stringify(evaluation)) {
      throw new Error('A retention evaluation identifier is immutable.');
    }
    this.state.retentionEvaluations.set(key, evaluation);
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly RetentionEvaluation[]> {
    return [...this.state.retentionEvaluations.values()]
      .filter(
        (evaluation) =>
          evaluation.tenantId === scope.tenantId && evaluation.workspaceId === scope.workspaceId,
      )
      .sort((left, right) => left.evaluationId.localeCompare(right.evaluationId));
  }
}

export class MemoryWorkQueue extends WorkQueue {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async enqueue(items: readonly ServiceWorkItem[]): Promise<readonly ServiceWorkItem[]> {
    const results: ServiceWorkItem[] = [];
    for (const item of items) {
      const duplicate = [...this.state.workItems.values()].find(
        (candidate) =>
          candidate.tenantId === item.tenantId &&
          candidate.workspaceId === item.workspaceId &&
          candidate.idempotencyKey === item.idempotencyKey,
      );
      if (duplicate) {
        if (duplicate.scenarioContentHash !== item.scenarioContentHash) {
          throw new Error('Work-item idempotency conflict: scenario hash differs.');
        }
        results.push(duplicate);
        continue;
      }
      this.state.workItems.set(`${scopeKey(item)}/${item.workItemId}`, item);
      results.push(item);
    }
    return results;
  }

  override async claim(
    scope: TenantWorkspaceScope,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem | null> {
    const candidate = [...this.state.workItems.values()]
      .filter(
        (item) =>
          item.tenantId === scope.tenantId &&
          item.workspaceId === scope.workspaceId &&
          item.status === 'queued' &&
          Date.parse(item.availableAt) <= Date.parse(now) &&
          ![...this.state.workItems.values()].some(
            (active) =>
              active.tenantId === scope.tenantId &&
              active.workspaceId === scope.workspaceId &&
              active.status === 'running' &&
              active.scenarioContentHash === item.scenarioContentHash,
          ),
      )
      .sort(
        (left, right) =>
          right.priority - left.priority ||
          left.createdAt.localeCompare(right.createdAt) ||
          left.workItemId.localeCompare(right.workItemId),
      )[0];
    if (!candidate) return null;
    const claimed: ServiceWorkItem = {
      ...candidate,
      status: 'running',
      attempt: candidate.attempt + 1,
      lease: {
        workerId,
        acquiredAt: now,
        expiresAt: leaseExpiry(now, leaseSeconds),
      },
      lastError: null,
      updatedAt: now,
    };
    this.state.workItems.set(`${scopeKey(scope)}/${candidate.workItemId}`, claimed);
    return claimed;
  }

  override async heartbeat(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem> {
    const current = this.requiredWorkItem(scope, workItemId);
    this.assertLease(current, workerId, now);
    const updated: ServiceWorkItem = {
      ...current,
      lease: {
        workerId,
        acquiredAt: current.lease!.acquiredAt,
        expiresAt: leaseExpiry(now, leaseSeconds),
      },
      updatedAt: now,
    };
    this.state.workItems.set(`${scopeKey(scope)}/${workItemId}`, updated);
    return updated;
  }

  override async complete(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    resultRunIds: readonly string[],
  ): Promise<ServiceWorkItem> {
    const current = this.requiredWorkItem(scope, workItemId);
    this.assertLease(current, workerId, now);
    const updated: ServiceWorkItem = {
      ...current,
      status: 'completed',
      lease: null,
      resultRunIds: [...new Set(resultRunIds)],
      updatedAt: now,
    };
    this.state.workItems.set(`${scopeKey(scope)}/${workItemId}`, updated);
    return updated;
  }

  override async fail(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    error: NonNullable<ServiceWorkItem['lastError']>,
  ): Promise<ServiceWorkItem> {
    const current = this.requiredWorkItem(scope, workItemId);
    this.assertLease(current, workerId, now);
    const retry = error.retryable && current.attempt < current.maximumAttempts;
    const updated: ServiceWorkItem = {
      ...current,
      status: retry ? 'queued' : 'failed',
      availableAt: now,
      lease: null,
      lastError: error,
      updatedAt: now,
    };
    this.state.workItems.set(`${scopeKey(scope)}/${workItemId}`, updated);
    return updated;
  }

  override async recoverExpired(scope: TenantWorkspaceScope, now: string): Promise<number> {
    let recovered = 0;
    for (const item of this.state.workItems.values()) {
      if (
        item.tenantId !== scope.tenantId ||
        item.workspaceId !== scope.workspaceId ||
        item.status !== 'running' ||
        !item.lease ||
        Date.parse(item.lease.expiresAt) > Date.parse(now)
      ) {
        continue;
      }
      const retry = item.attempt < item.maximumAttempts;
      const updated: ServiceWorkItem = {
        ...item,
        status: retry ? 'queued' : 'failed',
        availableAt: now,
        lease: null,
        lastError: {
          type: 'LeaseExpiredError',
          message: 'The worker lease expired before completion.',
          retryable: retry,
        },
        updatedAt: now,
      };
      this.state.workItems.set(`${scopeKey(scope)}/${item.workItemId}`, updated);
      recovered += 1;
    }
    return recovered;
  }

  override async resume(
    scope: TenantWorkspaceScope,
    workItemId: string,
    now: string,
  ): Promise<ServiceWorkItem> {
    const current = this.requiredWorkItem(scope, workItemId);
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
    this.state.workItems.set(`${scopeKey(scope)}/${workItemId}`, updated);
    return updated;
  }

  override async list(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly ServiceWorkItem[]> {
    return [...this.state.workItems.values()]
      .filter(
        (item) =>
          item.tenantId === scope.tenantId &&
          item.workspaceId === scope.workspaceId &&
          item.campaignId === campaignId,
      )
      .sort((left, right) => left.workItemId.localeCompare(right.workItemId));
  }

  private requiredWorkItem(scope: TenantWorkspaceScope, workItemId: string): ServiceWorkItem {
    const item = this.state.workItems.get(`${scopeKey(scope)}/${workItemId}`);
    if (!item) throw new Error(`Work item ${workItemId} was not found in this workspace.`);
    return item;
  }

  private assertLease(item: ServiceWorkItem, workerId: string, now: string): void {
    if (
      item.status !== 'running' ||
      !item.lease ||
      item.lease.workerId !== workerId ||
      Date.parse(item.lease.expiresAt) <= Date.parse(now)
    ) {
      throw new Error(`Worker ${workerId} does not hold an active lease for ${item.workItemId}.`);
    }
  }
}

export class MemoryCampaignSubmissionProvider extends CampaignSubmissionProvider {
  public constructor(
    private readonly campaigns: MemoryCampaignRepository,
    private readonly queue: MemoryWorkQueue,
  ) {
    super();
  }

  override async submit(
    plan: CampaignPlan,
    items: readonly ServiceWorkItem[],
  ): Promise<{ readonly plan: CampaignPlan; readonly items: readonly ServiceWorkItem[] }> {
    const existing = await this.campaigns.get(plan, plan.campaignId);
    if (existing) {
      if (existing.requestContentHash !== plan.requestContentHash) {
        throw new Error('Campaign idempotency conflict: content hash differs.');
      }
      return { plan: existing, items: await this.queue.list(plan, plan.campaignId) };
    }
    if (items.some((item) => item.campaignId !== plan.campaignId)) {
      throw new Error('Campaign submission contains a work item for another campaign.');
    }
    await this.campaigns.save(plan);
    return { plan, items: await this.queue.enqueue(items) };
  }
}

export class MemoryTelemetryProvider extends TelemetryProvider {
  public constructor(private readonly state: MemoryState) {
    super();
  }

  override async record(event: ServiceTelemetryEvent): Promise<void> {
    this.state.telemetryEvents.push(event);
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: true, detail: 'In-memory telemetry is available.' };
  }

  events(): readonly ServiceTelemetryEvent[] {
    return [...this.state.telemetryEvents];
  }
}

export interface MemoryServiceProviders {
  readonly archetypeDrafts: MemoryClinicalArchetypeDraftRepository;
  readonly campaigns: MemoryCampaignRepository;
  readonly submissions: MemoryCampaignSubmissionProvider;
  readonly reviews: MemoryHumanReviewRepository;
  readonly retention: MemoryRetentionEvaluationRepository;
  readonly runs: MemoryRunRepository;
  readonly queue: MemoryWorkQueue;
  readonly telemetry: MemoryTelemetryProvider;
}

export function createMemoryServiceProviders(): MemoryServiceProviders {
  const state = createState();
  const campaigns = new MemoryCampaignRepository(state);
  const queue = new MemoryWorkQueue(state);
  return {
    archetypeDrafts: new MemoryClinicalArchetypeDraftRepository(state),
    campaigns,
    submissions: new MemoryCampaignSubmissionProvider(campaigns, queue),
    reviews: new MemoryHumanReviewRepository(state),
    retention: new MemoryRetentionEvaluationRepository(state),
    runs: new MemoryRunRepository(state),
    queue,
    telemetry: new MemoryTelemetryProvider(state),
  };
}
