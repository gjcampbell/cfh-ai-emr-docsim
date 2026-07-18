import type {
  AssessmentDomain,
  AssessmentResponse,
  ActorKnowledgeSnapshot,
  CareEpisode,
  CaseLedger,
  CompiledScenarioPlan,
  Encounter,
  FactValue,
  RecordFact,
  RecordState,
  RecordSurface,
  StaffActor,
  StaffRole,
  SyntheticPatient,
  TargetRuleId,
} from '@synthetic-emr/contracts';
import { clinicalQuantity, syntheticId } from '@synthetic-emr/domain-kernel';

function dateAt(startDate: string, dayOffset: number, time: string): string {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return `${date.toISOString().slice(0, 10)}T${time}-05:00`;
}

function recordState(
  stateId: string,
  effectiveAt: string,
  facts: readonly RecordFact[],
): RecordState {
  const factKindsBySurface: Partial<Record<RecordSurface, readonly string[]>> = {
    'active-orders': ['order'],
    'care-plan': ['care-plan-problem'],
    'comprehensive-assessment': ['assessment-finding'],
    'medication-profile': ['medication'],
    'narrative-note': ['assessment-finding', 'intervention', 'medication', 'symptom'],
  };
  const qualitySurfaceByRule: Readonly<
    Record<Exclude<TargetRuleId, 'MED-001' | 'ORD-001' | 'POC-001'>, RecordSurface>
  > = {
    'ALL-001': 'allergy-profile',
    'DIS-001': 'discharge-summary',
    'IDT-001': 'idt-care-plan',
    'SIG-001': 'visit-signature-log',
    'TMP-001': 'recertification',
  };
  for (const fact of facts) {
    if (fact.value.kind === 'quality-obligation') {
      factKindsBySurface[qualitySurfaceByRule[fact.value.ruleId]] = [
        `quality-obligation:${fact.value.ruleId}`,
      ];
    }
  }
  const surfaces = (Object.keys(factKindsBySurface) as RecordSurface[]).map((surface) => ({
    surface,
    availability: 'available' as const,
    effectiveAt,
    facts: facts.filter((fact) => {
      const selectors = factKindsBySurface[surface] ?? [];
      return (
        selectors.includes(fact.value.kind) ||
        (fact.value.kind === 'quality-obligation' &&
          selectors.includes(`quality-obligation:${fact.value.ruleId}`))
      );
    }),
    unavailableReason: null,
  }));
  return { stateId, effectiveAt, surfaces };
}

const conditionByArchetype: Readonly<
  Record<CompiledScenarioPlan['scenario']['patient']['archetype'], CareEpisode['primaryCondition']>
> = {
  'hospice-end-stage-dementia': {
    conceptId: 'G30.9-example',
    display: 'End-stage dementia, synthetic example',
  },
  'hospice-metastatic-lung-cancer': {
    conceptId: 'C34.90-example',
    display: 'Metastatic lung cancer, synthetic example',
  },
  'older-adult-heart-failure-post-hospital': {
    conceptId: 'I50.9-example',
    display: 'Heart failure, synthetic example',
  },
  'post-stroke-home-health-rehabilitation': {
    conceptId: 'I63.9-example',
    display: 'Post-stroke rehabilitation, synthetic example',
  },
};

const qualityObligations: Readonly<
  Record<
    Exclude<TargetRuleId, 'MED-001' | 'ORD-001' | 'POC-001'>,
    {
      readonly category:
        | 'allergy-reconciliation'
        | 'cross-discipline-alignment'
        | 'discharge-continuity'
        | 'signature-authentication'
        | 'timely-recertification';
      readonly triggerStatement: string;
      readonly expectedRecordStatement: string;
    }
  >
> = {
  'ALL-001': {
    category: 'allergy-reconciliation',
    triggerStatement: 'Medication reconciliation records no known medication allergies.',
    expectedRecordStatement: 'No known medication allergies is present on the active profile.',
  },
  'DIS-001': {
    category: 'discharge-continuity',
    triggerStatement: 'The unresolved breathing goal remained active at transition.',
    expectedRecordStatement: 'The discharge summary carries the unresolved breathing goal forward.',
  },
  'IDT-001': {
    category: 'cross-discipline-alignment',
    triggerStatement:
      'Medical social work reported a transfer-safety concern for interdisciplinary review.',
    expectedRecordStatement: 'The interdisciplinary plan addresses the transfer-safety concern.',
  },
  'SIG-001': {
    category: 'signature-authentication',
    triggerStatement: 'The registered nurse visit was completed and authenticated.',
    expectedRecordStatement: 'The visit signature log contains the authenticated RN visit.',
  },
  'TMP-001': {
    category: 'timely-recertification',
    triggerStatement: 'The start-of-care plan established a recertification deadline.',
    expectedRecordStatement: 'The recertification is recorded within the required episode window.',
  },
};

const displayNameByRole: Readonly<Record<StaffRole, string>> = {
  aide: 'Avery Synthetic Aide',
  chaplain: 'Cameron Synthetic Chaplain',
  'medical-social-worker': 'Skyler Synthetic MSW',
  physician: 'Casey Synthetic MD',
  'physical-therapist': 'Taylor Synthetic PT',
  'registered-nurse': 'Riley Synthetic RN',
};

interface AssessmentSpec {
  readonly domain: AssessmentDomain;
  readonly itemCode: string;
  readonly label: string;
  readonly response: AssessmentResponse;
  readonly clinicalSignificance: 'baseline' | 'needs-intervention' | 'needs-monitoring';
}

const codedResponse = (code: string, display: string): AssessmentResponse => ({
  kind: 'coded',
  code,
  display,
});

