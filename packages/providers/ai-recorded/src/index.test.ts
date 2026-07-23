import { describe, expect, it } from 'vitest';

import type { PatientProfileAuthoringSuggestion, RecordFact } from '@synthetic-emr/contracts';

import { RecordedLanguageModelProvider } from './index.js';

const base = {
  truthStatus: 'true' as const,
  knowledgeStatus: 'known' as const,
  recordStatus: 'documented' as const,
  authorityType: 'narrative' as const,
  confidence: 'deterministic' as const,
  evidenceReferences: [],
  occurrenceAt: '2026-06-10T10:00:00-05:00',
  authoredAt: '2026-06-10T10:00:00-05:00',
  effectiveStart: '2026-06-10T10:00:00-05:00',
  effectiveEnd: null,
};

describe('RecordedLanguageModelProvider', () => {
  it('returns deterministic structured narrative output without network access', async () => {
    const facts: RecordFact[] = [
      {
        ...base,
        factId: 'med',
        value: {
          kind: 'medication',
          medicationId: 'med',
          name: 'Furosemide (synthetic example)',
          dose: { value: 20, unit: 'mg' },
          route: 'oral',
          frequency: 'once-daily-as-needed',
          prn: true,
          reason: 'edema-or-dyspnea',
        },
      },
      {
        ...base,
        factId: 'symptom',
        value: {
          kind: 'symptom',
          symptomId: 'symptom',
          name: 'dyspnea',
          severity: 'worsening',
          observedAt: base.occurrenceAt,
        },
      },
      {
        ...base,
        factId: 'intervention',
        value: {
          kind: 'intervention',
          interventionId: 'intervention',
          treatment: 'oxygen-via-nasal-cannula',
          flowRate: { value: 2, unit: 'L/min' },
          performedAt: base.occurrenceAt,
          response: 'dyspnea-improved',
        },
      },
    ];
    const provider = new RecordedLanguageModelProvider();
    const request = {
      taskType: 'narrative-realization' as const,
      promptTemplateId: 'narrative-realization',
      promptTemplateVersion: '1.0.0',
      prompt: 'versioned prompt asset',
      structuredInput: {
        requiredFacts: facts,
        approvedStatements: [
          'Medication reconciliation includes Furosemide (synthetic example) 20 mg by mouth once daily as needed for edema or dyspnea.',
          'Worsening dyspnea was observed during the visit.',
          'Oxygen was applied by nasal cannula at 2 L/min; dyspnea improved after the intervention.',
        ],
      },
      inputArtifactHashes: [],
      outputSchema: { type: 'object' },
      timeoutMs: 1_000,
      networkPolicy: 'offline' as const,
      dataClassification: 'synthetic' as const,
    };
    const first = await provider.generateStructured<{ text: string }>(request);
    const second = await provider.generateStructured<{ text: string }>(request);
    expect(first.value).toEqual(second.value);
    expect(first.value.text).toContain('20 mg');
    expect(first.value.text).toContain('2 L/min');
    expect(provider.getCapabilities().deterministic).toBe(true);
  });

  it('selects matching controlled failures for an offline variant-authoring suggestion', async () => {
    const provider = new RecordedLanguageModelProvider();
    const result = await provider.generateStructured<{
      readonly name: string;
      readonly targetRuleIds: readonly string[];
    }>({
      taskType: 'targeted-variant-authoring',
      promptTemplateId: 'targeted-variant-authoring',
      promptTemplateVersion: '1.0.0',
      prompt: 'versioned prompt asset',
      structuredInput: {
        instruction: 'Omit an active medication from the medication profile for reconciliation QA.',
        availableFailures: [
          { ruleId: 'MED-001', mutation: 'omit-active-medication-from-profile' },
          { ruleId: 'ORD-001', mutation: 'document-treatment-without-active-order' },
        ],
      },
      inputArtifactHashes: [],
      outputSchema: { type: 'object' },
      timeoutMs: 1_000,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    expect(result.value.targetRuleIds).toEqual(['MED-001']);
    expect(result.value.name).toContain('MED-001');
  });

  it('authors a complete deterministic clinical definition for offline tests', async () => {
    const provider = new RecordedLanguageModelProvider();
    const result = await provider.generateStructured<PatientProfileAuthoringSuggestion>({
      taskType: 'patient-profile-authoring',
      promptTemplateId: 'patient-profile-authoring',
      promptTemplateVersion: '1.0.0',
      prompt: 'versioned prompt asset',
      structuredInput: {
        request: {
          schemaVersion: '1.0',
          name: "Maria's stroke recovery",
          description: '',
        },
        existingArchetypes: [],
      },
      inputArtifactHashes: [],
      outputSchema: { type: 'object' },
      timeoutMs: 1_000,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });

    expect(result.value.clinicalDefinition.primaryCondition.icd10Code).toBe('E11.621');
    expect(
      result.value.clinicalDefinition.medications.map((medication) => medication.name),
    ).toContain('Insulin glargine');
    expect(result.value.clinicalDefinition.assessmentFindings.length).toBeGreaterThanOrEqual(28);
    expect(result.value.originality.materialDifferences).toHaveLength(3);
    expect(result.value.description.length).toBeGreaterThanOrEqual(20);
  });
});
