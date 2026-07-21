import type { ScenarioSpecification, ScenarioVariant, TargetedVariantRequest } from './scenario.js';

export type ServiceOutputFormat =
  | 'c-cda'
  | 'canonical-json'
  | 'dicom'
  | 'expected-qa-ledger'
  | 'fhir-r4'
  | 'page-images'
  | 'pdf'
  | 'scanner-artifacts';

export interface TenantWorkspacePolicy {
  readonly schemaVersion: '1.0';
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly enabled: true;
  readonly dataClassification: 'synthetic';
  readonly maximumScenariosPerCampaign: number;
  readonly maximumConcurrentJobs: number;
  readonly maximumAttempts: number;
  readonly allowedOutputFormats: readonly ServiceOutputFormat[];
  readonly artifactRetentionDays: number;
  readonly legalHold: boolean;
  readonly requireHumanReviewForNewGoldens: true;
  readonly requireHumanReviewForNewProfiles: true;
}

export interface CampaignScenarioPlanItem {
  readonly workItemId: string;
  readonly scenarioId: string;
  readonly scenarioContentHash: string;
  readonly scenario: ScenarioSpecification;
  readonly variants: readonly ScenarioVariant[];
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly outputFormats: readonly ServiceOutputFormat[];
  readonly priority: number;
  readonly idempotencyKey: string;
}

export interface CampaignPlan {
  readonly schemaVersion: '1.0';
  readonly campaignId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly requestIdempotencyKey: string;
  readonly status: 'planned';
  readonly dataClassification: 'synthetic';
  readonly maximumConcurrency: number;
  readonly scenarios: readonly CampaignScenarioPlanItem[];
  readonly requestContentHash: string;
  readonly planContentHash: string;
}

export type ServiceWorkItemStatus = 'cancelled' | 'completed' | 'failed' | 'queued' | 'running';

