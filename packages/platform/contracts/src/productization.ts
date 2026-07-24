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

export type MaintainedPatientClinicalModel =
  | 'hospice-end-stage-dementia'
  | 'hospice-metastatic-lung-cancer'
  | 'older-adult-heart-failure-post-hospital'
  | 'post-stroke-home-health-rehabilitation'
  | 'working-age-mvc-polytrauma-recovery';

export type GeneratedPatientClinicalModel = `syn-archetype-${string}`;
export type PatientClinicalModel = MaintainedPatientClinicalModel | GeneratedPatientClinicalModel;

export type MedicationDoseUnit = 'g' | 'mcg' | 'mg' | 'mL' | 'unit';
export type MedicationRoute = 'inhaled' | 'oral' | 'subcutaneous' | 'topical' | 'transdermal';
export type MedicationFrequency =
  | 'as-needed'
  | 'at-bedtime'
  | 'continuous'
  | 'every-six-hours-as-needed'
  | 'every-eight-hours'
  | 'once-daily'
  | 'once-daily-as-needed'
  | 'once-daily-evening'
  | 'three-times-daily'
  | 'twice-daily'
  | 'weekly';

export interface ClinicalArchetypeDefinition {
  readonly schemaVersion: '1.0';
  readonly program: ScenarioSpecification['episode']['program'];
  readonly primaryCondition: {
    readonly icd10Code: string;
    readonly display: string;
  };
  readonly sexAtBirth: ScenarioSpecification['patient']['sexAtBirth'];
  readonly ageRange: readonly [number, number];
  readonly complexity: ScenarioSpecification['patient']['complexity'];
  readonly episodeDurationDays: number;
  readonly documentTypes: ScenarioSpecification['documents']['include'];
  readonly medications: readonly {
    readonly name: string;
    readonly dose: { readonly value: number; readonly unit: MedicationDoseUnit };
    readonly route: MedicationRoute;
    readonly frequency: MedicationFrequency;
    readonly prn: boolean;
    readonly indication: string;
  }[];
  readonly orders: readonly {
    readonly name: string;
    readonly instructions: string;
    readonly indication: string;
    readonly visitSchedule?: {
      readonly documentType: 'rn-visit-note';
      readonly segments: readonly {
        readonly visitsPerWeek: number;
        readonly weeks: number;
      }[];
    };
  }[];
  readonly carePlanProblems: readonly {
    readonly problem: string;
    readonly goal: string;
    readonly intervention: string;
  }[];
  readonly assessmentFindings: readonly {
    readonly key: string;
    readonly domain:
      | 'cardiopulmonary'
      | 'caregiver-support'
      | 'cognition'
      | 'elimination'
      | 'functional-status'
      | 'homebound-status'
      | 'integumentary'
      | 'medication-management'
      | 'nutrition-hydration'
      | 'pain'
      | 'psychosocial'
      | 'safety'
      | 'sensory'
      | 'service-needs';
    readonly label: string;
    readonly response:
      | { readonly kind: 'coded'; readonly display: string }
      | {
          readonly kind: 'quantity';
          readonly value: number;
          readonly unit: 'bpm' | 'breaths/min' | 'degF' | 'lb' | 'mmHg' | 'percent' | 'score';
        };
    readonly clinicalSignificance: 'baseline' | 'needs-intervention' | 'needs-monitoring';
  }[];
}

export interface PatientProfileRecord {
  readonly schemaVersion: '1.0';
  readonly profileId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly revision: number;
  readonly name: string;
  readonly description: string;
  readonly clinicalModel: PatientClinicalModel;
  readonly ageRange: readonly [number, number];
  readonly complexity: 'high' | 'moderate';
  readonly clinicalDefinition?: ClinicalArchetypeDefinition;
  readonly profileContentHash: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly synthetic: true;
  readonly dataClassification: 'synthetic';
}

export type StoredPatientProfileRecord = ClinicalArchetypeDraftRecord | PatientProfileRecord;

export interface PatientProfileAuthoringRequest {
  readonly schemaVersion: '1.0';
  readonly name: string;
  readonly description: string;
}

export interface PatientProfileAuthoringSuggestion {
  readonly schemaVersion: '1.0';
  readonly description: string;
  readonly clinicalDefinition: ClinicalArchetypeDefinition;
  readonly originality: {
    readonly nearestExistingProfile: string;
    readonly differentiationSummary: string;
    readonly materialDifferences: readonly string[];
  };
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
  readonly triggerDocumentId?: string;
  readonly comparisonDocumentId?: string;
}

export interface TargetedVariantAuthoringSuggestion {
  readonly schemaVersion: '1.0';
  readonly name: string;
  readonly explanation: string;
  readonly targetRuleIds: TargetedVariantRequest['targetRuleIds'];
}

export type HumanReviewRole = 'clinical' | 'legal' | 'visual';
export type HumanReviewTargetType = 'golden-artifact' | 'vendor-profile';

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
    | 'patient-profile-created'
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
