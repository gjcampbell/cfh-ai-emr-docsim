import type {
  AssessmentDomain,
  AssessmentResponse,
  ActorKnowledgeSnapshot,
  CareEpisode,
  CaseLedger,
  ClinicalArchetypeDefinition,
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

import { controlledAssessmentProfileFacts } from './controlled-assessment-profiles.js';
import { controlledPolytraumaDocumentFacts } from './controlled-polytrauma-documents.js';

type QualityRuleId = Exclude<TargetRuleId, 'MED-001' | 'ORD-001' | 'POC-001'>;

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
    'clinical-document': ['clinical-document-section'],
    'comprehensive-assessment': ['assessment-finding'],
    'medication-profile': ['medication'],
    'narrative-note': ['assessment-finding', 'intervention', 'medication', 'symptom'],
  };
  const qualitySurfaceByRule: Readonly<Record<QualityRuleId, RecordSurface>> = {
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

const conditionByArchetype: Readonly<Record<string, CareEpisode['primaryCondition']>> = {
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
  'working-age-mvc-polytrauma-recovery': {
    conceptId: 'T07.XXXA-example',
    display: 'Multisystem motor-vehicle trauma recovery, synthetic example',
  },
};

function factKey(value: string): string {
  const normalized = value
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 72)
    .replace(/^-|-$/g, '');
  return normalized || 'clinical-item';
}

function generatedDefinitionFacts(
  definition: ClinicalArchetypeDefinition,
  episodeId: string,
  dischargeAt: string,
  socAt: string,
): readonly RecordFact[] {
  const medications = definition.medications.map((medication) => {
    const medicationId = syntheticId('medication', {
      episodeId,
      name: medication.name.toLocaleLowerCase(),
    });
    return controlledFact(
      medicationId,
      {
        kind: 'medication',
        medicationId,
        name: `${medication.name} (synthetic example)`,
        dose: clinicalQuantity(medication.dose.value, medication.dose.unit),
        route: medication.route,
        frequency: medication.frequency,
        prn: medication.prn,
        reason: medication.indication,
      },
      dischargeAt,
      'imported-record',
      'codex-authored-synthetic-medication-profile',
    );
  });
  const orders = definition.orders.map((order) => {
    const treatment = factKey(order.name);
    const orderId = syntheticId('order', { episodeId, treatment });
    return controlledFact(
      orderId,
      {
        kind: 'order',
        orderId,
        treatment,
        display: order.name,
        instructions: order.instructions,
        flowRate: null,
        indication: order.indication,
        effectiveStart: socAt,
      },
      socAt,
      'order',
      'codex-authored-synthetic-start-of-care-orders',
    );
  });
  const carePlans = definition.carePlanProblems.map((carePlan) => {
    const problem = factKey(carePlan.problem);
    const problemId = syntheticId('care-plan-problem', { episodeId, problem });
    return controlledFact(
      problemId,
      {
        kind: 'care-plan-problem',
        problemId,
        problem,
        problemDisplay: carePlan.problem,
        goal: factKey(carePlan.goal),
        goalDisplay: carePlan.goal,
        intervention: factKey(carePlan.intervention),
        interventionDisplay: carePlan.intervention,
      },
      socAt,
      'profile',
      'codex-authored-synthetic-care-plan',
    );
  });
  const assessments = definition.assessmentFindings.map((finding) => {
    const findingId = syntheticId('assessment-finding', { episodeId, key: finding.key });
    const response: AssessmentResponse =
      finding.response.kind === 'coded'
        ? codedResponse(`${finding.key}-response-example`, finding.response.display)
        : {
            kind: 'quantity',
            quantity: clinicalQuantity(finding.response.value, finding.response.unit),
          };
    return controlledFact(
      findingId,
      {
        kind: 'assessment-finding',
        findingId,
        domain: finding.domain,
        itemCode: `${finding.key}-example`,
        label: finding.label,
        response,
        observedAt: socAt,
        clinicalSignificance: finding.clinicalSignificance,
      },
      socAt,
      'assessment',
      'codex-authored-synthetic-comprehensive-assessment',
    );
  });
  return [...medications, ...orders, ...carePlans, ...assessments];
}

const qualityObligations: Readonly<
  Record<
    QualityRuleId,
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
    triggerStatement: 'An unresolved care-plan goal remained active at transition.',
    expectedRecordStatement: 'The discharge summary carries the unresolved care-plan goal forward.',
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

const qualityRuleDocuments: Readonly<
  Record<
    QualityRuleId,
    {
      readonly comparisonDocumentType:
        | 'allergy-profile'
        | 'discharge-summary'
        | 'idt-care-plan'
        | 'recertification'
        | 'visit-signature-log';
      readonly triggerDocumentType:
        'medical-social-work-note' | 'plan-of-care' | 'rn-visit-note' | 'start-of-care-assessment';
    }
  >
