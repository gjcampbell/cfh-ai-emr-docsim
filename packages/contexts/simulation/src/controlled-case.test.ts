import { describe, expect, it } from 'vitest';

import type { CompiledScenarioPlan, ScenarioSpecification } from '@synthetic-emr/contracts';

import { materializeControlledCase } from './controlled-case.js';

const clinicalIdentifierPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function generatedProfilePlan(
  sourceProfile?: ScenarioSpecification['sourceProfile'],
): CompiledScenarioPlan {
  return {
    scenario: {
      schemaVersion: '1.0',
      scenarioId: 'HH-LONG-CARE-PLAN-KEY-001',
      seed: 20260723001,
      purpose: 'qa-evaluation',
      dataClassification: 'synthetic',
      patient: {
        archetype: 'syn-archetype-long-care-plan-key',
        ageRange: [70, 70],
        sexAtBirth: 'female',
        complexity: 'high',
        clinicalDefinition: {
          schemaVersion: '1.0',
          program: 'home-health',
          primaryCondition: {
            icd10Code: 'Z00.00',
            display: 'Synthetic home-health evaluation',
          },
          sexAtBirth: 'female',
          ageRange: [70, 70],
          complexity: 'high',
          episodeDurationDays: 30,
          documentTypes: [],
          medications: [],
          orders: [],
          carePlanProblems: [
            {
              problem: 'Synthetic postoperative pain requiring reassessment',
              goal: 'Within 14 days, pain is 3 or less at rest and 5 or less during transfers without excessive sleepiness.',
              intervention: 'Use the controlled synthetic pain-management plan.',
            },
          ],
          assessmentFindings: [],
        },
      },
      episode: {
        program: 'home-health',
        careSetting: 'home',
        startDate: '2026-07-01',
        durationDays: 30,
      },
      staff: [
        {
          actorId: 'rn-case-manager',
          role: 'registered-nurse',
          documentationStyle: 'concise',
        },
        {
          actorId: 'ordering-provider',
          role: 'physician',
          documentationStyle: 'brief',
        },
      ],
      documents: {
        vendorProfile: 'generic-post-acute-v1',
        include: [],
      },
      mistakes: [],
      variants: ['base'],
      ...(sourceProfile ? { sourceProfile } : {}),
      outputs: {
        formats: ['canonical-json'],
        pdf: {
          watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
        },
      },
    },
    compiledAt: '2026-07-01T00:00:00Z',
    catalogLock: {
      catalogReleaseId: 'catalog-post-acute-2.0.0',
      mistakeDefinitionReleaseId: 'mistakes-post-acute-2.0.0',
      vendorProfileId: 'generic-post-acute-v1',
    },
    stageSubseeds: {},
    documentObligations: [],
    variants: ['base'],
  };
}

describe('materializeControlledCase', () => {
  it('uses the saved profile identity for a profile-bound synthetic patient', () => {
    const ledger = materializeControlledCase(
      generatedProfilePlan({
        profileId: 'syn-patient-profile-identity-example',
        revision: 1,
        profileContentHash: 'a'.repeat(64),
        name: 'Robin Synthetic Example',
        description:
          'A controlled synthetic patient profile used to verify profile-bound display identity.',
      }),
    );

    expect(ledger.patient.displayName).toBe('Robin Synthetic Example');
    expect(ledger.patient.contact.email).toBe(`${ledger.patient.patientId}@synthetic.example`);
  });

  it('keeps truncated generated care-plan identifiers schema-safe in every ledger layer', () => {
    const ledger = materializeControlledCase(generatedProfilePlan());
    expect(ledger.patient.displayName).toBe('Morgan Synthetic Example');
    expect(ledger.patient.contact.email).toBe('morgan.patient@synthetic.example');
    const clinicalCarePlan = ledger.clinicalReality.find(
      (fact) => fact.value.kind === 'care-plan-problem',
    );
    const expectedCarePlan = ledger.expectedRecordState.surfaces
      .find((surface) => surface.surface === 'care-plan')
      ?.facts.find((fact) => fact.value.kind === 'care-plan-problem');

    expect(clinicalCarePlan?.value.kind).toBe('care-plan-problem');
    expect(expectedCarePlan?.value.kind).toBe('care-plan-problem');
    if (
      clinicalCarePlan?.value.kind !== 'care-plan-problem' ||
      expectedCarePlan?.value.kind !== 'care-plan-problem'
    ) {
      throw new Error('Generated care-plan facts are missing.');
    }

    expect(clinicalCarePlan.value.goal).toMatch(clinicalIdentifierPattern);
    expect(expectedCarePlan.value.goal).toBe(clinicalCarePlan.value.goal);
  });
});
