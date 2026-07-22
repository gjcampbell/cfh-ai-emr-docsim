import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import { loadConfiguration } from '@synthetic-emr/configuration';
import type {
  IndustryDocumentDefinitionSet,
  ScenarioSpecification,
} from '@synthetic-emr/contracts';
import { DocumentComposer, NarrativeRealizer } from '@synthetic-emr/document-composition';
import { validatePdfDocumentAgreement } from '@synthetic-emr/evaluation';
import { validateIndustryDocument } from '@synthetic-emr/industry-documents';
import { materializeVariant } from '@synthetic-emr/mistakes';
import { PlaywrightPdfRenderProvider } from '@synthetic-emr/render-playwright';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { materializeControlledCase } from '@synthetic-emr/simulation';
import { StructuredExportService } from '@synthetic-emr/structured-export';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

describe('controlled polytrauma continuum', () => {
  it('composes every industry document from traceable typed ledger sections', async () => {
    const fixtureScenario = parseYaml(
      await readFile(
        path.join(repositoryRoot, 'fixtures/cases/hh-mvc-polytrauma-continuum.yaml'),
        'utf8',
      ),
    ) as ScenarioSpecification;
    const scenario: ScenarioSpecification = {
      ...fixtureScenario,
      // A valid immutable base must not depend on declaring any future targeted failures.
      mistakes: [],
    };
    const definitions = JSON.parse(
      await readFile(
        path.join(repositoryRoot, 'catalogs/document-definitions/industry-expansion-v1.json'),
        'utf8',
      ),
    ) as IndustryDocumentDefinitionSet;
    const prompt = await readFile(
      path.join(repositoryRoot, 'prompts/narrative-realization/v2.md'),
      'utf8',
    );
    const schemas = await SchemaRegistry.load(repositoryRoot);
    const plan = new ScenarioCompiler(schemas).compile(scenario);
    const ledger = materializeControlledCase(plan);
    for (const surface of [
      'allergy-profile',
      'discharge-summary',
      'recertification',
      'visit-signature-log',
    ] as const) {
      expect(
        ledger.expectedRecordState.surfaces.find((candidate) => candidate.surface === surface)
          ?.facts.length,
        surface,
      ).toBeGreaterThan(0);
    }
    const record = materializeVariant(
      ledger,
      'base',
      scenario.mistakes,
      plan.documentObligations,
      [],
    );
    const documents = await new DocumentComposer(
      new NarrativeRealizer(
        new RecordedLanguageModelProvider(),
        { id: 'narrative-realization', version: '2.0.0', content: prompt },
        30_000,
      ),
      definitions.definitions,
    ).compose(plan, ledger, record, 'base');

    for (const definition of definitions.definitions) {
      const matching = documents.filter(
        (document) => document.documentType === definition.documentType,
      );
      expect(matching.length, definition.documentType).toBeGreaterThan(0);
      for (const document of matching) {
        expect(document.sourceFactIds.length, document.documentId).toBeGreaterThan(0);
        expect(validateIndustryDocument(definition, document), document.documentId).toMatchObject({
          valid: true,
        });
      }
    }
    const configuration = await loadConfiguration(repositoryRoot);
    const structured = new StructuredExportService(schemas, configuration.structuredExport).project(
      {
        ledger,
        record,
        documents,
        generatedAt: plan.compiledAt,
      },
    );
    expect(structured.validation.errors).toEqual([]);
    const pdfRoot = path.join(repositoryRoot, 'tmp', 'polytrauma-render-test');
    await rm(pdfRoot, { recursive: true, force: true });
    try {
      const renderer = new PlaywrightPdfRenderProvider(30_000);
      for (const document of documents) {
        const render = await renderer.render({
          document,
          outputPath: path.join(pdfRoot, `${document.documentId}.pdf`),
        });
        expect(
          validatePdfDocumentAgreement([document], [render]),
          `${document.documentType}/${document.documentId}`,
        ).toBe(true);
      }
    } finally {
      await rm(pdfRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
