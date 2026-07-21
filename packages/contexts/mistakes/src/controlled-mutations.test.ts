import { describe, expect, it } from 'vitest';

import type { CaseLedger } from '@synthetic-emr/contracts';

import { composeExpectedQa, materializeVariant } from './controlled-mutations.js';

function minimalLedger(): CaseLedger {
  const factBase = {
    truthStatus: 'true' as const,
    knowledgeStatus: 'known' as const,
    recordStatus: 'documented' as const,
    authorityType: 'profile' as const,
    confidence: 'deterministic' as const,
    evidenceReferences: [],
    occurrenceAt: '2026-06-10T10:00:00-05:00',
    authoredAt: '2026-06-10T10:00:00-05:00',
    effectiveStart: '2026-06-10T10:00:00-05:00',
    effectiveEnd: null,
  };
  const facts: CaseLedger['clinicalReality'] = [
    {
      ...factBase,
      factId: 'med',
      value: {
        kind: 'medication',
        medicationId: 'med',
        name: 'Synthetic med',
        dose: { value: 1, unit: 'mg' },
        route: 'oral',
        frequency: 'once-daily-as-needed',
        prn: true,
        reason: 'edema-or-dyspnea',
      },
    },
    {
      ...factBase,
      factId: 'order',
      value: {
        kind: 'order',
        orderId: 'order',
        treatment: 'oxygen-via-nasal-cannula',
        flowRate: { value: 2, unit: 'L/min' },
        indication: 'worsening-dyspnea',
        effectiveStart: factBase.effectiveStart,
      },
    },
    {
      ...factBase,
      factId: 'poc',
      value: {
        kind: 'care-plan-problem',
        problemId: 'poc',
        problem: 'worsening-dyspnea',
        goal: 'patient-reports-improved-breathing',
        intervention: 'assess-respiratory-status-and-escalate',
      },
    },
    {
      ...factBase,
      factId: 'symptom',
      value: {
        kind: 'symptom',
        symptomId: 'symptom',
        name: 'dyspnea',
        severity: 'worsening',
        observedAt: factBase.occurrenceAt,
      },
    },
    {
      ...factBase,
      factId: 'intervention',
      value: {
        kind: 'intervention',
        interventionId: 'intervention',
        treatment: 'oxygen-via-nasal-cannula',
        flowRate: { value: 2, unit: 'L/min' },
        performedAt: factBase.occurrenceAt,
        response: 'dyspnea-improved',
      },
    },
  ];
  return {
    ledgerId: 'ledger',
    scenarioId: 'SCENARIO',
    seed: 1,
    synthetic: true,
    patient: {
      patientId: 'patient',
      synthetic: true,
      displayName: 'Synthetic',
      birthDate: '1940-01-01',
      sexAtBirth: 'unknown',
      address: { line1: 'Example', city: 'Test', state: 'IL', postalCode: '00000', country: 'US' },
      contact: { phone: '+1-312-555-0142', email: 'patient@synthetic.example' },
    },
    episode: {
      episodeId: 'episode',
      program: 'home-health',
      careSetting: 'home',
      startAt: factBase.effectiveStart,
      endAt: '2026-07-01T10:00:00-05:00',
      primaryCondition: { conceptId: 'I50.9-example', display: 'Heart failure, synthetic example' },
    },
    encounters: [],
    staff: [
      {
        actorId: 'rn',
        displayName: 'Synthetic RN',
        role: 'registered-nurse',
        synthetic: true,
        documentationStyle: 'concise',
        workload: 'normal',
        correctionBehavior: 'routine',
        accessibleSurfaces: ['active-orders', 'care-plan', 'medication-profile', 'narrative-note'],
      },
    ],
    actorKnowledge: [],
    clinicalReality: facts,
    expectedRecordState: {
      stateId: 'expected',
      effectiveAt: factBase.effectiveStart,
      surfaces: [
        {
          surface: 'medication-profile',
          availability: 'available',
          effectiveAt: factBase.effectiveStart,
          facts: [facts[0]!],
          unavailableReason: null,
        },
        {
          surface: 'active-orders',
          availability: 'available',
          effectiveAt: factBase.effectiveStart,
          facts: [facts[1]!],
          unavailableReason: null,
        },
        {
          surface: 'care-plan',
          availability: 'available',
          effectiveAt: factBase.effectiveStart,
          facts: [facts[2]!],
          unavailableReason: null,
        },
        {
          surface: 'narrative-note',
          availability: 'available',
          effectiveAt: factBase.effectiveStart,
          facts,
          unavailableReason: null,
        },
      ],
    },
  };
}