> = {
  'ALL-001': {
    comparisonDocumentType: 'allergy-profile',
    triggerDocumentType: 'rn-visit-note',
  },
  'DIS-001': {
    comparisonDocumentType: 'discharge-summary',
    triggerDocumentType: 'plan-of-care',
  },
  'IDT-001': {
    comparisonDocumentType: 'idt-care-plan',
    triggerDocumentType: 'medical-social-work-note',
  },
  'SIG-001': {
    comparisonDocumentType: 'visit-signature-log',
    triggerDocumentType: 'rn-visit-note',
  },
  'TMP-001': {
    comparisonDocumentType: 'recertification',
    triggerDocumentType: 'start-of-care-assessment',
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

  const assessments = heartFailureAssessmentSpecs.map((spec) => {
    const findingId = syntheticId('assessment-finding', { episodeId, itemCode: spec.itemCode });
    return controlledFact(
      findingId,
      {
        kind: 'assessment-finding',
        findingId,
        domain: spec.domain,
        itemCode: spec.itemCode,
        label: spec.label,
        response: spec.response,
        observedAt: socAt,
        clinicalSignificance: spec.clinicalSignificance,
      },
      socAt,
      'assessment',
      'controlled-home-health-comprehensive-assessment-v1',
    );
  });

  return [...medications, ...orders, ...carePlans, ...assessments];
}

function richPolytraumaFacts(
  episodeId: string,
  dischargeAt: string,
  socAt: string,
): readonly RecordFact[] {
  const medicationSpecs = [
    [
      'acetaminophen',
      'Acetaminophen (synthetic example)',
      650,
      'every-six-hours-as-needed',
      'multimodal-pain-control',
    ],
    [
      'gabapentin',
      'Gabapentin (synthetic example)',
      300,
      'every-eight-hours',
      'neuropathic-pain-control',
    ],
    [
      'oxycodone',
      'Oxycodone (synthetic example)',
      5,
      'every-six-hours-as-needed',
      'multimodal-pain-control',
    ],
    ['senna', 'Senna (synthetic example)', 8.6, 'twice-daily', 'opioid-bowel-regimen'],
  ] as const;
  const medications = medicationSpecs.map(([key, name, dose, frequency, reason]) => {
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
        prn: frequency.endsWith('as-needed'),
        reason,
      },
      dischargeAt,
      'imported-record',
      'controlled-polytrauma-discharge-medication-list',
    );
  });

  const orderSpecs = [
    ['skilled-nursing-visits', 'polytrauma-recovery'],
    ['physical-therapy-evaluation', 'home-safety-and-deconditioning'],
    ['surgical-wound-care', 'postoperative-wound-management'],
    ['weight-bearing-precautions', 'polytrauma-recovery'],
  ] as const;
  const orders = orderSpecs.map(([treatment, indication]) => {
    const orderId = syntheticId('order', { episodeId, treatment });
    return controlledFact(
      orderId,
      { kind: 'order', orderId, treatment, flowRate: null, indication, effectiveStart: socAt },
      socAt,
      'order',
      'controlled-polytrauma-home-health-orders',
    );
  });

  const carePlanSpecs = [
    [
      'impaired-mobility',
      'safely-transfers-with-caregiver',
      'train-protected-transfers-and-device-use',
    ],
    [
      'postoperative-wounds',
      'surgical-wounds-heal-without-infection',
      'monitor-incisions-and-teach-infection-precautions',
    ],
    [
      'acute-traumatic-pain',
      'pain-remains-controlled-for-therapy',
      'coordinate-analgesia-and-nonpharmacologic-relief',
    ],
  ] as const;
  const carePlans = carePlanSpecs.map(([problem, goal, intervention]) => {
    const problemId = syntheticId('care-plan-problem', { episodeId, problem });
    return controlledFact(
      problemId,
      { kind: 'care-plan-problem', problemId, problem, goal, intervention },
      socAt,
      'profile',
      'controlled-polytrauma-home-health-plan',
    );
  });

  return [...medications, ...orders, ...carePlans];
}

