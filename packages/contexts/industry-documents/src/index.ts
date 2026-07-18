import type {
  DocumentAst,
  DocumentField,
  DocumentSection,
  DocumentSectionRequirement,
  IndustryCoverageMatrix,
  IndustryCoverageRow,
  IndustryDefinitionErrorCode,
  IndustryDefinitionValidationResult,
  IndustryDocumentDefinition,
  IndustryDocumentDefinitionSet,
  IndustryDocumentFixturePlan,
  IndustryDocumentTaxonomy,
  IndustryFixtureCasePlan,
  IndustryPriority,
  MaterializedIndustryFixture,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

import { controlledIndustryFieldValue } from './controlled-fixture-content.js';

const priorities: readonly IndustryPriority[] = [
  'ambulatory-primary-care',
  'acute-inpatient-and-ed',
  'surgery-and-procedure',
  'diagnostics-and-imaging',
  'rehabilitation',
  'behavioral-health',
];

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function sectionFromRequirement(
  definition: IndustryDocumentDefinition,
  requirement: DocumentSectionRequirement,
): DocumentSection {
  return {
    sectionId: requirement.sectionId,
    heading: requirement.title,
    blocks: [
      {
        type: 'field-list',
        fields: [...requirement.requiredFields, ...requirement.optionalFields].map(
          (field): DocumentField => ({
            label: field.label,
            value: controlledIndustryFieldValue(definition.documentType, field.fieldId),
            state: 'populated',
            evidenceAnchorId: `anchor-${requirement.sectionId}-${field.fieldId}`,
            sourceFactIds: [],
          }),
        ),
      },
    ],
  };
}

function applyFixtureMutation(
  definition: IndustryDocumentDefinition,
  fixture: IndustryFixtureCasePlan,
  sections: DocumentSection[],
): DocumentSection[] {
  if (fixture.mutation === 'omit-first-required-section') return sections.slice(1);
  if (fixture.mutation !== 'blank-first-required-field') return sections;
  const [firstSection, ...remaining] = sections;
  if (!firstSection)
    throw new Error(`${definition.documentType} has no required section to mutate.`);
  const [firstBlock, ...remainingBlocks] = firstSection.blocks;
  if (!firstBlock || firstBlock.type !== 'field-list' || !firstBlock.fields[0]) {
    throw new Error(`${definition.documentType} has no required field to mutate.`);
  }
  const [firstField, ...remainingFields] = firstBlock.fields;
  return [
    {
      ...firstSection,
      blocks: [
        {
          ...firstBlock,
          fields: [
            { ...firstField, value: '', state: 'intentional-blank' as const },
            ...remainingFields,
          ],
        },
        ...remainingBlocks,
      ],
    },
    ...remaining,
  ];
}

function materializeFixture(
  definition: IndustryDocumentDefinition,
  fixture: IndustryFixtureCasePlan,
  authoredAt: string,
): MaterializedIndustryFixture {
  const baseSections = [
    ...definition.requiredSections.map((section) => sectionFromRequirement(definition, section)),
    ...definition.optionalSections.map((section) => sectionFromRequirement(definition, section)),
  ];
  const sections = applyFixtureMutation(definition, fixture, baseSections);
  const amended = fixture.mutation === 'append-addendum';
  const authorId = `syn-actor-industry-${definition.documentType}`;
  const document: DocumentAst = {
    schemaVersion: '1.0',
    documentId: `syn-document-${fixture.fixtureId}`,
    documentType: definition.documentType,
    title: definition.title,
    status: amended ? 'amended' : 'final',
    patientId: `syn-patient-industry-${definition.phase4Priority}`,
    episodeId: `syn-episode-industry-${definition.phase4Priority}`,
    encounterId: `syn-encounter-industry-${definition.documentType}`,
    authorId,
    authoredAt,
    signedAt: authoredAt,
    synthetic: true,
    watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
    sourceFactIds: [],
    sections,
    addenda: amended
      ? [
          {
            addendumId: `syn-correction-${fixture.fixtureId}`,
            authoredAt,
            authorId,
            text: 'Controlled synthetic addendum for the Phase 4 edge-case fixture.',
            evidenceAnchorId: `anchor-addendum-${fixture.fixtureId}`,
            sourceFactIds: [],
          },
        ]
      : [],
  };
  return {
    fixtureId: fixture.fixtureId,
    caseType: fixture.caseType,
    expectedValid: fixture.expectedValid,
    expectedErrorCodes: fixture.expectedErrorCodes,
    document,
  };
}

export function assertIndustryCatalogIntegrity(
  taxonomy: IndustryDocumentTaxonomy,
  definitionSet: IndustryDocumentDefinitionSet,
  fixturePlan: IndustryDocumentFixturePlan,
): void {
  if (definitionSet.taxonomyId !== taxonomy.id) {
    throw new Error(`Definition set references ${definitionSet.taxonomyId}, not ${taxonomy.id}.`);
  }
  if (fixturePlan.definitionSetId !== definitionSet.id) {
    throw new Error(
      `Fixture plan references ${fixturePlan.definitionSetId}, not ${definitionSet.id}.`,
    );
  }
  const familyIds = new Set(taxonomy.families.map((family) => family.familyId));
  if (familyIds.size !== taxonomy.families.length)
    throw new Error('Taxonomy family IDs must be unique.');

  const definitionIds = new Set<string>();
  const documentTypes = new Set<string>();
  for (const definition of definitionSet.definitions) {
    if (definitionIds.has(definition.id))
      throw new Error(`Duplicate definition ID ${definition.id}.`);
    if (documentTypes.has(definition.documentType)) {
      throw new Error(`Duplicate document type ${definition.documentType}.`);
    }
    definitionIds.add(definition.id);
    documentTypes.add(definition.documentType);
    if (!familyIds.has(definition.family)) {
      throw new Error(`${definition.documentType} references unknown family ${definition.family}.`);
    }
    const loinc = definition.loincDocumentCode;
    for (const mapped of [
      definition.fhirR4Mapping.compositionType,
      definition.fhirR4Mapping.documentReferenceType,
    ]) {
      if (
        mapped.system !== loinc.system ||
        mapped.version !== loinc.version ||
        mapped.code !== loinc.code ||
        mapped.display !== loinc.display
      ) {
        throw new Error(`${definition.documentType} FHIR type does not match its LOINC mapping.`);
      }
    }
    const expectedCcdaStatus = definition.ccdaTemplateMapping
      ? 'mapped-not-yet-emitted'
      : 'not-mapped';
    if (definition.structuredExportMappings.ccda !== expectedCcdaStatus) {
      throw new Error(`${definition.documentType} has an inconsistent C-CDA mapping status.`);
    }
    const directLoincSource = `https://loinc.org/${loinc.code}/`;
    if (!definition.mappingSources.includes(directLoincSource)) {
      throw new Error(`${definition.documentType} lacks the direct official LOINC term source.`);
    }
    const sectionIds = [
      ...definition.requiredSections.map((section) => section.sectionId),
      ...definition.optionalSections.map((section) => section.sectionId),
    ];
    if (new Set(sectionIds).size !== sectionIds.length) {
      throw new Error(`${definition.documentType} has duplicate section IDs.`);
    }
  }

  for (const priority of priorities) {
    if (!definitionSet.definitions.some((definition) => definition.phase4Priority === priority)) {
      throw new Error(`Phase 4 priority ${priority} has no document definition.`);
    }
  }

  const fixtureRows = new Map(
    fixturePlan.documents.map((fixtureDocument) => [fixtureDocument.documentType, fixtureDocument]),
  );
  if (fixtureRows.size !== fixturePlan.documents.length) {
    throw new Error('Fixture plan document types must be unique.');
  }
  for (const definition of definitionSet.definitions) {
    const fixtureDocument = fixtureRows.get(definition.documentType);
    if (!fixtureDocument) throw new Error(`${definition.documentType} has no fixture plan.`);
    const caseTypes = fixtureDocument.cases.map((fixture) => fixture.caseType);
    if (
      new Set(caseTypes).size !== 4 ||
      !['edge-case', 'incomplete', 'negative', 'positive'].every((caseType) =>
        caseTypes.includes(caseType as (typeof caseTypes)[number]),
      )
    ) {
      throw new Error(`${definition.documentType} must have four distinct fixture case types.`);
    }
    const plannedIds = [...fixtureDocument.cases.map((fixture) => fixture.fixtureId)].sort();
    if (JSON.stringify(plannedIds) !== JSON.stringify([...definition.fixtureIds].sort())) {
      throw new Error(`${definition.documentType} fixture IDs do not match its definition.`);
    }
  }
  const missingDefinitions = [...fixtureRows.keys()].filter(
    (documentType) => !documentTypes.has(documentType),
  );
  if (missingDefinitions.length > 0) {
    throw new Error(`Fixture plan has unknown document types: ${missingDefinitions.join(', ')}.`);
  }
}

export function materializeIndustryFixtures(
  definitionSet: IndustryDocumentDefinitionSet,
  fixturePlan: IndustryDocumentFixturePlan,
): readonly MaterializedIndustryFixture[] {
  const definitions = new Map(
    definitionSet.definitions.map((definition) => [definition.documentType, definition]),
  );
  return fixturePlan.documents.flatMap((fixtureDocument) => {
    const definition = definitions.get(fixtureDocument.documentType);
    if (!definition)
      throw new Error(`Unknown fixture document type ${fixtureDocument.documentType}.`);
    return fixtureDocument.cases.map((fixture) =>
      materializeFixture(definition, fixture, fixturePlan.baseAuthoredAt),
    );
  });
}

export function validateIndustryDocument(
  definition: IndustryDocumentDefinition,
  document: DocumentAst,
): IndustryDefinitionValidationResult {
  const errors: IndustryDefinitionValidationResult['errors'][number][] = [];
  const addError = (code: IndustryDefinitionErrorCode, path: string, message: string): void => {
    errors.push({ code, path, message });
  };
  if (document.documentType !== definition.documentType) {
    addError(
      'document-type-mismatch',
      '/documentType',
      `Expected ${definition.documentType}, received ${document.documentType}.`,
    );
  }
  if (!definition.statusLifecycle.includes(document.status)) {
    addError('status-not-allowed', '/status', `Status ${document.status} is not allowed.`);
  }
  if (document.status === 'amended' && document.addenda.length === 0) {
    addError('addendum-required', '/addenda', 'Amended documents require an append-only addendum.');
  }

  const sectionCounts = new Map<string, number>();
  for (const section of document.sections) {
    sectionCounts.set(section.sectionId, (sectionCounts.get(section.sectionId) ?? 0) + 1);
  }
  for (const [sectionId, count] of sectionCounts) {
    if (count > 1) {
      addError(
        'duplicate-section',
        `/sections/${sectionId}`,
        `Section ${sectionId} occurs ${count} times.`,
      );
    }
  }
  const allowedSections = new Map(
    [...definition.requiredSections, ...definition.optionalSections].map((section) => [
      section.sectionId,
      section,
    ]),
  );
  for (const section of document.sections) {
    if (!allowedSections.has(section.sectionId)) {
      addError(
        'unsupported-section',
        `/sections/${section.sectionId}`,
        `Section ${section.sectionId} is not defined.`,
      );
    }
  }
  for (const required of definition.requiredSections) {
    if (!sectionCounts.has(required.sectionId)) {
      addError(
        'required-section-missing',
        `/sections/${required.sectionId}`,
        `Required section ${required.sectionId} is missing.`,
      );
    }
  }
  for (const section of document.sections) {
    const requirement = allowedSections.get(section.sectionId);
    if (!requirement) continue;
    const fields = section.blocks.flatMap((block) =>
      block.type === 'field-list' ? block.fields : [],
    );
    for (const requiredField of requirement.requiredFields) {
      const matching = fields.filter((field) => field.label === requiredField.label);
      if (matching.length === 0) {
        addError(
          'required-field-missing',
          `/sections/${section.sectionId}/fields/${requiredField.fieldId}`,
          `Required field ${requiredField.label} is missing.`,
        );
        continue;
      }
      if (
        matching.some((field) => field.state !== 'populated' || field.value.trim().length === 0)
      ) {
        addError(
          'required-field-not-populated',
          `/sections/${section.sectionId}/fields/${requiredField.fieldId}`,
          `Required field ${requiredField.label} must be populated.`,
        );
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function buildIndustryCoverageMatrix(
  taxonomy: IndustryDocumentTaxonomy,
  definitionSet: IndustryDocumentDefinitionSet,
  fixturePlan: IndustryDocumentFixturePlan,
): IndustryCoverageMatrix {
  assertIndustryCatalogIntegrity(taxonomy, definitionSet, fixturePlan);
  const fixturesByType = new Map(
    fixturePlan.documents.map((fixtureDocument) => [
      fixtureDocument.documentType,
      fixtureDocument.cases,
    ]),
  );
  const rows: IndustryCoverageRow[] = definitionSet.definitions
    .flatMap((definition) =>
      definition.careSettings.map((careSetting) => {
        const fixtureCases = fixturesByType.get(definition.documentType) ?? [];
        return {
          careSetting,
          documentFamily: definition.family,
          documentType: definition.documentType,
          vendorProfile: null,
          actorRoles: [...definition.allowedAuthorRoles].sort(),
          mistakeTypes: unique(
            fixtureCases.flatMap((fixture) =>
              fixture.expectedErrorCodes.length > 0 ? fixture.expectedErrorCodes : ['none'],
            ),
          ),
          severities: ['contract-error', 'not-scored'] as const,
          correctionStates: ['amended', 'final'] as const,
          outputFormats: ['document-ast', 'pdf'] as const,
          fixtureCaseTypes: unique(
            fixtureCases.map((fixture) => fixture.caseType),
          ) as IndustryCoverageRow['fixtureCaseTypes'],
          mappings: {
            loinc: true as const,
            ccda: definition.ccdaTemplateMapping !== null,
            fhirR4: true as const,
          },
        };
      }),
    )
    .sort((left, right) =>
      `${left.careSetting}:${left.documentType}`.localeCompare(
        `${right.careSetting}:${right.documentType}`,
      ),
    );
  const representedFamilies = new Set(rows.map((row) => row.documentFamily));
  const gaps = [
    ...taxonomy.families
      .filter((family) => !representedFamilies.has(family.familyId))
      .map((family) => `full-definition-family:${family.familyId}`),
    ...definitionSet.definitions
      .filter((definition) => definition.ccdaTemplateMapping === null)
      .map((definition) => `mapping:c-cda-unmapped:${definition.documentType}`),
    'output-format:c-cda',
    'output-format:fhir-r4',
    'vendor-profile:industry-generic-not-yet-defined',
  ].sort();
  const documentsForPriority = (priority: IndustryPriority): string[] =>
    definitionSet.definitions
      .filter((definition) => definition.phase4Priority === priority)
      .map((definition) => definition.documentType)
      .sort();
  const priorityCoverage: IndustryCoverageMatrix['priorityCoverage'] = {
    'acute-inpatient-and-ed': documentsForPriority('acute-inpatient-and-ed'),
    'ambulatory-primary-care': documentsForPriority('ambulatory-primary-care'),
    'behavioral-health': documentsForPriority('behavioral-health'),
    'diagnostics-and-imaging': documentsForPriority('diagnostics-and-imaging'),
    rehabilitation: documentsForPriority('rehabilitation'),
    'surgery-and-procedure': documentsForPriority('surgery-and-procedure'),
  };
  const axes = {
    careSettings: unique(rows.map((row) => row.careSetting)),
    documentFamilies: unique(rows.map((row) => row.documentFamily)),
    documentTypes: unique(rows.map((row) => row.documentType)),
    vendorProfiles: [],
    actorRoles: unique(rows.flatMap((row) => row.actorRoles)),
    mistakeTypes: unique(rows.flatMap((row) => row.mistakeTypes)),
    severities: unique(rows.flatMap((row) => row.severities)),
    correctionStates: unique(rows.flatMap((row) => row.correctionStates)),
    outputFormats: unique(rows.flatMap((row) => row.outputFormats)),
  };
  return {
    schemaVersion: '1.0',
    matrixId: syntheticId('industry-coverage', {
      taxonomy: taxonomy.id,
      definitions: definitionSet,
    }),
    taxonomyId: taxonomy.id,
    definitionSetId: definitionSet.id,
    rowCount: rows.length,
    rows,
    axes,
    priorityCoverage,
    gaps,
  };
}

export function industryCoverageMarkdown(matrix: IndustryCoverageMatrix): string {
  const priorityRows = priorities
    .map(
      (priority) =>
        `| ${priority} | ${matrix.priorityCoverage[priority].length} | ${matrix.priorityCoverage[priority].join(', ')} |`,
    )
    .join('\n');
  return `# Industry document coverage\n\n**SYNTHETIC - NOT FOR CLINICAL USE**\n\n- Definitions: ${matrix.axes.documentTypes.length}\n- Taxonomy families represented: ${matrix.axes.documentFamilies.length}\n- Care settings: ${matrix.axes.careSettings.length}\n- Renderable formats: ${matrix.axes.outputFormats.join(', ')}\n- Vendor profiles: ${matrix.axes.vendorProfiles.length === 0 ? 'none (explicit gap)' : matrix.axes.vendorProfiles.join(', ')}\n\n| Phase 4 priority | Document types | Members |\n| --- | ---: | --- |\n${priorityRows}\n\n## Explicit gaps\n\n${matrix.gaps.map((gap) => `- ${gap}`).join('\n')}\n`;
}
