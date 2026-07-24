import type { VendorProfileId } from './research.js';
import type {
  ClinicalArchetypeCandidate,
  ClinicalArchetypeDefinition,
  PatientClinicalModel,
} from './productization.js';

export type LegacyScenarioVariant =
  | 'positive'
  | 'matched-negative'
  | 'repaired'
  | 'incomplete-packet'
  | 'historical-distractor'
  | 'source-authority';

export type TargetedScenarioVariant = `targeted-${string}`;

export type ScenarioVariant = 'base' | LegacyScenarioVariant | TargetedScenarioVariant;

export type TargetRuleId =
  'ALL-001' | 'DIS-001' | 'IDT-001' | 'MED-001' | 'ORD-001' | 'POC-001' | 'SIG-001' | 'TMP-001';

export interface TargetedVariantRequest {
  readonly schemaVersion: '1.0';
  readonly variantId: TargetedScenarioVariant;
  readonly kind: 'targeted-failure';
  readonly name: string;
  readonly explanation: string;
  readonly baseGenerationRunRecordId: string;
  readonly baseRunId: string;
  readonly triggerDocumentId?: string;
  readonly comparisonDocumentId?: string;
  readonly targetRuleIds: readonly TargetRuleId[];
  readonly requestedBy: string;
  readonly requestedAt: string;
  readonly immutable: true;
}

export type ClinicalArchetype = PatientClinicalModel;

export type EpisodeProgram = 'home-health' | 'hospice';

export type DocumentOccurrenceEvent =
  | 'ambulatory-follow-up'
  | 'initial'
  | 'diagnostic-study'
  | 'emergency-evaluation'
  | 'inpatient-admission'
  | 'inpatient-round'
  | 'operative-event'
  | 'procedure-event'
  | 'psychiatric-evaluation'
  | 'resumption-of-care'
  | 'routine-visit'
  | 'prn-visit'
  | 'interdisciplinary-review'
  | 'assessment-update'
  | 'order-update'
  | 'profile-update'
  | 'care-plan-review'
  | 'recertification'
  | 'closure'
  | 'bereavement-follow-up'
  | 'therapy-evaluation';

export type StaffRole =
  | 'aide'
  | 'chaplain'
  | 'medical-social-worker'
  | 'physician'
  | 'physical-therapist'
  | 'registered-nurse';

export interface ScenarioSpecification {
  readonly schemaVersion: '1.0';
  readonly scenarioId: string;
  readonly seed: number;
  readonly purpose: 'qa-evaluation';
  readonly dataClassification: 'synthetic';
  readonly patient: {
    readonly archetype: ClinicalArchetype;
    readonly ageRange: readonly [number, number];
    readonly sexAtBirth: 'female' | 'male' | 'unknown';
    readonly complexity: 'high' | 'moderate';
    readonly clinicalDefinition?: ClinicalArchetypeDefinition;
  };
  readonly episode: {
    readonly program: EpisodeProgram;
    readonly careSetting: 'home';
    readonly startDate: string;
    readonly durationDays: number;
  };
  readonly staff: readonly StaffScenarioInput[];
  readonly documents: {
    readonly vendorProfile: VendorProfileId;
    readonly include: readonly InitialDocumentType[];
    readonly occurrences?: readonly DocumentOccurrenceInput[];
  };
  readonly mistakes: readonly MistakeScenarioInput[];
  readonly variants: readonly ScenarioVariant[];
  readonly sourceProfile?:
    | {
        readonly draftId: string;
        readonly revision: number;
        readonly candidateContentHash: string;
        readonly archetypeId: string;
        readonly displayName: string;
        readonly summary: string;
        readonly documentObligations: readonly string[];
        readonly deferredDocumentObligations: readonly string[];
        readonly baselineOnlyDocumentObligations: readonly string[];
        readonly contentTargets: ClinicalArchetypeCandidate['contentTargets'];
      }
    | {
        readonly profileId: string;
        readonly revision: number;
        readonly profileContentHash: string;
        readonly name: string;
        readonly description: string;
      };
  readonly outputs: {
    readonly formats: readonly (
      | 'c-cda'
      | 'canonical-json'
      | 'dicom'
      | 'expected-qa-ledger'
      | 'fhir-r4'
      | 'page-images'
      | 'pdf'
      | 'scanner-artifacts'
    )[];
    readonly pdf: {
      readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
    };
  };
}

export interface StaffScenarioInput {
  readonly actorId: string;
  readonly role: StaffRole;
  readonly experienceLevel?: 'intermediate' | 'senior';
  readonly workload?: 'high' | 'normal';
  readonly documentationStyle: 'brief' | 'concise';
  readonly correctionBehavior?: 'responds-after-qa-query';
}

export interface MistakeScenarioInput {
  readonly targetRule: TargetRuleId;
  readonly mutation:
    | 'omit-allergy-status-from-profile'
    | 'omit-discipline-concern-from-idt-plan'
    | 'omit-unresolved-goal-from-discharge-summary'
    | 'omit-visit-authentication'
    | 'omit-timely-recertification'
    | 'document-treatment-without-active-order'
    | 'omit-active-medication-from-profile'
    | 'omit-new-symptom-from-care-plan';
  readonly introducedAt: string;
  readonly repairAfterHours: number;
}

export type InitialDocumentType =
  | 'active-orders'
  | 'aide-visit-note'
  | 'allergy-profile'
  | 'ambulatory-consult-note'
  | 'ambulatory-progress-note'
  | 'bereavement-plan'
  | 'chaplain-note'
  | 'death-visit-summary'
  | 'discharge-summary'
  | 'diagnostic-imaging-report'
  | 'emergency-department-note'
  | 'hope-assessment'
  | 'idg-note'
  | 'idt-care-plan'
  | 'inpatient-admission-history-physical'
  | 'inpatient-progress-note'
  | 'laboratory-report'
  | 'medical-social-work-note'
  | 'mental-health-progress-note'
  | 'medication-profile'
  | 'oasis-e2-assessment'
  | 'plan-of-care'
  | 'physical-therapy-evaluation'
  | 'physical-therapy-progress-note'
  | 'prn-visit-note'
  | 'procedure-note'
  | 'psychiatry-initial-evaluation'
  | 'recertification'
  | 'referral-intake'
  | 'rn-visit-note'
  | 'start-of-care-assessment'
  | 'therapy-visit-note'
  | 'operative-note'
  | 'visit-signature-log';

export interface DocumentOccurrenceInput {
  readonly occurrenceId: string;
  readonly documentType: InitialDocumentType;
  readonly eventType: DocumentOccurrenceEvent;
  readonly dueAt: string;
}

export interface CompiledScenarioPlan {
  readonly scenario: ScenarioSpecification;
  readonly compiledAt: string;
  readonly catalogLock: {
    readonly catalogReleaseId: 'catalog-post-acute-1.0.0' | 'catalog-post-acute-2.0.0';
    readonly mistakeDefinitionReleaseId:
      'mistakes-careficient-targets-1.0.0' | 'mistakes-post-acute-2.0.0';
    readonly vendorProfileId: VendorProfileId;
  };
  readonly stageSubseeds: Readonly<Record<string, number>>;
  readonly documentObligations: readonly DocumentObligation[];
  readonly variants: readonly ScenarioVariant[];
}

export interface DocumentObligation {
  readonly obligationId: string;
  readonly documentType: InitialDocumentType;
  readonly occurrenceId: string;
  readonly occurrenceSequence: number;
  readonly eventType: DocumentOccurrenceEvent;
  readonly required: true;
  readonly dueAt: string;
  readonly authorRole: StaffRole;
}
