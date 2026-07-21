import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import type { ScenarioSpecification } from '@synthetic-emr/contracts';
import { DocumentComposer, NarrativeRealizer } from '@synthetic-emr/document-composition';
import { buildCoverageReport, validateVariant } from '@synthetic-emr/evaluation';
import { composeExpectedQa, materializeVariant } from '@synthetic-emr/mistakes';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { materializeControlledCase } from '@synthetic-emr/simulation';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const phaseTwoFixtures = [
  'hh-heart-failure-longitudinal.yaml',
  'hh-post-stroke-longitudinal.yaml',
  'hospice-lung-cancer-longitudinal.yaml',
  'hospice-dementia-longitudinal.yaml',
] as const;

describe('Phase 2 longitudinal episode sets', () => {
  it('controls eight rule families across two home-health and two hospice archetypes', async () => {
    const schemas = await SchemaRegistry.load(repositoryRoot);
    const prompt = await readFile(
      path.join(repositoryRoot, 'prompts/narrative-realization/v2.md'),
      'utf8',
    );
    const composer = new DocumentComposer(
      new NarrativeRealizer(
        new RecordedLanguageModelProvider(),
        { id: 'narrative-realization', version: '2.0.0', content: prompt },
        30_000,
      ),
    );
    const programs: string[] = [];
    const archetypes: string[] = [];
    const scenarios: ScenarioSpecification[] = [];

    for (const fixture of phaseTwoFixtures) {
      const scenario = parseYaml(
        await readFile(path.join(repositoryRoot, 'fixtures/cases', fixture), 'utf8'),
      ) as ScenarioSpecification;
      const plan = new ScenarioCompiler(schemas).compile(scenario);
      scenarios.push(scenario);
      const ledger = materializeControlledCase(plan);
      programs.push(ledger.episode.program);
      archetypes.push(scenario.patient.archetype);

      expect(plan.documentObligations.length).toBeGreaterThanOrEqual(16);
      expect(ledger.actorKnowledge.length).toBe(scenario.staff.length);
      expect(ledger.actorKnowledge.some((snapshot) => snapshot.unreadFactIds.length > 0)).toBe(
        true,
      );
      const assessmentFacts = ledger.clinicalReality.filter(
        (fact) => fact.value.kind === 'assessment-finding',
      );
      expect(assessmentFacts.length, scenario.patient.archetype).toBeGreaterThanOrEqual(28);
      expect(
        ledger.expectedRecordState.surfaces.find(
          (surface) => surface.surface === 'comprehensive-assessment',
        )?.facts,
        scenario.patient.archetype,
      ).toHaveLength(assessmentFacts.length);

      for (const variant of plan.variants) {
        const record = materializeVariant(
          ledger,
          variant,
          scenario.mistakes,
          plan.documentObligations,
        );
        const documents = await composer.compose(plan, ledger, record, variant);
        const qa = composeExpectedQa(
          ledger,
          record,
          variant,
          plan.documentObligations,
          scenario.mistakes,
        );
        const validation = validateVariant(
          ledger,
          record,
          documents,
          qa,
          variant,
          documents.map((document) => ({
            outputPath: `${document.documentId}.pdf`,
            pageCount: 1,
            contentHash: document.documentId,
            extractedText: document.title,
            requiredLabelsPresent: true,
            layoutWithinBounds: true,
          })),
        );

        expect(qa.findings).toHaveLength(8);
        expect(documents).toHaveLength(plan.documentObligations.length);
        expect(new Set(documents.map((document) => document.documentId)).size).toBe(
          documents.length,
        );
        const factsById = new Map(
          ledger.clinicalReality.map((fact) => [fact.factId, fact] as const),
        );
        expect(
          documents.flatMap((document) =>
            document.sourceFactIds.flatMap((factId) => {
              const fact = factsById.get(factId);
              return fact && Date.parse(fact.occurrenceAt) > Date.parse(document.authoredAt)
                ? [{ document: document.occurrenceId ?? document.documentType, factId }]
                : [];
            }),
          ),
        ).toEqual([]);
        expect(Object.entries(validation).filter(([, passed]) => !passed)).toEqual([]);
        expect(
          documents.every((document) =>
            ledger.encounters.some((encounter) => encounter.encounterId === document.encounterId),
          ),
        ).toBe(true);
        if (variant === 'matched-negative') {
          for (const document of documents) {
            expect(
              document.sections.some(
                (section) => section.heading === 'Patient and Episode Overview',
              ),
              `${scenario.patient.archetype}/${document.documentType}`,
            ).toBe(true);
            expect(
              document.sections
                .flatMap((section) => section.blocks)
                .filter((block) => block.type === 'field-list')
                .flatMap((block) => block.fields)
                .some((field) => field.value === 'Completed in synthetic longitudinal episode'),
              `${scenario.patient.archetype}/${document.documentType}`,
            ).toBe(false);
          }
          if (scenario.episode.program === 'hospice') {
            const hope = documents.find((document) => document.documentType === 'hope-assessment');
            expect(hope?.title).toContain('Controlled Summary');
            expect(
              hope?.sections.some((section) =>
                section.blocks.some(
                  (block) => block.type === 'notice' && block.text.includes('not a complete HOPE'),
                ),
              ),
            ).toBe(true);
          }
        }
        if (
          scenario.patient.archetype === 'older-adult-heart-failure-post-hospital' &&
          variant === 'matched-negative'
        ) {
          const oasis = documents.find(
            (document) => document.documentType === 'oasis-e2-assessment',
          );
          expect(oasis?.title).toContain('Controlled Summary');
          expect(oasis?.sourceFactIds.length).toBeGreaterThanOrEqual(28);
          expect(oasis?.sections.length).toBeGreaterThanOrEqual(10);
          expect(
            oasis?.sections.some((section) =>
              section.blocks.some(
                (block) => block.type === 'notice' && block.text.includes('not a complete OASIS'),
              ),
            ),
          ).toBe(true);

          const tableRows = (documentType: string): number =>
            documents
              .find((document) => document.documentType === documentType)
              ?.sections.flatMap((section) => section.blocks)
              .filter((block) => block.type === 'table')
              .reduce((count, block) => count + block.rows.length, 0) ?? 0;
          expect(tableRows('medication-profile')).toBeGreaterThanOrEqual(5);
          expect(tableRows('active-orders')).toBeGreaterThanOrEqual(5);
          expect(tableRows('plan-of-care')).toBeGreaterThanOrEqual(4);

          const rnNarrative = documents
            .find((document) => document.documentType === 'rn-visit-note')
            ?.sections.flatMap((section) => section.blocks)
            .find((block) => block.type === 'narrative');
          expect(
            rnNarrative?.type === 'narrative' ? rnNarrative.text.split(/\s+/).length : 0,
          ).toBeGreaterThan(180);
          const headings = (documentType: string): string[] =>
            documents
              .find((document) => document.documentType === documentType)
              ?.sections.map((section) => section.heading) ?? [];
          expect(headings('rn-visit-note')).toEqual(
            expect.arrayContaining([
              'Medication Reconciliation Snapshot',
              'Active Orders Reviewed',
              'Plan of Care Reviewed',
            ]),
          );
          expect(headings('recertification')).toEqual(
            expect.arrayContaining([
              'Current Medication Profile',
              'Current Orders',
              'Goals and Skilled Interventions',
            ]),
          );
          expect(headings('discharge-summary')).toEqual(
            expect.arrayContaining([
              'Medication Profile at Discharge',
              'Orders at Discharge',
              'Goal and Intervention Status',
            ]),
          );
          if (scenario.scenarioId === 'HH-LONG-HF-001') {
            expect(
              documents.filter((document) => document.documentType === 'oasis-e2-assessment'),
            ).toHaveLength(3);
            expect(
              documents.find((document) => document.occurrenceId === 'oasis-roc-01'),
            ).toMatchObject({ occurrenceSequence: 2, eventType: 'resumption-of-care' });
            expect(
              documents.filter((document) => document.documentType === 'rn-visit-note'),
            ).toHaveLength(4);
            expect(
              documents.filter((document) => document.documentType === 'recertification'),
            ).toHaveLength(2);
          }
        }
        if (variant === 'positive') {
          expect(record.mistakes).toHaveLength(8);
          const ruleTiming = new Map(
            record.mistakes.map((mistake) => [mistake.targetRuleIds[0], mistake.introducedAt]),
          );
          for (const [ruleId, documentType] of [
            ['IDT-001', 'idt-care-plan'],
            ['TMP-001', 'recertification'],
            ['DIS-001', 'discharge-summary'],
          ] as const) {
            expect(
              plan.documentObligations.some(
                (obligation) =>
                  obligation.documentType === documentType &&
                  obligation.dueAt === ruleTiming.get(ruleId),
              ),
            ).toBe(true);
          }
          const triggerTypeByRule = {
            'DIS-001': 'plan-of-care',
            'IDT-001': 'medical-social-work-note',
            'TMP-001': 'start-of-care-assessment',
          } as const;
          for (const [ruleId, documentType] of Object.entries(triggerTypeByRule)) {
            const finding = qa.findings.find((candidate) => candidate.ruleId === ruleId);
            const trigger = finding?.evidence.find((evidence) => evidence.role === 'trigger');
            expect(
              documents.some(
                (document) =>
                  document.documentType === documentType &&
                  document.documentId === trigger?.documentId,
              ),
            ).toBe(true);
          }
        }
        if (variant === 'matched-negative') expect(record.mistakes).toHaveLength(0);
        if (variant === 'repaired') {
          expect(record.corrections).toHaveLength(8);
          expect(
            record.corrections.every(
              (correction) =>
                Date.parse(correction.occurredAt) <=
                Date.parse(record.actualRecordState.effectiveAt),
            ),
          ).toBe(true);
        }
        if (variant === 'incomplete-packet') {
          expect(
            qa.findings.every((finding) => finding.disposition === 'insufficient-evidence'),
          ).toBe(true);
        }
      }
    }

    expect(programs.filter((program) => program === 'home-health')).toHaveLength(2);
    expect(programs.filter((program) => program === 'hospice')).toHaveLength(2);
    expect(new Set(archetypes).size).toBe(4);
    const coverage = buildCoverageReport(scenarios);
    expect(coverage.axes.documentTypes).toHaveLength(21);
    expect(coverage.axes.ruleIds).toHaveLength(8);
    expect(coverage.gaps).not.toContain('output-format:fhir-r4');
    expect(coverage.gaps).not.toContain('output-format:c-cda');
    expect(coverage.releaseGates.clinicalReview).toBe('blocked-pending-human-review');
  });
});
