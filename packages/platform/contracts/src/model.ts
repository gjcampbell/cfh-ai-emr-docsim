import type { ClinicalQuantity } from '@synthetic-emr/domain-kernel';
import type { EpisodeProgram, InitialDocumentType, StaffRole, TargetRuleId } from './scenario.js';

export type TruthStatus = 'false' | 'simulated-not-observable' | 'true' | 'uncertain';
export type KnowledgeStatus = 'communicated' | 'known' | 'suspected' | 'unknown' | 'unread';
export type RecordStatus =
  'conflicting' | 'corrected' | 'documented' | 'omitted' | 'stale' | 'superseded';
export type AuthorityType =
  | 'assessment'
  | 'caregiver-report'
  | 'imported-record'
  | 'inference'
  | 'narrative'
  | 'order'
  | 'patient-report'
  | 'profile';
export type EvidenceConfidence = 'deterministic' | 'high' | 'low' | 'medium';
export type RecordSurface =
  | 'active-orders'
  | 'allergy-profile'
  | 'care-plan'
  | 'clinical-document'
  | 'comprehensive-assessment'
  | 'discharge-summary'
  | 'idt-care-plan'
  | 'medication-profile'
  | 'narrative-note'
  | 'recertification'
  | 'visit-signature-log';

export interface SyntheticPatient {
  readonly patientId: string;
  readonly synthetic: true;
  readonly displayName: string;
  readonly birthDate: string;
  readonly sexAtBirth: 'female' | 'male' | 'unknown';
  readonly address: {
    readonly line1: string;
    readonly city: string;
    readonly state: string;
    readonly postalCode: string;
    readonly country: 'US';
  };
  readonly contact: {
    readonly phone: string;
    readonly email: string;
  };
}

export interface CareEpisode {
  readonly episodeId: string;
  readonly program: EpisodeProgram;
  readonly careSetting: 'home';
  readonly startAt: string;
  readonly endAt: string;
  readonly primaryCondition: {
    readonly conceptId: string;
    readonly display: string;
  };
}

export interface Encounter {
  readonly encounterId: string;
  readonly episodeId: string;
  readonly type:
    | 'documentation-event'
    | 'hospital-discharge'
    | 'program-transition'
    | 'rn-home-visit'
    | 'start-of-care';
  readonly occurredAt: string;
  readonly authoredAt: string;
}

export interface StaffActor {
  readonly actorId: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly synthetic: true;
  readonly documentationStyle: 'brief' | 'concise';
  readonly workload: 'high' | 'normal';
  readonly correctionBehavior: 'responds-after-qa-query' | 'routine';
  readonly accessibleSurfaces: readonly RecordSurface[];
}

export interface ActorKnowledgeSnapshot {
  readonly snapshotId: string;
  readonly actorId: string;
  readonly effectiveAt: string;
  readonly knownFactIds: readonly string[];
  readonly unreadFactIds: readonly string[];
  readonly inaccessibleFactIds: readonly string[];
}

export type FactValue =
  | AssessmentFindingFactValue
  | CarePlanProblemFactValue
  | ClinicalDocumentSectionFactValue
  | InterventionFactValue
  | MedicationFactValue
  | OrderFactValue
  | QualityObligationFactValue
  | SymptomFactValue;

export interface ClinicalDocumentSectionFactValue {
  readonly kind: 'clinical-document-section';
  readonly sectionFactId: string;
  readonly documentType: InitialDocumentType;
  readonly occurrenceId: string | null;
  readonly sectionId: string;
  readonly fields: readonly {
    readonly fieldId: string;
    readonly value: string;
  }[];
}

export type AssessmentDomain =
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

export type AssessmentResponse =
  | {
      readonly kind: 'coded';
      readonly code: string;
      readonly display: string;
    }
  | {
      readonly kind: 'quantity';
      readonly quantity: ClinicalQuantity<
        'bpm' | 'breaths/min' | 'degF' | 'lb' | 'mmHg' | 'percent' | 'score'
      >;
    };

export interface AssessmentFindingFactValue {
  readonly kind: 'assessment-finding';
  readonly findingId: string;
  readonly domain: AssessmentDomain;
  readonly itemCode: string;
  readonly label: string;
  readonly response: AssessmentResponse;
  readonly observedAt: string;
  readonly clinicalSignificance: 'baseline' | 'needs-intervention' | 'needs-monitoring';
}

export interface QualityObligationFactValue {
  readonly kind: 'quality-obligation';
  readonly obligationId: string;
  readonly ruleId: Exclude<TargetRuleId, 'MED-001' | 'ORD-001' | 'POC-001'>;
  readonly category:
    | 'allergy-reconciliation'
    | 'cross-discipline-alignment'
    | 'discharge-continuity'
    | 'signature-authentication'
    | 'timely-recertification';
  readonly triggerStatement: string;
  readonly expectedRecordStatement: string;
}

export interface MedicationFactValue {
  readonly kind: 'medication';
  readonly medicationId: string;
  readonly name: string;
  readonly dose: ClinicalQuantity<'mg'>;
  readonly route: 'oral';
  readonly frequency:
    | 'every-six-hours-as-needed'
    | 'every-eight-hours'
    | 'once-daily'
    | 'once-daily-as-needed'
    | 'once-daily-evening'
    | 'twice-daily';
  readonly prn: boolean;
  readonly reason:
    | 'edema-or-dyspnea'
    | 'heart-failure-or-hypertension'
    | 'heart-rate-control'
    | 'hyperlipidemia'
    | 'multimodal-pain-control'
    | 'neuropathic-pain-control'
    | 'opioid-bowel-regimen'
    | 'venous-thromboembolism-prophylaxis'
    | 'vascular-protection';
}

