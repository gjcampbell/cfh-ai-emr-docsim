import type {
  CampaignPlan,
  ClinicalArchetypeCandidate,
  ClinicalArchetypeDraftRecord,
  GenerationRunRecord,
  HumanReviewRecord,
  HumanReviewRole,
  HumanReviewTargetType,
  InitialDocumentType,
  ProfileScenarioAuthoringRequest,
  RetentionArtifactDescriptor,
  RetentionEvaluation,
  RunBundleLocator,
  ScenarioAuthoringRequest,
  ScenarioSpecification,
  ServiceTelemetryEvent,
  ServiceWorkItem,
  TargetedScenarioVariant,
  TargetedVariantAuthoringRequest,
  TargetedVariantAuthoringSuggestion,
  TargetedVariantRequest,
  TenantWorkspacePolicy,
} from '@synthetic-emr/contracts';
import { sha256, stableStringify, syntheticId } from '@synthetic-emr/domain-kernel';
import type {
  CampaignSubmissionProvider,
  ClinicalArchetypeDraftRepository,
  HumanReviewRepository,
  LanguageModelProvider,
  RunRepository,
  RetentionEvaluationRepository,
  TelemetryProvider,
  TenantWorkspaceScope,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const targetDocuments: Readonly<
  Record<ScenarioSpecification['mistakes'][number]['targetRule'], readonly InitialDocumentType[]>
> = {
  'ALL-001': ['allergy-profile'],
  'DIS-001': ['discharge-summary'],
  'IDT-001': ['idt-care-plan'],
  'MED-001': ['medication-profile'],
  'ORD-001': ['active-orders'],
  'POC-001': ['plan-of-care'],
  'SIG-001': ['visit-signature-log'],
  'TMP-001': ['recertification'],
};

function isPolytraumaProfile(draft: ClinicalArchetypeDraftRecord): boolean {
  const text =
    `${draft.candidate.archetypeId} ${draft.candidate.displayName} ${draft.candidate.summary}`.toLowerCase();
  const documents = new Set(draft.candidate.documentObligations);
  return (
    (text.includes('polytrauma') ||
      text.includes('motor-vehicle') ||
      text.includes('motor vehicle')) &&
    ['emergency-department-note', 'operative-note', 'inpatient-admission-history-physical'].every(
      (documentType) => documents.has(documentType),
    )
  );
}

function staffForDocuments(
  staff: ScenarioSpecification['staff'],
  documents: readonly InitialDocumentType[],
): ScenarioSpecification['staff'] {
  const requiredRoles = new Set(staff.map((actor) => actor.role));
  if (documents.includes('chaplain-note')) requiredRoles.add('chaplain');
  if (
    documents.some((documentType) =>
      [
        'physical-therapy-evaluation',
        'physical-therapy-progress-note',
        'therapy-visit-note',
      ].includes(documentType),
    )
  ) {
    requiredRoles.add('physical-therapist');
  }
  if (documents.includes('medical-social-work-note')) requiredRoles.add('medical-social-worker');
  if (documents.includes('aide-visit-note')) requiredRoles.add('aide');
  const additions = [...requiredRoles]
    .filter((role) => !staff.some((actor) => actor.role === role))
    .map((role) => ({
      actorId: `profile-${role}`,
      role,
      documentationStyle: role === 'physician' ? ('brief' as const) : ('concise' as const),
    }));
  return [...staff, ...additions];
}

function telemetryEvent(
  operation: ServiceTelemetryEvent['operation'],
  scope: TenantWorkspaceScope,
  occurredAt: string,
  correlationId: string,
  attributes: ServiceTelemetryEvent['attributes'],
): ServiceTelemetryEvent {
  return {
    eventId: syntheticId('telemetry-event', { operation, scope, occurredAt, correlationId }),
    ...scope,
    operation,
    occurredAt,
    correlationId,
    attributes,
    dataClassification: 'operational-metadata',
  };
}

export function createTargetedVariantRequest(input: {
  readonly name: string;
  readonly explanation: string;
  readonly baseGenerationRunRecordId: string;
  readonly baseRunId: string;
  readonly targetRuleIds: TargetedVariantRequest['targetRuleIds'];
  readonly requestedBy: string;
  readonly requestedAt: string;
}): TargetedVariantRequest {
  const name = input.name.trim();
  const explanation = input.explanation.trim();
  const targetRuleIds = [...new Set(input.targetRuleIds)].sort();
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'failure';
  const identity = {
    name,
    explanation,
    baseGenerationRunRecordId: input.baseGenerationRunRecordId,
    baseRunId: input.baseRunId,
    targetRuleIds,
    requestedBy: input.requestedBy,
    requestedAt: input.requestedAt,
  };
  return {
    schemaVersion: '1.0',
    variantId: `targeted-${slug}-${sha256(identity).slice(0, 12)}` as TargetedScenarioVariant,
    kind: 'targeted-failure',
    name,
    explanation,
    baseGenerationRunRecordId: input.baseGenerationRunRecordId,
    baseRunId: input.baseRunId,
    targetRuleIds,
    requestedBy: input.requestedBy,
    requestedAt: input.requestedAt,
    immutable: true,
  };
}

export interface AuthoringAssistantPromptAsset {
  readonly id: 'profile-scenario-authoring' | 'scenario-authoring' | 'targeted-variant-authoring';
  readonly version: '1.0.0';
  readonly content: string;
}

export interface AvailableTargetedFailure {
  readonly ruleId: TargetedVariantRequest['targetRuleIds'][number];
  readonly mutation: string;
}

export class AuthoringAssistantService {
  public constructor(
    private readonly provider: LanguageModelProvider,
    private readonly scenarioPrompt: AuthoringAssistantPromptAsset,
    private readonly profileScenarioPrompt: AuthoringAssistantPromptAsset,
    private readonly targetedVariantPrompt: AuthoringAssistantPromptAsset,
    private readonly schemas: SchemaRegistry,
    private readonly compileScenario: (scenario: unknown) => void,
    private readonly timeoutMs: number,
  ) {}

  async draftScenario(request: ScenarioAuthoringRequest): Promise<ScenarioSpecification> {
    this.schemas.assert(SchemaIds.scenarioAuthoringRequest, request);
    if (request.scenario.variants.length !== 1 || request.scenario.variants[0] !== 'base') {
      throw new Error(
        'Assisted scenario authoring requires an immutable base-only starting point.',
      );
    }
    const response = await this.provider.generateStructured<{ readonly scenarioJson: string }>({
      taskType: 'scenario-authoring',
      promptTemplateId: this.scenarioPrompt.id,
      promptTemplateVersion: this.scenarioPrompt.version,
      prompt: `${this.scenarioPrompt.content}\n\nAUTHORING REQUEST JSON:\n${stableStringify(request)}`,
      structuredInput: request,
      inputArtifactHashes: [sha256(request.scenario)],
      outputSchema: this.schemas.schema(SchemaIds.scenarioAuthoringModelResult),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    let scenario: ScenarioSpecification;
    try {
      const value = JSON.parse(response.value.scenarioJson) as ScenarioSpecification;
      scenario = {
        ...value,
        documents: {
          ...value.documents,
          vendorProfile: request.scenario.documents.vendorProfile,
        },
      };
    } catch {
      throw new Error('The authoring assistant returned invalid scenario JSON.');
    }
    this.schemas.assert(SchemaIds.scenario, scenario);
    if (
      scenario.scenarioId !== request.scenario.scenarioId ||
      scenario.seed !== request.scenario.seed
    ) {
      throw new Error('The authoring assistant changed the operator-controlled scenario identity.');
    }
    if (scenario.variants.length !== 1 || scenario.variants[0] !== 'base') {
      throw new Error('The authoring assistant may only return an immutable base scenario.');
    }
    this.compileScenario(scenario);
    return scenario;
  }

  async draftScenarioFromProfile(
    request: ProfileScenarioAuthoringRequest,
    draft: ClinicalArchetypeDraftRecord,
  ): Promise<ScenarioSpecification> {
    this.schemas.assert(SchemaIds.profileScenarioAuthoringRequest, request);
    this.schemas.assert(SchemaIds.clinicalArchetypeDraftRecord, draft);
    if (request.scenario.variants.length !== 1 || request.scenario.variants[0] !== 'base') {
      throw new ProfileScenarioAuthoringError(
        'Profile-assisted authoring requires an immutable base-only starting point.',
      );
    }
    if (!draft.candidate.programs.includes(request.scenario.episode.program)) {
      throw new ProfileScenarioAuthoringError(
        `The selected profile does not include the ${request.scenario.episode.program} program.`,
      );
    }
    const requestedDocuments = new Set(draft.candidate.documentObligations);
    const hasDedicatedImplementation = isPolytraumaProfile(draft);
    if (!hasDedicatedImplementation) {
      throw new ProfileScenarioAuthoringError(
        'This patient profile does not yet have a typed clinical implementation. The Studio will not substitute an unrelated patient baseline.',
      );
    }
    const controlledDocuments = draft.candidate
      .documentObligations as readonly InitialDocumentType[];
    const controlledMistakes = request.scenario.mistakes.filter((mistake) =>
      targetDocuments[mistake.targetRule].every((documentType) =>
        controlledDocuments.includes(documentType),
      ),
    );
    const sourceProfile = (
      documents: readonly string[],
    ): NonNullable<ScenarioSpecification['sourceProfile']> => ({
      draftId: draft.draftId,
      revision: draft.revision,
      candidateContentHash: draft.candidateContentHash,
      archetypeId: draft.candidate.archetypeId,
      displayName: draft.candidate.displayName,
      summary: draft.candidate.summary,
      documentObligations: draft.candidate.documentObligations,
      deferredDocumentObligations: draft.candidate.documentObligations.filter(
        (documentType) => !documents.includes(documentType),
      ),
      baselineOnlyDocumentObligations: documents.filter(
        (documentType) => !requestedDocuments.has(documentType),
      ),
      contentTargets: draft.candidate.contentTargets,
    });
    const controlledScenario: ScenarioSpecification = {
      ...request.scenario,
      patient: {
        ...request.scenario.patient,
        archetype: 'working-age-mvc-polytrauma-recovery',
        ageRange: draft.candidate.ageRange,
        complexity: draft.candidate.complexity,
      },
      staff: staffForDocuments(request.scenario.staff, controlledDocuments),
      documents: {
        vendorProfile: request.scenario.documents.vendorProfile,
        include: controlledDocuments,
      },
      mistakes: controlledMistakes,
      sourceProfile: sourceProfile(controlledDocuments),
    };
    this.schemas.assert(SchemaIds.scenario, controlledScenario);
    this.compileScenario(controlledScenario);
    const controlledInput = {
      ...request,
      clinicalArchetypeDraft: draft,
      scenario: controlledScenario,
    };
    const response = await this.provider.generateStructured<{ readonly scenarioJson: string }>({
      taskType: 'scenario-authoring',
      promptTemplateId: this.profileScenarioPrompt.id,
      promptTemplateVersion: this.profileScenarioPrompt.version,
      prompt: `${this.profileScenarioPrompt.content}\n\nPROFILE AUTHORING REQUEST JSON:\n${stableStringify(controlledInput)}`,
      structuredInput: controlledInput,
      inputArtifactHashes: [draft.candidateContentHash, sha256(controlledScenario)],
      outputSchema: this.schemas.schema(SchemaIds.scenarioAuthoringModelResult),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    let scenario: ScenarioSpecification;
    try {
      const value = JSON.parse(response.value.scenarioJson) as ScenarioSpecification;
      scenario = {
        ...value,
        // Mistake definitions are compiler-owned targets for later, explicitly requested
        // variants. They do not mean that the immutable base contains those failures, and an
        // authoring model must not remove or rewrite them while drafting the base scenario.
        mistakes: controlledScenario.mistakes,
        patient: controlledScenario.patient,
        staff: staffForDocuments(value.staff ?? controlledScenario.staff, controlledDocuments),
        documents: {
          include: controlledDocuments,
          vendorProfile: controlledScenario.documents.vendorProfile,
          ...(value.documents?.occurrences
            ? {
                occurrences: value.documents.occurrences.filter((occurrence) =>
                  controlledDocuments.includes(occurrence.documentType),
                ),
              }
            : {}),
        },
        sourceProfile: sourceProfile(controlledDocuments),
      };
    } catch {
      throw new Error('The profile authoring assistant returned invalid scenario JSON.');
    }
    this.schemas.assert(SchemaIds.scenario, scenario);
    if (
      scenario.scenarioId !== request.scenario.scenarioId ||
      scenario.seed !== request.scenario.seed
    ) {
      throw new Error(
        'The profile authoring assistant changed the operator-controlled scenario identity.',
      );
    }
    if (scenario.patient.archetype !== controlledScenario.patient.archetype) {
      throw new Error(
        'The profile authoring assistant changed the profile clinical implementation.',
      );
    }
    if (scenario.episode.program !== request.scenario.episode.program) {
      throw new Error('The profile authoring assistant changed the controlled episode program.');
    }
    if (
      scenario.patient.ageRange[0] !== draft.candidate.ageRange[0] ||
      scenario.patient.ageRange[1] !== draft.candidate.ageRange[1] ||
      scenario.patient.complexity !== draft.candidate.complexity
    ) {
      throw new Error(
        'The profile authoring assistant changed immutable patient-profile constraints.',
      );
    }
    if (scenario.variants.length !== 1 || scenario.variants[0] !== 'base') {
      throw new Error(
        'The profile authoring assistant may only return an immutable base scenario.',
      );
    }
    const changedDocuments =
      scenario.documents.include.length !== controlledDocuments.length ||
      scenario.documents.include.some((documentType) => !requestedDocuments.has(documentType));
    if (changedDocuments) {
      throw new Error('The profile authoring assistant changed the profile-selected document set.');
    }
    this.compileScenario(scenario);
    return scenario;
  }

  async suggestTargetedVariant(input: {
    readonly request: TargetedVariantAuthoringRequest;
    readonly availableFailures: readonly AvailableTargetedFailure[];
  }): Promise<TargetedVariantAuthoringSuggestion> {
    this.schemas.assert(SchemaIds.targetedVariantAuthoringRequest, input.request);
    if (!input.availableFailures.length) {
      throw new Error('The base scenario does not declare any targeted failures.');
    }
    const controlledInput = {
      instruction: input.request.instruction,
      availableFailures: input.availableFailures,
    };
    const response = await this.provider.generateStructured<TargetedVariantAuthoringSuggestion>({
      taskType: 'targeted-variant-authoring',
      promptTemplateId: this.targetedVariantPrompt.id,
      promptTemplateVersion: this.targetedVariantPrompt.version,
      prompt: `${this.targetedVariantPrompt.content}\n\nCONTROLLED REQUEST JSON:\n${stableStringify(controlledInput)}`,
      structuredInput: controlledInput,
      inputArtifactHashes: [sha256(controlledInput)],
      outputSchema: this.schemas.schema(SchemaIds.targetedVariantAuthoringSuggestion),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    this.schemas.assert(SchemaIds.targetedVariantAuthoringSuggestion, response.value);
    if (new Set(response.value.targetRuleIds).size !== response.value.targetRuleIds.length) {
      throw new Error('The authoring assistant repeated a targeted failure rule.');
    }
    const availableRuleIds = new Set(input.availableFailures.map((failure) => failure.ruleId));
    const unavailable = response.value.targetRuleIds.filter(
      (ruleId) => !availableRuleIds.has(ruleId),
    );
    if (unavailable.length) {
      throw new Error(
        `The authoring assistant selected unavailable failures: ${unavailable.join(', ')}.`,
      );
    }
    return response.value;
  }
}

export class ProfileScenarioAuthoringError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ProfileScenarioAuthoringError';
  }
}

export class CampaignPlanningService {
  public constructor(
    private readonly submissions: CampaignSubmissionProvider,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async planAndEnqueue(request: {
    readonly policy: TenantWorkspacePolicy;
    readonly scenarios: readonly ScenarioSpecification[];
    readonly createdAt: string;
    readonly createdBy: string;
    readonly idempotencyKey: string;
    readonly targetedVariantRequest?: TargetedVariantRequest;
  }): Promise<CampaignPlan> {
    this.schemas.assert(SchemaIds.tenantWorkspacePolicy, request.policy);
    if (!request.scenarios.length) throw new Error('A campaign requires at least one scenario.');
    if (request.scenarios.length > request.policy.maximumScenariosPerCampaign) {
      throw new Error('Campaign exceeds the tenant workspace scenario limit.');
    }
    if (request.targetedVariantRequest && request.scenarios.length !== 1) {
      throw new Error('A targeted variant request must derive from exactly one base scenario.');
    }
    if (request.targetedVariantRequest) {
      this.schemas.assert(SchemaIds.targetedVariantRequest, request.targetedVariantRequest);
      const availableRules = new Set(
        request.scenarios[0]!.mistakes.map((mistake) => mistake.targetRule),
      );
      const unavailable = request.targetedVariantRequest.targetRuleIds.filter(
        (ruleId) => !availableRules.has(ruleId),
      );
      if (unavailable.length) {
        throw new Error(
          `Targeted variant requests unavailable scenario failures: ${unavailable.join(', ')}.`,
        );
      }
    }
    const scenarioIds = request.scenarios.map((scenario) => scenario.scenarioId);
    if (new Set(scenarioIds).size !== scenarioIds.length) {
      throw new Error('Campaign scenario IDs must be unique.');
    }
    for (const scenario of request.scenarios) {
      this.schemas.assert(SchemaIds.scenario, scenario);
      if (scenario.dataClassification !== 'synthetic') {
        throw new Error(`Campaign scenario ${scenario.scenarioId} is not synthetic.`);
      }
      const forbiddenFormats = scenario.outputs.formats.filter(
        (format) => !request.policy.allowedOutputFormats.includes(format),
      );
      if (forbiddenFormats.length) {
        throw new Error(
          `Scenario ${scenario.scenarioId} requests disallowed formats: ${forbiddenFormats.join(', ')}.`,
        );
      }
    }
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(request.idempotencyKey)) {
      throw new Error('Campaign Idempotency-Key format is invalid.');
    }
    const identity = {
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      idempotencyKey: request.idempotencyKey,
    };
    const campaignId = syntheticId('campaign', identity);
    const requestContentHash = sha256({
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      createdBy: request.createdBy,
      scenarios: request.scenarios,
      targetedVariantIntent: request.targetedVariantRequest
        ? {
            name: request.targetedVariantRequest.name,
            explanation: request.targetedVariantRequest.explanation,
            baseGenerationRunRecordId: request.targetedVariantRequest.baseGenerationRunRecordId,
            baseRunId: request.targetedVariantRequest.baseRunId,
            targetRuleIds: request.targetedVariantRequest.targetRuleIds,
            requestedBy: request.targetedVariantRequest.requestedBy,
          }
        : null,
    });
    const scenarioItems = request.scenarios.map((scenario, index) => {
      const scenarioContentHash = sha256(scenario);
      return {
        workItemId: syntheticId('work-item', { campaignId, scenarioContentHash }),
        scenarioId: scenario.scenarioId,
        scenarioContentHash,
        scenario,
        variants: request.targetedVariantRequest
          ? [request.targetedVariantRequest.variantId]
          : [...scenario.variants],
        ...(request.targetedVariantRequest
          ? { targetedVariantRequest: request.targetedVariantRequest }
          : {}),
        outputFormats: [...scenario.outputs.formats],
        priority: request.scenarios.length - index,
        idempotencyKey: sha256({
          tenantId: request.policy.tenantId,
          workspaceId: request.policy.workspaceId,
          campaignId,
          scenarioContentHash,
        }),
      };
    });
    const planWithoutHash = {
      schemaVersion: '1.0' as const,
      campaignId,
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      createdAt: request.createdAt,
      createdBy: request.createdBy,
      requestIdempotencyKey: request.idempotencyKey,
      status: 'planned' as const,
      dataClassification: 'synthetic' as const,
      maximumConcurrency: Math.min(request.policy.maximumConcurrentJobs, scenarioItems.length),
      scenarios: scenarioItems,
      requestContentHash,
    };
    const plan: CampaignPlan = {
      ...planWithoutHash,
      planContentHash: sha256(planWithoutHash),
    };
    this.schemas.assert(SchemaIds.campaignPlan, plan);
    const workItems: ServiceWorkItem[] = plan.scenarios.map((item) => ({
      schemaVersion: '1.0',
      workItemId: item.workItemId,
      campaignId: plan.campaignId,
      tenantId: plan.tenantId,
      workspaceId: plan.workspaceId,
      scenarioId: item.scenarioId,
      scenarioContentHash: item.scenarioContentHash,
      scenario: item.scenario,
      ...(item.targetedVariantRequest
        ? { targetedVariantRequest: item.targetedVariantRequest }
        : {}),
      idempotencyKey: item.idempotencyKey,
      priority: item.priority,
      status: 'queued',
      attempt: 0,
      maximumAttempts: request.policy.maximumAttempts,
      availableAt: request.createdAt,
      lease: null,
      resultRunIds: [],
      lastError: null,
      createdAt: request.createdAt,
      updatedAt: request.createdAt,
    }));
    for (const workItem of workItems) this.schemas.assert(SchemaIds.serviceWorkItem, workItem);
    const submitted = await this.submissions.submit(plan, workItems);
    await this.telemetry.record(
      telemetryEvent('campaign-planned', plan, request.createdAt, plan.campaignId, {
        campaignId: plan.campaignId,
        scenarioCount: plan.scenarios.length,
      }),
    );
    return submitted.plan;
  }
}

export class ClinicalArchetypeDraftService {
  public constructor(
    private readonly drafts: ClinicalArchetypeDraftRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async create(request: {
    readonly scope: TenantWorkspaceScope;
    readonly candidate: ClinicalArchetypeCandidate;
    readonly authoredBy: string;
    readonly createdAt: string;
  }): Promise<ClinicalArchetypeDraftRecord> {
    if (request.candidate.ageRange[0] > request.candidate.ageRange[1]) {
      throw new Error('Clinical archetype candidate ageRange must be ordered from low to high.');
    }
    const candidateContentHash = sha256(request.candidate);
    const existing = await this.drafts.list(request.scope);
    const unchanged = existing.find(
      (draft) =>
        draft.candidate.archetypeId === request.candidate.archetypeId &&
        draft.candidateContentHash === candidateContentHash,
    );
    if (unchanged) return unchanged;
    const revision =
      Math.max(
        0,
        ...existing
          .filter((draft) => draft.candidate.archetypeId === request.candidate.archetypeId)
          .map((draft) => draft.revision),
      ) + 1;
    const record: ClinicalArchetypeDraftRecord = {
      schemaVersion: '1.0',
      draftId: syntheticId('clinical-archetype-draft', {
        ...request.scope,
        archetypeId: request.candidate.archetypeId,
        revision,
        candidateContentHash,
      }),
      ...request.scope,
      revision,
      candidate: request.candidate,
      candidateContentHash,
      authoredBy: request.authoredBy,
      createdAt: request.createdAt,
      generationEligibility: 'not-published',
      reviewRequirement: 'clinical-and-visual',
      synthetic: true,
      dataClassification: 'synthetic',
    };
    this.schemas.assert(SchemaIds.clinicalArchetypeDraftRecord, record);
    await this.drafts.save(record);
    await this.telemetry.record(
      telemetryEvent('archetype-draft-created', request.scope, request.createdAt, record.draftId, {
        archetypeId: record.candidate.archetypeId,
        draftId: record.draftId,
        revision: record.revision,
      }),
    );
    return record;
  }
}

function rolesFor(targetType: HumanReviewTargetType): readonly HumanReviewRole[] {
  return targetType === 'vendor-profile' ? ['legal'] : ['clinical', 'visual'];
}

export class HumanReviewService {
  public constructor(
    private readonly reviews: HumanReviewRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async submit(request: {
    readonly scope: TenantWorkspaceScope;
    readonly targetType: HumanReviewTargetType;
    readonly targetId: string;
    readonly targetContentHash: string;
    readonly submittedBy: string;
    readonly submittedAt: string;
  }): Promise<HumanReviewRecord> {
    const record: HumanReviewRecord = {
      schemaVersion: '1.0',
      reviewId: syntheticId('review', {
        ...request.scope,
        targetType: request.targetType,
        targetId: request.targetId,
        targetContentHash: request.targetContentHash,
      }),
      ...request.scope,
      targetType: request.targetType,
      targetId: request.targetId,
      targetContentHash: request.targetContentHash,
      submittedBy: request.submittedBy,
      submittedAt: request.submittedAt,
      requiredRoles: rolesFor(request.targetType),
      decisions: [],
      status: 'pending',
      synthetic: true,
    };
    this.schemas.assert(SchemaIds.humanReviewRecord, record);
    await this.reviews.save(record);
    await this.telemetry.record(
      telemetryEvent('review-submitted', request.scope, request.submittedAt, record.reviewId, {
        reviewId: record.reviewId,
        targetType: record.targetType,
      }),
    );
    return record;
  }

  async decide(request: {
    readonly scope: TenantWorkspaceScope;
    readonly reviewId: string;
    readonly role: HumanReviewRole;
    readonly reviewerId: string;
    readonly disposition: 'approved' | 'rejected';
    readonly comment: string;
    readonly decidedAt: string;
  }): Promise<HumanReviewRecord> {
    const existing = await this.reviews.get(request.scope, request.reviewId);
    if (!existing) throw new Error(`Review ${request.reviewId} was not found in this workspace.`);
    if (existing.status !== 'pending') throw new Error('A completed review cannot be changed.');
    if (!existing.requiredRoles.includes(request.role)) {
      throw new Error(`Review role ${request.role} is not required for this target.`);
    }
    if (existing.decisions.some((decision) => decision.role === request.role)) {
      throw new Error(`Review role ${request.role} already has a decision.`);
    }
    if (request.reviewerId.replace('syn-reviewer-', 'syn-user-') === existing.submittedBy) {
      throw new Error('A submitter cannot approve their own review target.');
    }
    const decisions = [
      ...existing.decisions,
      {
        decisionId: syntheticId('review-decision', {
          reviewId: existing.reviewId,
          role: request.role,
          reviewerId: request.reviewerId,
          decidedAt: request.decidedAt,
        }),
        role: request.role,
        reviewerId: request.reviewerId,
        disposition: request.disposition,
        comment: request.comment,
        decidedAt: request.decidedAt,
      },
    ];
    const status = decisions.some((decision) => decision.disposition === 'rejected')
      ? 'rejected'
      : existing.requiredRoles.every((role) =>
            decisions.some(
              (decision) => decision.role === role && decision.disposition === 'approved',
            ),
          )
        ? 'approved'
        : 'pending';
    const updated: HumanReviewRecord = { ...existing, decisions, status };
    this.schemas.assert(SchemaIds.humanReviewRecord, updated);
    await this.reviews.save(updated);
    await this.telemetry.record(
      telemetryEvent('review-decided', request.scope, request.decidedAt, existing.reviewId, {
        disposition: request.disposition,
        reviewId: existing.reviewId,
        role: request.role,
        status,
      }),
    );
    return updated;
  }
}

export class RetentionPlanningService {
  public constructor(
    private readonly evaluations: RetentionEvaluationRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async evaluate(request: {
    readonly policy: TenantWorkspacePolicy;
    readonly artifacts: readonly RetentionArtifactDescriptor[];
    readonly evaluatedAt: string;
  }): Promise<RetentionEvaluation> {
    this.schemas.assert(SchemaIds.tenantWorkspacePolicy, request.policy);
    const threshold =
      Date.parse(request.evaluatedAt) - request.policy.artifactRetentionDays * 24 * 60 * 60 * 1000;
    const decisions = request.artifacts.map((artifact) => {
      const legalHold = request.policy.legalHold || artifact.legalHold;
      const pendingReview = !['approved', 'not-required'].includes(artifact.humanReviewStatus);
      const expired = Date.parse(artifact.createdAt) < threshold;
      if (legalHold)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'legal-hold' as const,
        };
      if (pendingReview)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'pending-human-review' as const,
        };
      if (!expired)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'retention-period-active' as const,
        };
      return {
        artifactId: artifact.artifactId,
        action: 'delete-eligible' as const,
        reason: 'approved-retention-expired' as const,
      };
    });
    const evaluation: RetentionEvaluation = {
      schemaVersion: '1.0',
      evaluationId: syntheticId('retention-evaluation', {
        tenantId: request.policy.tenantId,
        workspaceId: request.policy.workspaceId,
        evaluatedAt: request.evaluatedAt,
        artifacts: request.artifacts.map((artifact) => artifact.artifactId),
      }),
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      evaluatedAt: request.evaluatedAt,
      policyRetentionDays: request.policy.artifactRetentionDays,
      dryRun: true,
      decisions,
    };
    this.schemas.assert(SchemaIds.retentionEvaluation, evaluation);
    await this.evaluations.save(evaluation);
    await this.telemetry.record(
      telemetryEvent(
        'retention-evaluated',
        request.policy,
        request.evaluatedAt,
        evaluation.evaluationId,
        {
          artifactCount: decisions.length,
          deleteEligibleCount: decisions.filter((decision) => decision.action === 'delete-eligible')
            .length,
          dryRun: true,
        },
      ),
    );
    return evaluation;
  }
}

export interface ClaimedGenerationWork {
  readonly item: ServiceWorkItem;
  readonly run: GenerationRunRecord;
}

export function generationRunRecordId(workItemId: string): string {
  return syntheticId('generation-run-record', { workItemId });
}

export function queuedGenerationRunRecord(item: ServiceWorkItem): GenerationRunRecord {
  return {
    schemaVersion: '1.0',
    generationRunRecordId: generationRunRecordId(item.workItemId),
    campaignId: item.campaignId,
    workItemId: item.workItemId,
    tenantId: item.tenantId,
    workspaceId: item.workspaceId,
    scenarioId: item.scenarioId,
    scenarioContentHash: item.scenarioContentHash,
    ...(item.targetedVariantRequest ? { targetedVariantRequest: item.targetedVariantRequest } : {}),
    status: 'queued',
    requestedAt: item.createdAt,
    startedAt: null,
    completedAt: null,
    attempt: item.attempt,
    bundleLocators: [],
    lastError: item.lastError,
  };
}

export class GenerationWorkCoordinator {
  public constructor(
    private readonly queue: WorkQueue,
    private readonly runs: RunRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async claim(request: {
    readonly scope: TenantWorkspaceScope;
    readonly workerId: string;
    readonly now: string;
    readonly leaseSeconds: number;
  }): Promise<ClaimedGenerationWork | null> {
    const recovered = await this.queue.recoverExpired(request.scope, request.now);
    if (recovered > 0) {
      await this.telemetry.record(
        telemetryEvent('work-recovered', request.scope, request.now, request.workerId, {
          recoveredCount: recovered,
          workerId: request.workerId,
        }),
      );
    }
    const item = await this.queue.claim(
      request.scope,
      request.workerId,
      request.now,
      request.leaseSeconds,
    );
    if (!item) return null;
    this.schemas.assert(SchemaIds.serviceWorkItem, item);
    const run: GenerationRunRecord = {
      schemaVersion: '1.0',
      generationRunRecordId: generationRunRecordId(item.workItemId),
      campaignId: item.campaignId,
      workItemId: item.workItemId,
      tenantId: item.tenantId,
      workspaceId: item.workspaceId,
      scenarioId: item.scenarioId,
      scenarioContentHash: item.scenarioContentHash,
      ...(item.targetedVariantRequest
        ? { targetedVariantRequest: item.targetedVariantRequest }
        : {}),
      status: 'running',
      requestedAt: item.createdAt,
      startedAt: request.now,
      completedAt: null,
      attempt: item.attempt,
      bundleLocators: [],
      lastError: null,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-leased', request.scope, request.now, run.generationRunRecordId, {
        attempt: item.attempt,
        campaignId: item.campaignId,
        workItemId: item.workItemId,
        workerId: request.workerId,
      }),
    );
    return { item, run };
  }

  async complete(request: {
    readonly claimed: ClaimedGenerationWork;
    readonly workerId: string;
    readonly now: string;
    readonly bundleLocators: readonly RunBundleLocator[];
  }): Promise<GenerationRunRecord> {
    const scope = request.claimed.item;
    const completedItem = await this.queue.complete(
      scope,
      request.claimed.item.workItemId,
      request.workerId,
      request.now,
      request.bundleLocators.map((locator) => locator.runId),
    );
    this.schemas.assert(SchemaIds.serviceWorkItem, completedItem);
    const run: GenerationRunRecord = {
      ...request.claimed.run,
      status: 'completed',
      completedAt: request.now,
      bundleLocators: request.bundleLocators,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-completed', scope, request.now, run.generationRunRecordId, {
        runCount: request.bundleLocators.length,
        workItemId: completedItem.workItemId,
      }),
    );
    return run;
  }

  async fail(request: {
    readonly claimed: ClaimedGenerationWork;
    readonly workerId: string;
    readonly now: string;
    readonly error: NonNullable<ServiceWorkItem['lastError']>;
  }): Promise<GenerationRunRecord> {
    const scope = request.claimed.item;
    const failedItem = await this.queue.fail(
      scope,
      request.claimed.item.workItemId,
      request.workerId,
      request.now,
      request.error,
    );
    this.schemas.assert(SchemaIds.serviceWorkItem, failedItem);
    const run: GenerationRunRecord = {
      ...request.claimed.run,
      status: 'failed',
      completedAt: request.now,
      lastError: request.error,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-failed', scope, request.now, run.generationRunRecordId, {
        retryable: request.error.retryable,
        workItemId: failedItem.workItemId,
      }),
    );
    return run;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function coverageDashboardHtml(report: {
  readonly scenarioCount: number;
  readonly axes: {
    readonly programs: readonly string[];
    readonly documentTypes: readonly string[];
    readonly ruleIds: readonly string[];
    readonly outputFormats: readonly string[];
  };
  readonly gaps: readonly string[];
}): string {
  const cards = [
    ['Scenarios', report.scenarioCount],
    ['Programs', report.axes.programs.length],
    ['Document types', report.axes.documentTypes.length],
    ['QA rule families', report.axes.ruleIds.length],
    ['Output formats', report.axes.outputFormats.length],
    ['Explicit gates/gaps', report.gaps.length],
  ];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic EMR coverage</title><style>body{font:16px system-ui;margin:0;background:#f3f6f8;color:#142331}header{background:#174f68;color:white;padding:24px}main{max-width:1100px;margin:auto;padding:24px}.watermark{color:#9b2533;font-weight:700}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px}.card{background:white;border:1px solid #ccd9df;border-radius:8px;padding:18px}.value{font-size:30px;font-weight:700;color:#174f68}li{margin:8px 0}</style></head><body><header><div class="watermark">SYNTHETIC - NOT FOR CLINICAL USE</div><h1>Coverage dashboard</h1></header><main><div class="cards">${cards.map(([label, value]) => `<section class="card"><div class="value">${value}</div><div>${escapeHtml(String(label))}</div></section>`).join('')}</div><h2>Explicit gates and gaps</h2><ul>${report.gaps.map((gap) => `<li>${escapeHtml(gap)}</li>`).join('')}</ul></main></body></html>`;
}