export function materializeControlledCase(plan: CompiledScenarioPlan): CaseLedger {
  const { scenario } = plan;
  const isPolytrauma = scenario.patient.archetype === 'working-age-mvc-polytrauma-recovery';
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
  const profileDisplayName = scenario.sourceProfile
    ? 'name' in scenario.sourceProfile
      ? scenario.sourceProfile.name
      : scenario.sourceProfile.displayName
    : null;

  const patient: SyntheticPatient = {
    patientId,
    synthetic: true,
    displayName: profileDisplayName ?? 'Morgan Synthetic Example',
    birthDate: `${birthYear}-01-15`,
    sexAtBirth: scenario.patient.sexAtBirth,
    address: {
      line1: '100 Example Way',
      city: 'Testville',
      state: 'IL',
      postalCode: '00000',
      country: 'US',
    },
    contact: {
      phone: '+1-312-555-0142',
      email: profileDisplayName
        ? `${patientId}@synthetic.example`
        : 'morgan.patient@synthetic.example',
    },
  };

  const episode: CareEpisode = {
    episodeId,
    program: scenario.episode.program,
    careSetting: 'home',
    startAt: socAt,
    endAt: dateAt(scenario.episode.startDate, scenario.episode.durationDays, '17:00:00'),
    primaryCondition: scenario.patient.clinicalDefinition
      ? {
          conceptId: `${scenario.patient.clinicalDefinition.primaryCondition.icd10Code}-example`,
          display: `${scenario.patient.clinicalDefinition.primaryCondition.display}, synthetic example`,
        }
      : conditionByArchetype[scenario.patient.archetype]!,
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
        ...(obligation.occurrenceId === 'default' ? {} : { occurrenceId: obligation.occurrenceId }),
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

  const medicationId = syntheticId('medication', {
    episodeId,
    name: isPolytrauma ? 'apixaban-vte-prophylaxis' : 'furosemide-prn',
  });
  const orderId = syntheticId('order', { episodeId, treatment: 'oxygen' });
  const symptomId = syntheticId('symptom', { encounterId: rnEncounterId, symptom: 'dyspnea' });
  const carePlanProblemId = syntheticId('care-plan-problem', { episodeId, symptomId });
  const interventionId = syntheticId('intervention', {
    encounterId: rnEncounterId,
    treatment: 'oxygen',
  });

  const facts: RecordFact[] = scenario.patient.clinicalDefinition
    ? [
        ...generatedDefinitionFacts(
          scenario.patient.clinicalDefinition,
          episodeId,
          dischargeAt,
          socAt,
        ),
      ]
    : [
        {
          factId: medicationId,
          value: {
            kind: 'medication',
            medicationId,
            name: isPolytrauma ? 'Apixaban (synthetic example)' : 'Furosemide (synthetic example)',
            dose: clinicalQuantity(isPolytrauma ? 2.5 : 20, 'mg'),
            route: 'oral',
            frequency: isPolytrauma ? 'twice-daily' : 'once-daily-as-needed',
            prn: !isPolytrauma,
            reason: isPolytrauma ? 'venous-thromboembolism-prophylaxis' : 'edema-or-dyspnea',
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

  if (
    scenario.episode.program === 'home-health' &&
    scenario.patient.archetype === 'older-adult-heart-failure-post-hospital'
  ) {
    facts.push(...richHeartFailureFacts(episodeId, dischargeAt, socAt));
  }
  if (isPolytrauma) {
    facts.push(...richPolytraumaFacts(episodeId, dischargeAt, socAt));
    facts.push(...controlledPolytraumaDocumentFacts(episodeId, scenario.episode.startDate));
  }
  if (!scenario.patient.clinicalDefinition) {
    facts.push(...controlledAssessmentProfileFacts(scenario.patient.archetype, episodeId, socAt));
  }

  const selectedDocumentTypes = new Set(
    plan.documentObligations.map((obligation) => obligation.documentType),
  );
  for (const ruleId of Object.keys(qualityRuleDocuments) as QualityRuleId[]) {
    const ruleDocuments = qualityRuleDocuments[ruleId];
    if (!selectedDocumentTypes.has(ruleDocuments.comparisonDocumentType)) continue;
    const input = scenario.mistakes.find((mistake) => mistake.targetRule === ruleId);
    const obligation = qualityObligations[ruleId];
    const triggerObligations = plan.documentObligations
      .filter(
        (documentObligation) =>
          documentObligation.documentType === ruleDocuments.triggerDocumentType,
      )
      .sort((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt));
    const comparisonAt = plan.documentObligations.find(
      (documentObligation) =>
        documentObligation.documentType === ruleDocuments.comparisonDocumentType,
    )?.dueAt;
    const referenceAt = input?.introducedAt ?? comparisonAt ?? visitAt;
    const triggerAt =
      triggerObligations
        .filter(
          (documentObligation) => Date.parse(documentObligation.dueAt) <= Date.parse(referenceAt),
        )
        .at(-1)?.dueAt ??
      comparisonAt ??
      triggerObligations[0]?.dueAt ??
      visitAt;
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
          Date.parse(fact.occurrenceAt) <= Date.parse(visitAt) &&
          (actor.role === 'registered-nurse' ||
            (actor.role === 'medical-social-worker' &&
              (fact.value.kind === 'symptom' ||
                (fact.value.kind === 'quality-obligation' && fact.value.ruleId === 'IDT-001'))) ||
            (actor.role === 'physician' &&
              (['medication', 'order'].includes(fact.value.kind) ||
                (fact.value.kind === 'quality-obligation' && fact.value.ruleId === 'TMP-001')))),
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