const mistakeInputs = [
  {
    targetRule: 'MED-001' as const,
    mutation: 'omit-active-medication-from-profile' as const,
    introducedAt: '2026-06-10T10:00:00-05:00',
    repairAfterHours: 30,
  },
  {
    targetRule: 'ORD-001' as const,
    mutation: 'document-treatment-without-active-order' as const,
    introducedAt: '2026-06-10T10:00:00-05:00',
    repairAfterHours: 30,
  },
  {
    targetRule: 'POC-001' as const,
    mutation: 'omit-new-symptom-from-care-plan' as const,
    introducedAt: '2026-06-10T10:00:00-05:00',
    repairAfterHours: 30,
  },
];

describe('controlled mutations', () => {
  it('keeps the immutable base clean and applies only explicitly requested failures', () => {
    const ledger = minimalLedger();
    const base = materializeVariant(ledger, 'base', mistakeInputs);
    expect(base.mistakes).toEqual([]);
    expect(base.actualRecordState.surfaces).toEqual(ledger.expectedRecordState.surfaces);
    expect(
      composeExpectedQa(ledger, base, 'base', [], mistakeInputs).findings.every(
        (finding) => finding.disposition === 'no-finding',
      ),
    ).toBe(true);

    const variantId = 'targeted-medication-profile-gap-0123456789ab' as const;
    const targeted = materializeVariant(ledger, variantId, mistakeInputs, [], ['MED-001']);
    expect(targeted.mistakes.map((mistake) => mistake.targetRuleIds)).toEqual([['MED-001']]);
    expect(
      targeted.actualRecordState.surfaces
        .find((surface) => surface.surface === 'medication-profile')
        ?.facts.map((fact) => fact.factId),
    ).toEqual([]);
    expect(
      targeted.actualRecordState.surfaces
        .find((surface) => surface.surface === 'active-orders')
        ?.facts.map((fact) => fact.factId),
    ).toEqual(['order']);
    const qa = composeExpectedQa(ledger, targeted, variantId, [], mistakeInputs, ['MED-001']);
    expect(
      qa.findings
        .filter((finding) => finding.disposition === 'finding')
        .map((finding) => finding.ruleId),
    ).toEqual(['MED-001']);
    expect(
      qa.findings
        .filter((finding) => finding.ruleId !== 'MED-001')
        .every((finding) => finding.disposition === 'no-finding'),
    ).toBe(true);
  });

  it('removes exactly the three comparison facts in the positive variant', () => {
    const ledger = minimalLedger();
    const positive = materializeVariant(ledger, 'positive', mistakeInputs);
    expect(positive.mistakes).toHaveLength(3);
    expect(
      positive.actualRecordState.surfaces
        .filter((surface) => surface.surface !== 'narrative-note')
        .flatMap((surface) => surface.facts),
    ).toHaveLength(0);
    expect(
      composeExpectedQa(ledger, positive, 'positive').findings.every(
        (finding) => finding.disposition === 'finding',
      ),
    ).toBe(true);
  });

  it('keeps the matched negative clean', () => {
    const ledger = minimalLedger();
    const negative = materializeVariant(ledger, 'matched-negative', mistakeInputs);
    expect(negative.mistakes).toHaveLength(0);
    expect(
      composeExpectedQa(ledger, negative, 'matched-negative').findings.every(
        (finding) => finding.disposition === 'no-finding',
      ),
    ).toBe(true);
  });

  it('preserves untargeted peer facts on a dense comparison surface', () => {
    const ledger = minimalLedger();
    const peerMedication = {
      ...ledger.clinicalReality[0]!,
      factId: 'med-peer',
      value: {
        kind: 'medication' as const,
        medicationId: 'med-peer',
        name: 'Synthetic peer med',
        dose: { value: 2, unit: 'mg' as const },
        route: 'oral' as const,
        frequency: 'once-daily' as const,
        prn: false,
        reason: 'heart-failure-or-hypertension' as const,
      },
    };
    const denseLedger: CaseLedger = {
      ...ledger,
      clinicalReality: [...ledger.clinicalReality, peerMedication],
      expectedRecordState: {
        ...ledger.expectedRecordState,
        surfaces: ledger.expectedRecordState.surfaces.map((surface) =>
          surface.surface === 'medication-profile'
            ? { ...surface, facts: [...surface.facts, peerMedication] }
            : surface,
        ),
      },
    };

    const positive = materializeVariant(denseLedger, 'positive', mistakeInputs);
    expect(
      positive.actualRecordState.surfaces
        .find((surface) => surface.surface === 'medication-profile')
        ?.facts.map((fact) => fact.factId),
    ).toEqual(['med-peer']);
  });

  it('honors the scenario repair interval', () => {
    const ledger = minimalLedger();
    const customInputs = mistakeInputs.map((input) => ({ ...input, repairAfterHours: 48 }));
    const repaired = materializeVariant(ledger, 'repaired', customInputs);
    expect(repaired.mistakes).toHaveLength(3);
    expect(repaired.mistakes[0]?.correctionPlan.scheduledAt).toBe('2026-06-12T15:00:00.000Z');
  });
});
