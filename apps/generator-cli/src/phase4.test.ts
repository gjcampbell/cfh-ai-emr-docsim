import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  IndustryDocumentDefinitionSet,
  IndustryDocumentFixturePlan,
  IndustryDocumentTaxonomy,
} from '@synthetic-emr/contracts';
import {
  assertIndustryCatalogIntegrity,
  materializeIndustryFixtures,
  validateIndustryDocument,
} from '@synthetic-emr/industry-documents';
import { PlaywrightPdfRenderProvider } from '@synthetic-emr/render-playwright';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

async function readJson<T>(relativePath: string): Promise<T> {
  return JSON.parse(await readFile(path.join(repositoryRoot, relativePath), 'utf8')) as T;
}

describe('Phase 4 shared rendering boundary', () => {
  it('renders one positive fixture for every new document type without patient-world changes', async () => {
    const outputRoot = path.join(repositoryRoot, 'tmp', 'phase4-render-test');
    await rm(outputRoot, { recursive: true, force: true });
    try {
      const schemas = await SchemaRegistry.load(repositoryRoot);
      const taxonomy = await readJson<IndustryDocumentTaxonomy>(
        'catalogs/document-definitions/industry-taxonomy-v1.json',
      );
      const definitions = await readJson<IndustryDocumentDefinitionSet>(
        'catalogs/document-definitions/industry-expansion-v1.json',
      );
      const fixturePlan = await readJson<IndustryDocumentFixturePlan>(
        'fixtures/documents/industry/industry-fixtures-v1.json',
      );
      schemas.assert(SchemaIds.documentTaxonomy, taxonomy);
      schemas.assert(SchemaIds.industryDocumentDefinitionSet, definitions);
      schemas.assert(SchemaIds.industryDocumentFixturePlan, fixturePlan);
      assertIndustryCatalogIntegrity(taxonomy, definitions, fixturePlan);
      const definitionsByType = new Map(
        definitions.definitions.map((definition) => [definition.documentType, definition]),
      );
      const fixtures = materializeIndustryFixtures(definitions, fixturePlan).filter(
        (fixture) => fixture.caseType === 'positive',
      );
      expect(fixtures).toHaveLength(13);
      const renderer = new PlaywrightPdfRenderProvider(30_000);
      for (const fixture of fixtures) {
        schemas.assert(SchemaIds.documentAst, fixture.document);
        const definition = definitionsByType.get(fixture.document.documentType);
        expect(definition).toBeDefined();
        expect(validateIndustryDocument(definition!, fixture.document).valid).toBe(true);
        const result = await renderer.render({
          document: fixture.document,
          outputPath: path.join(outputRoot, `${fixture.document.documentType}.pdf`),
        });
        expect(result.pageCount).toBeGreaterThan(0);
        expect(result.requiredLabelsPresent).toBe(true);
        expect(result.layoutWithinBounds).toBe(true);
        expect(result.extractedText).toContain('GENERIC CLINICAL RECORD');
        expect(result.extractedText).not.toContain('GENERIC POST-ACUTE RECORD');
      }
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