export interface ServiceWorkItem {
  readonly schemaVersion: '1.0';
  readonly workItemId: string;
  readonly campaignId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly scenarioId: string;
  readonly scenarioContentHash: string;
  readonly scenario: ScenarioSpecification;
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly idempotencyKey: string;
  readonly priority: number;
  readonly status: ServiceWorkItemStatus;
  readonly attempt: number;
  readonly maximumAttempts: number;
  readonly availableAt: string;
  readonly lease: {
    readonly workerId: string;
    readonly acquiredAt: string;
    readonly expiresAt: string;
  } | null;
  readonly resultRunIds: readonly string[];
  readonly lastError: {
    readonly type: string;
    readonly message: string;
    readonly retryable: boolean;
  } | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RunBundleLocator {
  readonly runId: string;
  readonly artifactUri: string;
  readonly objectKey: string;
  readonly totalBytes: number;
  readonly manifestContentHash: string;
  readonly publishedAt: string;
  readonly synthetic: true;
  readonly dataClassification: 'synthetic';
}

export interface GenerationRunRecord {
  readonly schemaVersion: '1.0';
  readonly generationRunRecordId: string;
  readonly campaignId: string;
  readonly workItemId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly scenarioId: string;
  readonly scenarioContentHash: string;
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly status: 'completed' | 'failed' | 'queued' | 'running';
  readonly requestedAt: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly attempt: number;
  readonly bundleLocators: readonly RunBundleLocator[];
  readonly lastError: ServiceWorkItem['lastError'];
}

export interface ClinicalArchetypeCandidate {
  readonly archetypeId: string;
  readonly displayName: string;
  readonly summary: string;
  readonly programs: readonly ('home-health' | 'hospice')[];
  readonly careSettings: readonly 'home'[];
  readonly ageRange: readonly [number, number];
  readonly complexity: 'high' | 'moderate';
  readonly documentObligations: readonly string[];
  readonly contentTargets: {
    readonly assessmentDomains: readonly string[];
    readonly minimumAssessmentFindings: number;
    readonly minimumMedications: number;
    readonly minimumOrders: number;
    readonly minimumCarePlanProblems: number;
    readonly narrativeDensity: 'dense' | 'standard';
  };
  readonly sourceProvenance: readonly {
    readonly sourceId: string;
    readonly sourceType: 'repository-design-authority' | 'synthetic-authoring-input';
    readonly location: string;
    readonly retrievedAt: string;
    readonly licenseNote: string;
  }[];
}

export interface ClinicalArchetypeDraftRecord {
  readonly schemaVersion: '1.0';
  readonly draftId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly revision: number;
  readonly candidate: ClinicalArchetypeCandidate;
  readonly candidateContentHash: string;
  readonly authoredBy: string;
  readonly createdAt: string;
  readonly generationEligibility: 'not-published';
  readonly reviewRequirement: 'clinical-and-visual';
  readonly synthetic: true;
  readonly dataClassification: 'synthetic';
}

export interface ScenarioAuthoringRequest {
  readonly schemaVersion: '1.0';
  readonly instruction: string;
  readonly scenario: ScenarioSpecification;
}

export interface ProfileScenarioAuthoringRequest {
  readonly schemaVersion: '1.0';
  readonly instruction: string;
  readonly scenario: ScenarioSpecification;
}

export interface TargetedVariantAuthoringRequest {
  readonly schemaVersion: '1.0';
  readonly instruction: string;
}

export interface TargetedVariantAuthoringSuggestion {
  readonly schemaVersion: '1.0';
  readonly name: string;
  readonly explanation: string;
  readonly targetRuleIds: TargetedVariantRequest['targetRuleIds'];
}

export type HumanReviewRole = 'clinical' | 'legal' | 'visual';
export type HumanReviewTargetType = 'clinical-archetype' | 'golden-artifact' | 'vendor-profile';

export interface HumanReviewDecision {
  readonly decisionId: string;
  readonly role: HumanReviewRole;
  readonly reviewerId: string;
  readonly disposition: 'approved' | 'rejected';
  readonly comment: string;
  readonly decidedAt: string;
}

export interface HumanReviewRecord {
  readonly schemaVersion: '1.0';
  readonly reviewId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly targetType: HumanReviewTargetType;
  readonly targetId: string;
  readonly targetContentHash: string;
  readonly submittedBy: string;
  readonly submittedAt: string;
  readonly requiredRoles: readonly HumanReviewRole[];
  readonly decisions: readonly HumanReviewDecision[];
  readonly status: 'approved' | 'pending' | 'rejected';
  readonly synthetic: true;
}

export interface RetentionArtifactDescriptor {
  readonly artifactId: string;
  readonly artifactClass: 'evidence' | 'golden' | 'run-bundle' | 'temporary';
  readonly createdAt: string;
  readonly contentHash: string;
  readonly legalHold: boolean;
  readonly humanReviewStatus: 'approved' | 'not-required' | 'pending' | 'rejected';
}

export interface RetentionEvaluation {
  readonly schemaVersion: '1.0';
  readonly evaluationId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly evaluatedAt: string;
  readonly policyRetentionDays: number;
  readonly dryRun: true;
  readonly decisions: readonly {
    readonly artifactId: string;
    readonly action: 'delete-eligible' | 'retain';
    readonly reason:
      | 'approved-retention-expired'
      | 'legal-hold'
      | 'pending-human-review'
      | 'retention-period-active';
  }[];
}

export interface ServiceTelemetryEvent {
  readonly eventId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly operation:
    | 'archetype-draft-created'
    | 'campaign-planned'
    | 'retention-evaluated'
    | 'review-decided'
    | 'review-submitted'
    | 'work-completed'
    | 'work-enqueued'
    | 'work-failed'
    | 'work-leased'
    | 'work-recovered';
  readonly occurredAt: string;
  readonly correlationId: string;
  readonly attributes: Readonly<Record<string, boolean | number | string>>;
  readonly dataClassification: 'operational-metadata';
}