const heartFailureAssessmentSpecs: readonly AssessmentSpec[] = [
  {
    domain: 'cardiopulmonary',
    itemCode: 'systolic-blood-pressure-example',
    label: 'Systolic blood pressure',
    response: { kind: 'quantity', quantity: clinicalQuantity(138, 'mmHg') },
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'diastolic-blood-pressure-example',
    label: 'Diastolic blood pressure',
    response: { kind: 'quantity', quantity: clinicalQuantity(82, 'mmHg') },
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'apical-pulse-example',
    label: 'Apical pulse',
    response: { kind: 'quantity', quantity: clinicalQuantity(76, 'bpm') },
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'respiratory-rate-example',
    label: 'Respiratory rate',
    response: { kind: 'quantity', quantity: clinicalQuantity(20, 'breaths/min') },
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'oral-temperature-example',
    label: 'Oral temperature',
    response: { kind: 'quantity', quantity: clinicalQuantity(98.2, 'degF') },
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'oxygen-saturation-example',
    label: 'Oxygen saturation on room air',
    response: { kind: 'quantity', quantity: clinicalQuantity(94, 'percent') },
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'body-weight-example',
    label: 'Body weight',
    response: { kind: 'quantity', quantity: clinicalQuantity(168, 'lb') },
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'lower-extremity-edema-example',
    label: 'Lower-extremity edema',
    response: codedResponse('bilateral-one-plus-edema-example', 'Bilateral 1+ ankle edema'),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'cardiopulmonary',
    itemCode: 'heart-rhythm-example',
    label: 'Heart rhythm',
    response: codedResponse('regular-rhythm-example', 'Regular rhythm at assessment'),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cognition',
    itemCode: 'orientation-example',
    label: 'Orientation',
    response: codedResponse(
      'oriented-person-place-time-situation-example',
      'Alert and oriented to person, place, time, and situation',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cognition',
    itemCode: 'decision-making-example',
    label: 'Everyday decision-making',
    response: codedResponse(
      'independent-routine-decisions-example',
      'Independent for routine decisions',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'cognition',
    itemCode: 'short-term-memory-example',
    label: 'Short-term memory',
    response: codedResponse(
      'mild-cueing-needed-example',
      'Occasional cueing needed for new instructions',
    ),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'functional-status',
    itemCode: 'ambulation-assistance-example',
    label: 'Ambulation assistance',
    response: codedResponse(
      'contact-guard-rolling-walker-example',
      'Contact guard assistance with rolling walker',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'functional-status',
    itemCode: 'transfer-assistance-example',
    label: 'Transfer assistance',
    response: codedResponse('minimum-assistance-example', 'Minimum assistance for chair transfers'),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'functional-status',
    itemCode: 'bathing-assistance-example',
    label: 'Bathing assistance',
    response: codedResponse('moderate-assistance-example', 'Moderate assistance for bathing'),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'functional-status',
    itemCode: 'activity-endurance-example',
    label: 'Activity endurance',
    response: codedResponse(
      'thirty-feet-with-rest-example',
      'Approximately 30 feet before seated rest is required',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'pain',
    itemCode: 'pain-intensity-example',
    label: 'Pain intensity',
    response: { kind: 'quantity', quantity: clinicalQuantity(2, 'score') },
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'pain',
    itemCode: 'pain-pattern-example',
    label: 'Pain pattern',
    response: codedResponse(
      'intermittent-knee-ache-example',
      'Intermittent bilateral knee ache with activity',
    ),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'integumentary',
    itemCode: 'skin-integrity-example',
    label: 'Skin integrity',
    response: codedResponse('intact-skin-example', 'Skin intact without open area'),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'integumentary',
    itemCode: 'pressure-injury-risk-example',
    label: 'Controlled pressure-injury risk score',
    response: { kind: 'quantity', quantity: clinicalQuantity(16, 'score') },
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'nutrition-hydration',
    itemCode: 'appetite-example',
    label: 'Appetite',
    response: codedResponse(
      'fair-appetite-example',
      'Fair appetite; completes about half to three quarters of meals',
    ),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'nutrition-hydration',
    itemCode: 'diet-adherence-example',
    label: 'Low-sodium diet adherence',
    response: codedResponse(
      'reinforcement-needed-example',
      'Needs reinforcement to identify high-sodium foods',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'elimination',
    itemCode: 'bowel-status-example',
    label: 'Bowel status',
    response: codedResponse('continent-regular-example', 'Continent with regular pattern'),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'elimination',
    itemCode: 'urinary-status-example',
    label: 'Urinary status',
    response: codedResponse(
      'urgency-occasional-leakage-example',
      'Urgency with occasional leakage',
    ),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'medication-management',
    itemCode: 'medication-setup-example',
    label: 'Medication setup',
    response: codedResponse(
      'caregiver-weekly-pillbox-example',
      'Daughter fills weekly pill organizer',
    ),
    clinicalSignificance: 'needs-monitoring',
  },
  {
    domain: 'medication-management',
    itemCode: 'medication-teachback-example',
    label: 'Medication teach-back',
    response: codedResponse(
      'partial-teachback-example',
      'Explains routine schedule but needs reinforcement for PRN parameters',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'safety',
    itemCode: 'fall-risk-score-example',
    label: 'Controlled fall-risk score',
    response: { kind: 'quantity', quantity: clinicalQuantity(8, 'score') },
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'safety',
    itemCode: 'home-hazards-example',
    label: 'Observed home hazards',
    response: codedResponse(
      'loose-rug-and-narrow-path-example',
      'Loose hallway rug and narrow walker path',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'safety',
    itemCode: 'emergency-plan-example',
    label: 'Emergency plan',
    response: codedResponse(
      'teachback-complete-example',
      'Patient and caregiver completed emergency-plan teach-back',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'psychosocial',
    itemCode: 'observed-mood-example',
    label: 'Observed mood',
    response: codedResponse('calm-cooperative-example', 'Calm, cooperative, and engaged'),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'caregiver-support',
    itemCode: 'primary-caregiver-availability-example',
    label: 'Primary caregiver availability',
    response: codedResponse(
      'daughter-daily-evening-example',
      'Daughter visits daily and is available by phone',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'caregiver-support',
    itemCode: 'backup-support-example',
    label: 'Backup support',
    response: codedResponse(
      'neighbor-backup-example',
      'Neighbor available for urgent nonclinical assistance',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'sensory',
    itemCode: 'hearing-status-example',
    label: 'Hearing status',
    response: codedResponse(
      'functional-conversation-example',
      'Functional for normal conversation',
    ),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'sensory',
    itemCode: 'vision-status-example',
    label: 'Vision status',
    response: codedResponse('corrected-with-glasses-example', 'Corrected with glasses'),
    clinicalSignificance: 'baseline',
  },
  {
    domain: 'homebound-status',
    itemCode: 'assistive-device-to-leave-home-example',
    label: 'Assistance needed to leave home',
    response: codedResponse(
      'walker-and-person-assistance-example',
      'Requires walker and assistance of another person',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'homebound-status',
    itemCode: 'leaving-home-effort-example',
    label: 'Effort required to leave home',
    response: codedResponse(
      'considerable-taxing-effort-example',
      'Leaving home requires considerable and taxing effort',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'service-needs',
    itemCode: 'skilled-nursing-need-example',
    label: 'Skilled nursing need',
    response: codedResponse(
      'cardiopulmonary-medication-teaching-example',
      'Cardiopulmonary assessment and medication teaching',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'service-needs',
    itemCode: 'physical-therapy-need-example',
    label: 'Physical therapy need',
    response: codedResponse(
      'gait-transfer-endurance-example',
      'Gait, transfer, and endurance training',
    ),
    clinicalSignificance: 'needs-intervention',
  },
  {
    domain: 'service-needs',
    itemCode: 'home-health-aide-need-example',
    label: 'Home health aide need',
    response: codedResponse(
      'bathing-personal-care-example',
      'Bathing and personal-care assistance',
    ),
    clinicalSignificance: 'needs-intervention',
  },
];

function profileFinding(
  domain: AssessmentDomain,
  itemCode: string,
  label: string,
  display: string,
  clinicalSignificance: AssessmentSpec['clinicalSignificance'] = 'baseline',
): AssessmentSpec {
  return {
    domain,
    itemCode: `${itemCode}-example`,
    label,
    response: codedResponse(`${itemCode}-example`, display),
    clinicalSignificance,
  };
}

const postStrokeAssessmentSpecs: readonly AssessmentSpec[] = [
  profileFinding(
    'cardiopulmonary',
    'post-stroke-blood-pressure',
    'Blood pressure',
    'Within the controlled seated target range',
    'needs-monitoring',
  ),
  profileFinding(
    'cardiopulmonary',
    'post-stroke-pulse',
    'Pulse',
    'Regular pulse within the expected resting range',
  ),
  profileFinding(
    'cardiopulmonary',
    'post-stroke-respiratory-status',
    'Respiratory status',
    'Unlabored at rest with clear breath sounds',
  ),
  profileFinding(
    'cardiopulmonary',
    'post-stroke-oxygen-saturation',
    'Oxygen saturation',
    'Within the controlled room-air target range',
  ),
  profileFinding(
    'cognition',
    'post-stroke-orientation',
    'Orientation',
    'Alert and oriented to person, place, and situation',
    'needs-monitoring',
  ),
  profileFinding(
    'cognition',
    'post-stroke-communication',
    'Communication',
    'Mild expressive aphasia; follows one-step directions with added response time',
    'needs-intervention',
  ),
  profileFinding(
    'cognition',
    'post-stroke-decision-making',
    'Everyday decision-making',
    'Needs supervision for new or complex tasks',
    'needs-monitoring',
  ),
  profileFinding(
    'functional-status',
    'post-stroke-ambulation',
    'Ambulation assistance',
    'Moderate assistance for 25 feet using a hemi-walker',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'post-stroke-transfer',
    'Transfer assistance',
    'Moderate assistance for bed-to-chair transfer',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'post-stroke-bathing',
    'Bathing assistance',
    'Maximum assistance for bathing and lower-body dressing',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'post-stroke-motor-deficit',
    'Motor deficit',
    'Left arm weakness and left leg weakness following stroke',
    'needs-intervention',
  ),
  profileFinding(
    'pain',
    'post-stroke-pain-intensity',
    'Pain intensity',
    'Mild left shoulder discomfort with assisted movement',
    'needs-monitoring',
  ),
  profileFinding(
    'pain',
    'post-stroke-pain-pattern',
    'Pain pattern',
    'Intermittent positional shoulder discomfort without pain at rest',
    'needs-monitoring',
  ),
  profileFinding(
    'integumentary',
    'post-stroke-skin-integrity',
    'Skin integrity',
    'Skin intact without open area',
  ),
  profileFinding(
    'integumentary',
    'post-stroke-pressure-risk',
    'Pressure-injury risk',
    'Elevated risk related to reduced mobility and need for repositioning',
    'needs-intervention',
  ),
  profileFinding(
    'nutrition-hydration',
    'post-stroke-swallowing',
    'Swallowing precautions',
    'Supervision, upright positioning, and slow small bites are required',
    'needs-intervention',
  ),
  profileFinding(
    'nutrition-hydration',
    'post-stroke-intake',
    'Nutrition and hydration intake',
    'Completes about three quarters of meals with setup assistance',
    'needs-monitoring',
  ),
  profileFinding(
    'elimination',
    'post-stroke-bowel',
    'Bowel status',
    'Continent with bowel routine and caregiver cueing',
  ),
  profileFinding(
    'elimination',
    'post-stroke-urinary',
    'Urinary status',
    'Urgency; requires assistance to reach the toilet safely',
    'needs-monitoring',
  ),
  profileFinding(
    'medication-management',
    'post-stroke-medication-setup',
    'Medication setup',
    'Spouse fills and administers the weekly medication organizer',
    'needs-monitoring',
  ),
  profileFinding(
    'medication-management',
    'post-stroke-medication-teachback',
    'Medication teach-back',
    'Patient identifies purpose of routine medications with caregiver prompts',
    'needs-intervention',
  ),
  profileFinding(
    'safety',
    'post-stroke-fall-risk',
    'Fall risk',
    'High risk related to hemiparesis, impaired balance, and transfer assistance',
    'needs-intervention',
  ),
  profileFinding(
    'safety',
    'post-stroke-home-hazards',
    'Observed home hazards',
    'Bathroom lacks a grab bar and walker path needs widening',
    'needs-intervention',
  ),
  profileFinding(
    'safety',
    'post-stroke-emergency-plan',
    'Emergency plan',
    'Patient and spouse completed stroke-warning-sign and emergency-call teach-back',
  ),
  profileFinding(
    'psychosocial',
    'post-stroke-mood',
    'Observed mood',
    'Frustrated by loss of independence but engaged in rehabilitation',
    'needs-monitoring',
  ),
  profileFinding(
    'caregiver-support',
    'post-stroke-primary-caregiver',
    'Primary caregiver availability',
    'Spouse is present daily and participates in transfer training',
  ),
  profileFinding(
    'caregiver-support',
    'post-stroke-backup-support',
    'Backup support',
    'Adult child is available for transportation and respite twice weekly',
  ),
  profileFinding(
    'sensory',
    'post-stroke-vision',
    'Vision and visual attention',
    'Reduced attention to the left visual field; scanning cues are effective',
    'needs-intervention',
  ),
  profileFinding('sensory', 'post-stroke-hearing', 'Hearing status', 'Functional for conversation'),
  profileFinding(
    'homebound-status',
    'post-stroke-leaving-home',
    'Assistance needed to leave home',
    'Requires a hemi-walker, wheelchair for distance, and another person',
    'needs-intervention',
  ),
  profileFinding(
    'homebound-status',
    'post-stroke-taxing-effort',
    'Effort required to leave home',
    'Leaving home requires considerable and taxing effort',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'post-stroke-skilled-nursing',
    'Skilled nursing need',
    'Neurologic assessment, medication teaching, and secondary-risk monitoring',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'post-stroke-physical-therapy',
    'Physical therapy need',
    'Gait, balance, transfer, and caregiver training',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'post-stroke-aide',
    'Home health aide need',
    'Bathing and personal-care assistance',
    'needs-intervention',
  ),
];

const hospiceLungCancerAssessmentSpecs: readonly AssessmentSpec[] = [
  profileFinding(
    'cardiopulmonary',
    'lung-cancer-respiratory-rate',
    'Respiratory rate',
    'Elevated at rest',
    'needs-monitoring',
  ),
  profileFinding(
    'cardiopulmonary',
    'lung-cancer-oxygen-saturation',
    'Oxygen saturation',
    'Below the controlled room-air target range',
    'needs-intervention',
  ),
  profileFinding(
    'cardiopulmonary',
    'lung-cancer-dyspnea',
    'Dyspnea pattern',
    'Short of breath with conversation and minimal activity',
    'needs-intervention',
  ),
  profileFinding(
    'cardiopulmonary',
    'lung-cancer-breath-sounds',
    'Breath sounds',
    'Diminished at the right base without acute wheeze',
    'needs-monitoring',
  ),
  profileFinding(
    'cardiopulmonary',
    'lung-cancer-pulse',
    'Pulse',
    'Regular and mildly elevated at rest',
    'needs-monitoring',
  ),
  profileFinding(
    'cognition',
    'lung-cancer-orientation',
    'Orientation',
    'Alert and oriented to person, place, time, and situation',
  ),
  profileFinding(
    'cognition',
    'lung-cancer-decision-making',
    'Everyday decision-making',
    'Independently communicates care preferences',
  ),
  profileFinding(
    'functional-status',
    'lung-cancer-ambulation',
    'Ambulation assistance',
    'Contact guard for approximately 20 feet with a rolling walker',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'lung-cancer-transfer',
    'Transfer assistance',
    'Minimum assistance for bed-to-chair transfer',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'lung-cancer-personal-care',
    'Personal-care assistance',
    'Maximum assistance for bathing and dressing',
    'needs-intervention',
  ),
  profileFinding(
    'pain',
    'lung-cancer-pain-intensity',
    'Pain intensity',
    'Moderate right chest and upper-back pain before scheduled medication',
    'needs-intervention',
  ),
  profileFinding(
    'pain',
    'lung-cancer-pain-response',
    'Pain response',
    'Improves to mild intensity after scheduled medication and repositioning',
    'needs-monitoring',
  ),
  profileFinding(
    'integumentary',
    'lung-cancer-skin-integrity',
    'Skin integrity',
    'Nonblanchable sacral redness without open skin',
    'needs-intervention',
  ),
  profileFinding(
    'integumentary',
    'lung-cancer-pressure-prevention',
    'Pressure-injury prevention',
    'Repositioning schedule and pressure-relieving surface are in use',
    'needs-monitoring',
  ),
  profileFinding(
    'nutrition-hydration',
    'lung-cancer-appetite',
    'Appetite',
    'Poor appetite; takes small portions several times daily',
    'needs-intervention',
  ),
  profileFinding(
    'nutrition-hydration',
    'lung-cancer-hydration',
    'Hydration',
    'Takes frequent sips with caregiver prompting; dry mouth is present',
    'needs-monitoring',
  ),
  profileFinding(
    'elimination',
    'lung-cancer-bowel',
    'Bowel status',
    'Constipation risk with no bowel movement for two days',
    'needs-intervention',
  ),
  profileFinding(
    'elimination',
    'lung-cancer-urinary',
    'Urinary status',
    'Continent with bedside commode assistance',
  ),
  profileFinding(
    'medication-management',
    'lung-cancer-medication-administration',
    'Medication administration',
    'Daughter administers scheduled and as-needed medications from the written plan',
  ),
  profileFinding(
    'medication-management',
    'lung-cancer-comfort-teachback',
    'Comfort-medication teach-back',
    'Caregiver explains indication, dose timing, and hospice call parameters',
    'needs-monitoring',
  ),
  profileFinding(
    'safety',
    'lung-cancer-fall-risk',
    'Fall risk',
    'High risk related to weakness, dyspnea, and opioid therapy',
    'needs-intervention',
  ),
  profileFinding(
    'safety',
    'lung-cancer-emergency-plan',
    'Hospice call plan',
    'Patient and caregiver will call hospice before emergency services unless immediate danger exists',
  ),
  profileFinding(
    'psychosocial',
    'lung-cancer-mood',
    'Observed mood',
    'Intermittently anxious about breathlessness and receptive to reassurance',
    'needs-monitoring',
  ),
  profileFinding(
    'psychosocial',
    'lung-cancer-care-preferences',
    'Care preferences',
    'Prioritizes comfort at home and time with family',
  ),
  profileFinding(
    'caregiver-support',
    'lung-cancer-primary-caregiver',
    'Primary caregiver availability',
    'Daughter provides continuous supervision and medication support',
  ),
  profileFinding(
    'caregiver-support',
    'lung-cancer-caregiver-strain',
    'Caregiver strain',
    'Reports interrupted sleep and accepts respite-planning support',
    'needs-intervention',
  ),
  profileFinding(
    'sensory',
    'lung-cancer-hearing',
    'Hearing status',
    'Functional for normal conversation',
  ),
  profileFinding('sensory', 'lung-cancer-vision', 'Vision status', 'Corrected with glasses'),
  profileFinding(
    'homebound-status',
    'lung-cancer-leaving-home',
    'Ability to leave home',
    'Requires walker, portable symptom supplies, and another person',
    'needs-intervention',
  ),
  profileFinding(
    'homebound-status',
    'lung-cancer-taxing-effort',
    'Effort required to leave home',
    'Breathlessness and fatigue make leaving home a considerable effort',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'lung-cancer-skilled-nursing',
    'Skilled nursing need',
    'Pain, dyspnea, bowel-regimen, skin, and medication management',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'lung-cancer-aide',
    'Hospice aide need',
    'Bathing, grooming, and linen-change assistance',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'lung-cancer-psychosocial',
    'Psychosocial and spiritual support need',
    'Social-work support accepted; chaplain visit requested',
    'needs-intervention',
  ),
];

const hospiceDementiaAssessmentSpecs: readonly AssessmentSpec[] = [
  profileFinding(
    'cardiopulmonary',
    'dementia-respiratory-rate',
    'Respiratory rate',
    'Unlabored without visible distress',
  ),
  profileFinding(
    'cardiopulmonary',
    'dementia-oxygen-saturation',
    'Oxygen saturation',
    'Within the controlled room-air comfort range',
    'needs-monitoring',
  ),
  profileFinding(
    'cardiopulmonary',
    'dementia-pulse',
    'Pulse',
    'Regular and within the expected resting range',
  ),
  profileFinding(
    'cardiopulmonary',
    'dementia-edema',
    'Peripheral edema',
    'Trace bilateral ankle edema',
    'needs-monitoring',
  ),
  profileFinding(
    'cognition',
    'dementia-orientation',
    'Orientation',
    'Recognizes own name; not oriented to place or time',
    'needs-intervention',
  ),
  profileFinding(
    'cognition',
    'dementia-communication',
    'Communication',
    'Uses occasional one-word responses and nonverbal cues',
    'needs-intervention',
  ),
  profileFinding(
    'cognition',
    'dementia-decision-making',
    'Everyday decision-making',
    'Dependent on surrogate decision-maker for all complex decisions',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'dementia-ambulation',
    'Mobility',
    'Nonambulatory; transported by wheelchair with full assistance',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'dementia-transfer',
    'Transfer assistance',
    'Two-person assistance for bed-to-chair transfer',
    'needs-intervention',
  ),
  profileFinding(
    'functional-status',
    'dementia-personal-care',
    'Personal-care assistance',
    'Total assistance for bathing, dressing, toileting, and grooming',
    'needs-intervention',
  ),
  profileFinding(
    'pain',
    'dementia-observational-pain',
    'Controlled observational pain finding',
    'Mild grimacing during repositioning',
    'needs-monitoring',
  ),
  profileFinding(
    'pain',
    'dementia-comfort-response',
    'Comfort response',
    'Relaxes after slow repositioning, support pillows, and quiet reassurance',
  ),
  profileFinding(
    'integumentary',
    'dementia-skin-integrity',
    'Skin integrity',
    'Skin intact with fragile sacral and heel areas',
    'needs-monitoring',
  ),
  profileFinding(
    'integumentary',
    'dementia-pressure-prevention',
    'Pressure-injury prevention',
    'Two-hour repositioning and heel offloading require caregiver assistance',
    'needs-intervention',
  ),
  profileFinding(
    'nutrition-hydration',
    'dementia-swallowing',
    'Swallowing status',
    'Dysphagia requires texture-modified food, upright positioning, and slow hand feeding',
    'needs-intervention',
  ),
  profileFinding(
    'nutrition-hydration',
    'dementia-intake',
    'Nutrition and hydration intake',
    'Completes about half of offered meals and accepts frequent small sips',
    'needs-monitoring',
  ),
  profileFinding(
    'elimination',
    'dementia-bowel',
    'Bowel status',
    'Incontinent with a scheduled bowel regimen',
    'needs-monitoring',
  ),
  profileFinding(
    'elimination',
    'dementia-urinary',
    'Urinary status',
    'Incontinent; caregiver provides prompt skin care',
    'needs-monitoring',
  ),
  profileFinding(
    'medication-management',
    'dementia-medication-administration',
    'Medication administration',
    'Daughter administers all medications and maintains the written log',
  ),
  profileFinding(
    'medication-management',
    'dementia-comfort-teachback',
    'Comfort-medication teach-back',
    'Caregiver identifies nonverbal symptom cues and hospice call parameters',
    'needs-monitoring',
  ),
  profileFinding(
    'safety',
    'dementia-fall-risk',
    'Fall and transfer risk',
    'High risk during transfers because of poor trunk control and inability to follow safety directions',
    'needs-intervention',
  ),
  profileFinding(
    'safety',
    'dementia-aspiration-plan',
    'Aspiration precautions',
    'Caregiver demonstrates upright feeding, slow pacing, and stopping for cough or fatigue',
    'needs-intervention',
  ),
  profileFinding(
    'psychosocial',
    'dementia-behavior',
    'Observed behavior',
    'Calm with familiar caregiver; becomes restless during unfamiliar handling',
    'needs-monitoring',
  ),
  profileFinding(
    'psychosocial',
    'dementia-soothing-approach',
    'Effective calming approach',
    'Quiet voice, familiar music, and one caregiver at a time reduce restlessness',
  ),
  profileFinding(
    'caregiver-support',
    'dementia-primary-caregiver',
    'Primary caregiver availability',
    'Daughter provides continuous care in the home',
  ),
  profileFinding(
    'caregiver-support',
    'dementia-caregiver-strain',
    'Caregiver strain',
    'Reports fatigue and accepts scheduled respite and aide support',
    'needs-intervention',
  ),
  profileFinding(
    'sensory',
    'dementia-hearing',
    'Hearing response',
    'Responds to familiar voice at conversational volume',
  ),
  profileFinding(
    'sensory',
    'dementia-vision',
    'Vision response',
    'Tracks familiar faces at close range',
  ),
  profileFinding(
    'homebound-status',
    'dementia-leaving-home',
    'Ability to leave home',
    'Requires wheelchair, two-person transfer assistance, and medical transport',
    'needs-intervention',
  ),
  profileFinding(
    'homebound-status',
    'dementia-taxing-effort',
    'Effort required to leave home',
    'Leaving home is medically burdensome and requires extensive assistance',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'dementia-skilled-nursing',
    'Skilled nursing need',
    'Dysphagia, skin-risk, comfort, bowel, and caregiver teaching oversight',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'dementia-aide',
    'Hospice aide need',
    'Bathing, grooming, repositioning, and linen-change assistance',
    'needs-intervention',
  ),
  profileFinding(
    'service-needs',
    'dementia-psychosocial',
    'Psychosocial and spiritual support need',
    'Social-work respite planning accepted; chaplain support remains available',
  ),
];

const assessmentSpecsByArchetype: Readonly<
  Record<CompiledScenarioPlan['scenario']['patient']['archetype'], readonly AssessmentSpec[]>
> = {
  'hospice-end-stage-dementia': hospiceDementiaAssessmentSpecs,
  'hospice-metastatic-lung-cancer': hospiceLungCancerAssessmentSpecs,
  'older-adult-heart-failure-post-hospital': heartFailureAssessmentSpecs,
  'post-stroke-home-health-rehabilitation': postStrokeAssessmentSpecs,
};

function controlledFact(
  factId: string,
  value: FactValue,
  occurrenceAt: string,
  authorityType: RecordFact['authorityType'],
  evidenceReference: string,
): RecordFact {
  return {
    factId,
    value,
    truthStatus: 'true',
    knowledgeStatus: 'known',
    recordStatus: 'documented',
    authorityType,
    confidence: 'deterministic',
    evidenceReferences: [evidenceReference],
    occurrenceAt,
    authoredAt: occurrenceAt,
    effectiveStart: occurrenceAt,
    effectiveEnd: null,
  };
}

function assessmentProfileFacts(
  episodeId: string,
  observedAt: string,
  specs: readonly AssessmentSpec[],
  archetype: CompiledScenarioPlan['scenario']['patient']['archetype'],
): readonly RecordFact[] {
  return specs.map((spec) => {
    const findingId = syntheticId('assessment-finding', {
      episodeId,
      itemCode: spec.itemCode,
    });
    return controlledFact(
      findingId,
      {
        kind: 'assessment-finding',
        findingId,
        domain: spec.domain,
        itemCode: spec.itemCode,
        label: spec.label,
        response: spec.response,
        observedAt,
        clinicalSignificance: spec.clinicalSignificance,
      },
      observedAt,
      'assessment',
      `controlled-${archetype}-comprehensive-assessment-v1`,
    );
  });
}

function richHeartFailureFacts(
  episodeId: string,
  dischargeAt: string,
  socAt: string,
): readonly RecordFact[] {
  const medicationSpecs = [
    [
      'lisinopril',
      'Lisinopril (synthetic example)',
      10,
      'once-daily',
      false,
      'heart-failure-or-hypertension',
    ],
    [
      'metoprolol-succinate',
      'Metoprolol succinate (synthetic example)',
      25,
      'once-daily',
      false,
      'heart-rate-control',
    ],
    ['aspirin', 'Aspirin (synthetic example)', 81, 'once-daily', false, 'vascular-protection'],
    [
      'atorvastatin',
      'Atorvastatin (synthetic example)',
      40,
      'once-daily-evening',
      false,
      'hyperlipidemia',
    ],
  ] as const;
  const medications = medicationSpecs.map(([key, name, dose, frequency, prn, reason]) => {
    const medicationId = syntheticId('medication', { episodeId, name: key });
    return controlledFact(
      medicationId,
      {
        kind: 'medication',
        medicationId,
        name,
        dose: clinicalQuantity(dose, 'mg'),
        route: 'oral',
        frequency,
        prn,
        reason,
      },
      dischargeAt,
      'imported-record',
      'hospital-discharge-medication-list',
    );
  });

  const orderSpecs = [
    ['daily-weight-monitoring', 'fluid-volume-management'],
    ['low-sodium-diet', 'heart-failure-management'],
    ['skilled-nursing-visits', 'heart-failure-management'],
    ['physical-therapy-evaluation', 'home-safety-and-deconditioning'],
  ] as const;
  const orders = orderSpecs.map(([treatment, indication]) => {
    const orderId = syntheticId('order', { episodeId, treatment });
    return controlledFact(
      orderId,
      { kind: 'order', orderId, treatment, flowRate: null, indication, effectiveStart: socAt },
      socAt,
      'order',
      'controlled-start-of-care-orders',
    );
  });

  const carePlanSpecs = [
    [
      'activity-intolerance',
      'tolerates-room-to-room-ambulation-with-rest-break',
      'teach-energy-conservation-and-pacing',
    ],
    ['fall-risk', 'no-falls-through-episode', 'assess-fall-risk-and-reinforce-device-use'],
    [
      'medication-management-complexity',
      'patient-or-caregiver-explains-medication-regimen',
      'reconcile-medications-and-teach-high-risk-precautions',
    ],
  ] as const;
  const carePlans = carePlanSpecs.map(([problem, goal, intervention]) => {
    const problemId = syntheticId('care-plan-problem', { episodeId, problem });
    return controlledFact(
      problemId,
      { kind: 'care-plan-problem', problemId, problem, goal, intervention },
      socAt,
      'profile',
      'controlled-start-of-care-plan',
    );
  });

  return [...medications, ...orders, ...carePlans];
}

export function materializeControlledCase(plan: CompiledScenarioPlan): CaseLedger {
  const { scenario } = plan;
  const visitAt = dateAt(scenario.episode.startDate, 9, '10:00:00');
  const dischargeAt = dateAt(scenario.episode.startDate, -1, '15:00:00');
  const socAt = dateAt(scenario.episode.startDate, 0, '09:00:00');
  const patientId = syntheticId('patient', {
    scenarioId: scenario.scenarioId,
    seed: scenario.seed,
  });
  const episodeId = syntheticId('episode', { patientId, start: scenario.episode.startDate });
  const rnEncounterId = syntheticId('encounter', { episodeId, visitAt });
  const age = Math.floor((scenario.patient.ageRange[0] + scenario.patient.ageRange[1]) / 2);
  const birthYear = Number.parseInt(scenario.episode.startDate.slice(0, 4), 10) - age;

  const patient: SyntheticPatient = {
    patientId,
    synthetic: true,
    displayName: 'Morgan Synthetic Example',
    birthDate: `${birthYear}-01-15`,
    sexAtBirth: scenario.patient.sexAtBirth,
    address: {
      line1: '100 Example Way',
      city: 'Testville',
      state: 'IL',
      postalCode: '00000',
      country: 'US',
    },
    contact: { phone: '+1-312-555-0142', email: 'morgan.patient@synthetic.example' },
  };

  const episode: CareEpisode = {
    episodeId,
    program: scenario.episode.program,
    careSetting: 'home',
    startAt: socAt,
    endAt: dateAt(scenario.episode.startDate, scenario.episode.durationDays, '17:00:00'),
    primaryCondition: conditionByArchetype[scenario.patient.archetype],
  };

  const encounters: Encounter[] = [
    {
      encounterId: syntheticId('encounter', { episodeId, type: 'hospital-discharge' }),
      episodeId,
      type: scenario.episode.program === 'hospice' ? 'program-transition' : 'hospital-discharge',
      occurredAt: dischargeAt,
      authoredAt: dischargeAt,
    },
    {
      encounterId: syntheticId('encounter', { episodeId, type: 'start-of-care' }),
      episodeId,
      type: 'start-of-care',
      occurredAt: socAt,
      authoredAt: socAt,
    },
    {
      encounterId: rnEncounterId,
      episodeId,
      type: 'rn-home-visit',
      occurredAt: visitAt,
      authoredAt: dateAt(scenario.episode.startDate, 9, '10:45:00'),
    },
    ...plan.documentObligations.map((obligation) => ({
      encounterId: syntheticId('encounter', {
        episodeId,
        documentType: obligation.documentType,
        dueAt: obligation.dueAt,
      }),
      episodeId,
      type: 'documentation-event' as const,
      occurredAt: obligation.dueAt,
      authoredAt: obligation.dueAt,
    })),
  ];

  const rnInput = scenario.staff.find((actor) => actor.role === 'registered-nurse');
  const physicianInput = scenario.staff.find((actor) => actor.role === 'physician');
  if (!rnInput || !physicianInput) throw new Error('Controlled case requires an RN and physician.');

  const staff: StaffActor[] = scenario.staff.map((input) => ({
    actorId: syntheticId('actor', { scenarioId: scenario.scenarioId, actor: input.actorId }),
    displayName: displayNameByRole[input.role],
    role: input.role,
    synthetic: true,
    documentationStyle: input.documentationStyle,
    workload: input.workload ?? 'normal',
    correctionBehavior: input.correctionBehavior ?? 'routine',
    accessibleSurfaces: [
      'active-orders',
      'allergy-profile',
      'care-plan',
      'comprehensive-assessment',
      'discharge-summary',
      'idt-care-plan',
      'medication-profile',
      'narrative-note',
      'recertification',
      'visit-signature-log',
    ],
  }));
  const rnId = staff.find((actor) => actor.role === 'registered-nurse')?.actorId;
  if (!rnId) throw new Error('Controlled RN actor is missing.');

  const medicationId = syntheticId('medication', { episodeId, name: 'furosemide-prn' });
  const orderId = syntheticId('order', { episodeId, treatment: 'oxygen' });
  const symptomId = syntheticId('symptom', { encounterId: rnEncounterId, symptom: 'dyspnea' });
  const carePlanProblemId = syntheticId('care-plan-problem', { episodeId, symptomId });
  const interventionId = syntheticId('intervention', {
    encounterId: rnEncounterId,
    treatment: 'oxygen',
  });

  const facts: RecordFact[] = [
    {
      factId: medicationId,
      value: {
        kind: 'medication',
        medicationId,
        name: 'Furosemide (synthetic example)',
        dose: clinicalQuantity(20, 'mg'),
        route: 'oral',
        frequency: 'once-daily-as-needed',
        prn: true,
        reason: 'edema-or-dyspnea',
      },
      truthStatus: 'true',
      knowledgeStatus: 'communicated',
      recordStatus: 'documented',
      authorityType: 'imported-record',
      confidence: 'deterministic',
      evidenceReferences: ['hospital-discharge-medication-list'],
      occurrenceAt: dischargeAt,
      authoredAt: dischargeAt,
      effectiveStart: dischargeAt,
      effectiveEnd: null,
    },
    {
      factId: orderId,
      value: {
        kind: 'order',
        orderId,
        treatment: 'oxygen-via-nasal-cannula',
        flowRate: clinicalQuantity(2, 'L/min'),
        indication: 'worsening-dyspnea',
        effectiveStart: visitAt,
      },
      truthStatus: 'true',
      knowledgeStatus: 'known',
      recordStatus: 'documented',
      authorityType: 'order',
      confidence: 'deterministic',
      evidenceReferences: ['ordering-provider-verbal-order'],
      occurrenceAt: visitAt,
      authoredAt: visitAt,
      effectiveStart: visitAt,
      effectiveEnd: null,
    },
    {
      factId: symptomId,
      value: {
        kind: 'symptom',
        symptomId,
        name: 'dyspnea',
        severity: 'worsening',
        observedAt: visitAt,
      },
      truthStatus: 'true',
      knowledgeStatus: 'known',
      recordStatus: 'documented',
      authorityType: 'assessment',
      confidence: 'deterministic',
      evidenceReferences: ['rn-visit-assessment'],
      occurrenceAt: visitAt,
      authoredAt: visitAt,
      effectiveStart: visitAt,
      effectiveEnd: null,
    },
    {
      factId: carePlanProblemId,
      value: {
        kind: 'care-plan-problem',
        problemId: carePlanProblemId,
        problem: 'worsening-dyspnea',
        goal: 'patient-reports-improved-breathing',
        intervention: 'assess-respiratory-status-and-escalate',
      },
      truthStatus: 'true',
      knowledgeStatus: 'known',
      recordStatus: 'documented',
      authorityType: 'profile',
      confidence: 'deterministic',
      evidenceReferences: ['care-plan-update-obligation'],
      occurrenceAt: visitAt,
      authoredAt: visitAt,
      effectiveStart: visitAt,
      effectiveEnd: null,
    },
    {
      factId: interventionId,
      value: {
        kind: 'intervention',
        interventionId,
        treatment: 'oxygen-via-nasal-cannula',
        flowRate: clinicalQuantity(2, 'L/min'),
        performedAt: visitAt,
        response: 'dyspnea-improved',
      },
      truthStatus: 'true',
      knowledgeStatus: 'known',
      recordStatus: 'documented',
      authorityType: 'narrative',
      confidence: 'deterministic',
      evidenceReferences: ['rn-visit-intervention'],
      occurrenceAt: visitAt,
      authoredAt: visitAt,
      effectiveStart: visitAt,
      effectiveEnd: null,
    },
  ];

  facts.push(
    ...assessmentProfileFacts(
      episodeId,
      socAt,
      assessmentSpecsByArchetype[scenario.patient.archetype],
      scenario.patient.archetype,
    ),
  );

  if (
    scenario.episode.program === 'home-health' &&
    scenario.patient.archetype === 'older-adult-heart-failure-post-hospital'
  ) {
    facts.push(...richHeartFailureFacts(episodeId, dischargeAt, socAt));
  }

  for (const input of scenario.mistakes) {
    if (!['ALL-001', 'DIS-001', 'IDT-001', 'SIG-001', 'TMP-001'].includes(input.targetRule)) {
      continue;
    }
    const ruleId = input.targetRule as Exclude<TargetRuleId, 'MED-001' | 'ORD-001' | 'POC-001'>;
    const obligation = qualityObligations[ruleId];
    const triggerDocumentByRule = {
      'ALL-001': 'rn-visit-note',
      'DIS-001': 'plan-of-care',
      'IDT-001': 'medical-social-work-note',
      'SIG-001': 'rn-visit-note',
      'TMP-001': 'start-of-care-assessment',
    } as const;
    const triggerAt =
      plan.documentObligations.find(
        (documentObligation) => documentObligation.documentType === triggerDocumentByRule[ruleId],
      )?.dueAt ?? visitAt;
    const factId = syntheticId('quality-obligation', { episodeId, ruleId });
    facts.push({
      factId,
      value: {
        kind: 'quality-obligation',
        obligationId: factId,
        ruleId,
        category: obligation.category,
        triggerStatement: obligation.triggerStatement,
        expectedRecordStatement: obligation.expectedRecordStatement,
      },
      truthStatus: 'true',
      knowledgeStatus: ruleId === 'IDT-001' ? 'communicated' : 'known',
      recordStatus: 'documented',
      authorityType: ruleId === 'IDT-001' ? 'caregiver-report' : 'profile',
      confidence: 'deterministic',
      evidenceReferences: [`controlled-${ruleId.toLowerCase()}-obligation`],
      occurrenceAt: triggerAt,
      authoredAt: triggerAt,
      effectiveStart: triggerAt,
      effectiveEnd: null,
    });
  }

  const actorKnowledge: ActorKnowledgeSnapshot[] = staff.map((actor) => {
    const knownFactIds = facts
      .filter(
        (fact) =>
          actor.role === 'registered-nurse' ||
          (actor.role === 'medical-social-worker' &&
            (fact.value.kind === 'symptom' ||
              (fact.value.kind === 'quality-obligation' && fact.value.ruleId === 'IDT-001'))) ||
          (actor.role === 'physician' &&
            (['medication', 'order'].includes(fact.value.kind) ||
              (fact.value.kind === 'quality-obligation' && fact.value.ruleId === 'TMP-001'))),
      )
      .map((fact) => fact.factId);
    return {
      snapshotId: syntheticId('knowledge', { actorId: actor.actorId, visitAt }),
      actorId: actor.actorId,
      effectiveAt: visitAt,
      knownFactIds,
      unreadFactIds: facts
        .map((fact) => fact.factId)
        .filter((factId) => !knownFactIds.includes(factId)),
      inaccessibleFactIds: [],
    };
  });

  return {
    ledgerId: syntheticId('ledger', { scenarioId: scenario.scenarioId, seed: scenario.seed }),
    scenarioId: scenario.scenarioId,
    seed: scenario.seed,
    synthetic: true,
    patient,
    episode,
    encounters,
    staff,
    actorKnowledge,
    clinicalReality: facts,
    expectedRecordState: recordState(
      syntheticId('record-state', { scenarioId: scenario.scenarioId, kind: 'expected' }),
      scenario.mistakes
        .map((mistake) => mistake.introducedAt)
        .sort()
        .at(-1) ?? visitAt,
      facts,
    ),
  };
}