export interface OrderFactValue {
  readonly kind: 'order';
  readonly orderId: string;
  readonly treatment:
    | 'daily-weight-monitoring'
    | 'low-sodium-diet'
    | 'oxygen-via-nasal-cannula'
    | 'physical-therapy-evaluation'
    | 'skilled-nursing-visits'
    | 'surgical-wound-care'
    | 'weight-bearing-precautions';
  readonly flowRate: ClinicalQuantity<'L/min'> | null;
  readonly indication:
    | 'activity-intolerance'
    | 'heart-failure-management'
    | 'home-safety-and-deconditioning'
    | 'fluid-volume-management'
    | 'polytrauma-recovery'
    | 'postoperative-wound-management'
    | 'worsening-dyspnea';
  readonly effectiveStart: string;
}

export interface SymptomFactValue {
  readonly kind: 'symptom';
  readonly symptomId: string;
  readonly name: 'dyspnea';
  readonly severity: 'worsening';
  readonly observedAt: string;
}

export interface CarePlanProblemFactValue {
  readonly kind: 'care-plan-problem';
  readonly problemId: string;
  readonly problem:
    | 'activity-intolerance'
    | 'acute-traumatic-pain'
    | 'fall-risk'
    | 'impaired-mobility'
    | 'medication-management-complexity'
    | 'postoperative-wounds'
    | 'worsening-dyspnea';
  readonly goal:
    | 'no-falls-through-episode'
    | 'patient-or-caregiver-explains-medication-regimen'
    | 'patient-reports-improved-breathing'
    | 'pain-remains-controlled-for-therapy'
    | 'safely-transfers-with-caregiver'
    | 'surgical-wounds-heal-without-infection'
    | 'tolerates-room-to-room-ambulation-with-rest-break';
  readonly intervention:
    | 'assess-fall-risk-and-reinforce-device-use'
    | 'assess-respiratory-status-and-escalate'
    | 'coordinate-analgesia-and-nonpharmacologic-relief'
    | 'monitor-incisions-and-teach-infection-precautions'
    | 'reconcile-medications-and-teach-high-risk-precautions'
    | 'train-protected-transfers-and-device-use'
    | 'teach-energy-conservation-and-pacing';
}

export interface InterventionFactValue {
  readonly kind: 'intervention';
  readonly interventionId: string;
  readonly treatment: 'oxygen-via-nasal-cannula';
  readonly flowRate: ClinicalQuantity<'L/min'>;
  readonly performedAt: string;
  readonly response: 'dyspnea-improved';
}

export interface RecordFact {
  readonly factId: string;
  readonly value: FactValue;
  readonly truthStatus: TruthStatus;
  readonly knowledgeStatus: KnowledgeStatus;
  readonly recordStatus: RecordStatus;
  readonly authorityType: AuthorityType;
  readonly confidence: EvidenceConfidence;
  readonly evidenceReferences: readonly string[];
  readonly occurrenceAt: string;
  readonly authoredAt: string;
  readonly effectiveStart: string;
  readonly effectiveEnd: string | null;
}

export interface RecordSurfaceState {
  readonly surface: RecordSurface;
  readonly availability: 'available' | 'unavailable';
  readonly effectiveAt: string;
  readonly facts: readonly RecordFact[];
  readonly unavailableReason: string | null;
}

export interface RecordState {
  readonly stateId: string;
  readonly effectiveAt: string;
  readonly surfaces: readonly RecordSurfaceState[];
}

export interface CaseLedger {
  readonly ledgerId: string;
  readonly scenarioId: string;
  readonly seed: number;
  readonly synthetic: true;
  readonly patient: SyntheticPatient;
  readonly episode: CareEpisode;
  readonly encounters: readonly Encounter[];
  readonly staff: readonly StaffActor[];
  readonly actorKnowledge: readonly ActorKnowledgeSnapshot[];
  readonly clinicalReality: readonly RecordFact[];
  readonly expectedRecordState: RecordState;
}

export type MutationOperatorType = 'OmitRecordFact';

export interface MistakeInstance {
  readonly mistakeId: string;
  readonly mistakeDefinitionId: string;
  readonly scenarioId: string;
  readonly patientId: string;
  readonly episodeId: string;
  readonly actorId: string;
  readonly causeType: 'documentation-omission' | 'workflow-omission';
  readonly introducedAt: string;
  readonly activePeriod: { readonly start: string; readonly end: string | null };
  readonly targetRuleIds: readonly TargetRuleId[];
  readonly mutationOperator: MutationOperatorType;
  readonly affectedObjectIds: readonly string[];
  readonly affectedDocumentIds: readonly string[];
  readonly beforeFactIds: readonly string[];
  readonly afterFactIds: readonly string[];
  readonly expectedEvidence: readonly string[];
  readonly expectedSeverity: 'high' | 'medium';
  readonly expectedQaDisposition: 'finding' | 'resolved';
  readonly correctionPlan: {
    readonly mode: 'profile-order-plan-update-plus-addendum';
    readonly scheduledAt: string;
  };
}

export interface CorrectionEvent {
  readonly correctionId: string;
  readonly mistakeId: string;
  readonly occurredAt: string;
  readonly mode: 'addendum' | 'profile-update';
  readonly correctedFactIds: readonly string[];
  readonly supersedesDocumentIds: readonly string[];
}

export interface VariantRecord {
  readonly variantId: string;
  readonly actualRecordState: RecordState;
  readonly mistakes: readonly MistakeInstance[];
  readonly corrections: readonly CorrectionEvent[];
}
