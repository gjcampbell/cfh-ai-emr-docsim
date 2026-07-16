import type {
  ActorKnowledgeSnapshot,
  CareEpisode,
  CaseLedger,
  CompiledScenarioPlan,
  Encounter,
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
    'medication-profile': ['medication'],
    'narrative-note': ['intervention', 'medication', 'symptom'],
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
