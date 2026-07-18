import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  IndustryDocumentDefinitionSet,
  IndustryDocumentFixturePlan,
  IndustryDocumentTaxonomy,
} from '@synthetic-emr/contracts';

import {
  assertIndustryCatalogIntegrity,
  buildIndustryCoverageMatrix,
  materializeIndustryFixtures,
  validateIndustryDocument,
} from './index.js';

const root = path.resolve(import.meta.dirname, '../../../..');

async function readJson<T>(relativePath: string): Promise<T> {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8')) as T;
}

describe('Phase 4 industry documents', () => {
  it('validates all priority definitions and all four fixture classes per document', async () => {
    const taxonomy = await readJson<IndustryDocumentTaxonomy>(
      'catalogs/document-definitions/industry-taxonomy-v1.json',
    );
    const definitions = await readJson<IndustryDocumentDefinitionSet>(
      'catalogs/document-definitions/industry-expansion-v1.json',
    );
    const fixturePlan = await readJson<IndustryDocumentFixturePlan>(
      'fixtures/documents/industry/industry-fixtures-v1.json',
    );
    expect(() => assertIndustryCatalogIntegrity(taxonomy, definitions, fixturePlan)).not.toThrow();
    const materialized = materializeIndustryFixtures(definitions, fixturePlan);
    expect(materialized).toHaveLength(definitions.definitions.length * 4);
    const definitionsByType = new Map(
      definitions.definitions.map((definition) => [definition.documentType, definition]),
    );
    for (const fixture of materialized) {
      const definition = definitionsByType.get(fixture.document.documentType);
      expect(definition).toBeDefined();
      const validation = validateIndustryDocument(definition!, fixture.document);
      expect(validation.valid, fixture.fixtureId).toBe(fixture.expectedValid);
      expect(
        validation.errors.map((error) => error.code),
        fixture.fixtureId,
      ).toEqual(fixture.expectedErrorCodes);
    }
  });

  it('builds an explicit cross-axis matrix with all six priorities', async () => {
    const taxonomy = await readJson<IndustryDocumentTaxonomy>(
      'catalogs/document-definitions/industry-taxonomy-v1.json',
    );
    const definitions = await readJson<IndustryDocumentDefinitionSet>(
      'catalogs/document-definitions/industry-expansion-v1.json',
    );
    const fixturePlan = await readJson<IndustryDocumentFixturePlan>(
      'fixtures/documents/industry/industry-fixtures-v1.json',
    );
    const matrix = buildIndustryCoverageMatrix(taxonomy, definitions, fixturePlan);
    expect(matrix.axes.documentTypes).toHaveLength(13);
    expect(Object.values(matrix.priorityCoverage).every((types) => types.length > 0)).toBe(true);
    expect(matrix.axes.outputFormats).toEqual(['document-ast', 'pdf']);
    expect(matrix.axes.vendorProfiles).toEqual([]);
    expect(matrix.gaps).toContain('output-format:fhir-r4');
    expect(matrix.gaps).toContain('vendor-profile:industry-generic-not-yet-defined');
  });

  it('materializes complete, non-placeholder positive fixtures for every definition', async () => {
    const definitions = await readJson<IndustryDocumentDefinitionSet>(
      'catalogs/document-definitions/industry-expansion-v1.json',
    );
    const fixturePlan = await readJson<IndustryDocumentFixturePlan>(
      'fixtures/documents/industry/industry-fixtures-v1.json',
    );
    const positiveFixtures = materializeIndustryFixtures(definitions, fixturePlan).filter(
      (fixture) => fixture.caseType === 'positive',
    );
    const fixturesByType = new Map(
      positiveFixtures.map((fixture) => [fixture.document.documentType, fixture]),
    );

    for (const definition of definitions.definitions) {
      const fixture = fixturesByType.get(definition.documentType);
      expect(fixture, definition.documentType).toBeDefined();
      const sectionsById = new Map(
        fixture!.document.sections.map((section) => [section.sectionId, section]),
      );
      const requirements = [...definition.requiredSections, ...definition.optionalSections];
      expect([...sectionsById.keys()].sort(), definition.documentType).toEqual(
        requirements.map((section) => section.sectionId).sort(),
      );

      const values: string[] = [];
      for (const requirement of requirements) {
        const section = sectionsById.get(requirement.sectionId);
        expect(section, `${definition.documentType}/${requirement.sectionId}`).toBeDefined();
        const fields = section!.blocks.flatMap((block) =>
          block.type === 'field-list' ? block.fields : [],
        );
        const expectedLabels = [...requirement.requiredFields, ...requirement.optionalFields].map(
          (field) => field.label,
        );
        expect(
          fields.map((field) => field.label),
          `${definition.documentType}/${requirement.sectionId}`,
        ).toEqual(expectedLabels);
        values.push(...fields.map((field) => field.value));
      }

      const combined = values.join(' ');
      expect(combined, definition.documentType).not.toContain('Controlled synthetic');
      expect(combined.trim().split(/\s+/).length, definition.documentType).toBeGreaterThanOrEqual(
        40,
      );
      expect(new Set(values).size, definition.documentType).toBe(values.length);
    }
  });
});
