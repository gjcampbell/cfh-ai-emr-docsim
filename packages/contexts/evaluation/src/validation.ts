import type {
  BundleValidationSummary,
  CaseLedger,
  DocumentAst,
  ExpectedQaLedger,
  ScenarioVariant,
  VariantRecord,
} from '@synthetic-emr/contracts';
import type { PdfRenderResult } from '@synthetic-emr/provider-contracts';

export function validateVariant(
  ledger: CaseLedger,
  record: VariantRecord,
  documents: readonly DocumentAst[],
  qa: ExpectedQaLedger,
  variant: ScenarioVariant,
  renders: readonly PdfRenderResult[],
): BundleValidationSummary {
  const documentIds = new Set(documents.map((document) => document.documentId));
  const documentsById = new Map(documents.map((document) => [document.documentId, document]));
  const anchorsByDocument = new Map(
    documents.map((document) => [
      document.documentId,
      new Set([
        ...document.sections.flatMap((section) =>
          section.blocks.flatMap((block) =>
            block.type === 'field-list'
              ? block.fields.map((field) => field.evidenceAnchorId)
              : [block.evidenceAnchorId],
          ),
        ),
        ...document.addenda.map((addendum) => addendum.evidenceAnchorId),
      ]),
    ]),
  );
  const factIds = new Set(ledger.clinicalReality.map((fact) => fact.factId));
  const factsById = new Map(ledger.clinicalReality.map((fact) => [fact.factId, fact]));
  const encounterIds = new Set(ledger.encounters.map((encounter) => encounter.encounterId));
  const actorIds = new Set(ledger.staff.map((actor) => actor.actorId));
  const referentialValid =
    documents.length >= 4 &&
    documents.every(
      (document) =>
        document.patientId === ledger.patient.patientId &&
        document.episodeId === ledger.episode.episodeId &&
        encounterIds.has(document.encounterId) &&
        actorIds.has(document.authorId) &&
        document.sourceFactIds.every((factId) => factIds.has(factId)),
    ) &&
    qa.findings.every((finding) =>
      finding.evidence.every(
        (evidence) =>
          documentIds.has(evidence.documentId) &&
          anchorsByDocument.get(evidence.documentId)?.has(evidence.evidenceAnchorId) === true &&
          evidence.factIds.every(
            (factId) =>
              factIds.has(factId) &&
              documentsById.get(evidence.documentId)?.sourceFactIds.includes(factId) === true,
          ),
      ),
    ) &&
    record.corrections.every(
      (correction) =>
        correction.correctedFactIds.every((factId) => factIds.has(factId)) &&
        correction.supersedesDocumentIds.every((documentId) => documentIds.has(documentId)),
    );

  const temporalValid =
    record.mistakes.every(
      (mistake) =>
        Date.parse(mistake.introducedAt) <= Date.parse(record.actualRecordState.effectiveAt) &&
        (mistake.activePeriod.end === null ||
          Date.parse(mistake.activePeriod.end) >= Date.parse(mistake.activePeriod.start)),
    ) &&
    record.corrections.every(
      (correction) =>
        Date.parse(correction.occurredAt) <= Date.parse(record.actualRecordState.effectiveAt),
    ) &&
    ledger.actorKnowledge.every((snapshot) =>
      snapshot.knownFactIds.every((factId) => {
        const fact = factsById.get(factId);
        return (
          fact !== undefined && Date.parse(fact.occurrenceAt) <= Date.parse(snapshot.effectiveAt)
        );
      }),
    ) &&
    documents.every((document) =>
      document.sourceFactIds.every((factId) => {
        const fact = factsById.get(factId);
        return (
          fact !== undefined && Date.parse(fact.occurrenceAt) <= Date.parse(document.authoredAt)
        );
      }),
    );

  const comparisonSurfaces = record.actualRecordState.surfaces.filter(
    (surface) => surface.surface !== 'narrative-note',
  );
  const mutationPrecisionValid =
    variant === 'positive' || variant.startsWith('targeted-')
      ? record.mistakes.length ===
          qa.findings.filter((finding) => finding.disposition === 'finding').length &&
        record.mistakes.every((mistake) =>
          mistake.beforeFactIds.every((factId) =>
            comparisonSurfaces.every((surface) =>
              surface.facts.every((fact) => fact.factId !== factId),
            ),
          ),
        )
      : variant === 'base' || variant === 'matched-negative'
        ? record.mistakes.length === 0 &&
          ledger.expectedRecordState.surfaces.every((expectedSurface) => {
            const actualSurface = record.actualRecordState.surfaces.find(
              (surface) => surface.surface === expectedSurface.surface,
            );
            return (
              actualSurface !== undefined &&
              actualSurface.facts.map((fact) => fact.factId).join('|') ===
                expectedSurface.facts.map((fact) => fact.factId).join('|')
            );
          })
        : true;

  return {
    schemaValid: true,
    referentialValid,
    temporalValid,
    mutationPrecisionValid,
    renderValid:
      renders.length === documents.length &&
      renders.every(
        (render) =>
          render.pageCount >= 1 && render.requiredLabelsPresent && render.layoutWithinBounds,
      ),
  };
}

export function assertValidation(summary: BundleValidationSummary): void {
  const failures = Object.entries(summary)
    .filter(([, valid]) => !valid)
    .map(([name]) => name);
  if (failures.length) throw new Error(`Run bundle validation failed: ${failures.join(', ')}.`);
}

function normalizedVisibleText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\s*[-–—]\s*/g, '-')
    .trim()
    .toLowerCase();
}

function normalizedPdfText(value: string): string {
  return normalizedVisibleText(value.replace(/\b\d+\s*\/\s*\d+\b/g, ' '))
    .replaceAll('synthetic-not for clinical use', ' ')
    .replaceAll('synthetic-not for clinica', ' ')
    .replace(/\s+/g, ' ');
}

function requiredDocumentText(document: DocumentAst): string[] {
  return [
    document.title,
    document.documentId,
    ...document.sections.flatMap((section) => [
      section.heading,
      ...section.blocks.flatMap((block) => {
        switch (block.type) {
          case 'field-list':
            return block.fields.flatMap((field) => [field.label, field.value]).filter(Boolean);
          case 'narrative':
            return block.text.split(/(?<=[.!?;])\s+|:\s+/).filter(Boolean);
          case 'notice':
            return [block.text];
          case 'table':
            return [...block.columns, ...block.rows.flat()].filter(Boolean);
        }
      }),
    ]),
    ...document.addenda.flatMap((addendum) => [addendum.text, addendum.authoredAt]),
  ];
}

export function validatePdfDocumentAgreement(
  documents: readonly DocumentAst[],
  renders: readonly PdfRenderResult[],
): boolean {
  return (
    documents.length === renders.length &&
    documents.every((document, index) => {
      const extracted = renders[index]?.extractedText ?? '';
      const watermarkPresent = extracted.includes(document.watermark);
      const visible = normalizedPdfText(extracted);
      return (
        watermarkPresent &&
        requiredDocumentText(document).every((required) =>
          visible.includes(normalizedVisibleText(required)),
        )
      );
    })
  );
}
