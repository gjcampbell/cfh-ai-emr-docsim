export type JsonPrimitive = boolean | number | string | null;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue | undefined;
}

export interface ScenarioSpecification {
  scenarioId: string;
  seed: number;
  patient: {
    archetype: string;
    ageRange: number[];
    complexity: string;
    sexAtBirth?: string;
    clinicalDefinition?: ClinicalArchetypeDefinition;
  };
  episode: {
    program: string;
    durationDays?: number;
  };
  documents: {
    include: string[];
    occurrences?: JsonValue;
    vendorProfile?: string;
  };
  mistakes: Array<{ targetRule: string }>;
  sourceProfile?: {
    profileId: string;
    revision: number;
    profileContentHash: string;
    name: string;
    description: string;
  };
}

export interface PublishedBundleLocator {
  readonly runId: string;
}

export interface GenerationRun {
  readonly campaignId: string;
  readonly completedAt?: string;
  readonly generationRunRecordId: string;
  readonly lastError?: { readonly message: string };
  readonly publishedBundles: readonly PublishedBundleLocator[];
  readonly requestedAt: string;
  readonly scenarioContentHash: string;
  readonly scenarioId: string;
  readonly status: string;
}

export interface Campaign {
  readonly campaignId: string;
  readonly scenarios: ReadonlyArray<{
    readonly scenarioId: string;
    readonly scenario: ScenarioSpecification;
  }>;
}

export interface TargetedVariantRequest {
  readonly baseRunId: string;
  readonly comparisonDocumentId?: string;
  readonly explanation: string;
  readonly name: string;
  readonly triggerDocumentId?: string;
  readonly variantId: string;
}

export interface BundleManifest {
  readonly artifacts: ReadonlyArray<{
    readonly artifactId: string;
    readonly artifactType: string;
  }>;
  readonly runId: string;
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly variant: string;
}

export interface ArtifactEnvelope<T> {
  readonly configurationHash: string;
  readonly data: T;
  readonly producerVersion: string;
}

export interface DocumentFormat {
  readonly artifactId: string;
  readonly artifactType: string;
  readonly contentType: string;
  readonly pageNumber?: number;
}

export interface BrowserDocument {
  readonly canonicalOccurrenceAt: string;
  readonly documentId: string;
  readonly documentType: string;
  readonly eventType?: string;
  readonly formats: readonly DocumentFormat[];
  readonly occurrenceId?: string;
  readonly occurrenceSequence?: number;
  readonly title: string;
}

export interface DocumentIndex {
  readonly documents: readonly BrowserDocument[];
}

export interface ExpectedFinding {
  readonly disposition: string;
  readonly ruleId: string;
  readonly severity: string;
  readonly summary: string;
}

export interface ExpectedQaLedger {
  readonly findings: readonly ExpectedFinding[];
}

export interface BrowserBundle {
  readonly base: string;
  readonly configurationHash: string;
  readonly documents: Readonly<Record<string, BrowserDocument>>;
  readonly expectedQa: ExpectedQaLedger | null;
  readonly generationRunRecordId: string;
  readonly manifest: BundleManifest;
  readonly producerVersion: string;
}

export interface LoadedBundleRecord {
  readonly bundle: BrowserBundle;
  readonly run: GenerationRun;
  readonly scenario: ScenarioSpecification | undefined;
}

export interface LibraryEntry {
  readonly documentTypes: readonly string[];
  readonly key: string;
  readonly profileName: string;
  readonly run: GenerationRun;
  readonly scenario: ScenarioSpecification | undefined;
  readonly variants: Readonly<Record<string, BrowserBundle>>;
}

export interface PatientProfile {
  readonly profileId: string;
  readonly name: string;
  readonly description: string;
  readonly clinicalModel: string;
  readonly ageRange: readonly number[];
  readonly complexity: string;
  readonly clinicalDefinition?: ClinicalArchetypeDefinition;
  readonly profileContentHash: string;
  readonly revision: number;
}

export interface ClinicalArchetypeDefinition {
  readonly program: string;
  readonly sexAtBirth: string;
  readonly ageRange: readonly number[];
  readonly complexity: string;
  readonly episodeDurationDays: number;
  readonly documentTypes: readonly string[];
  readonly [key: string]: JsonValue;
}

export interface VendorProfile {
  readonly allowedUse: string;
  readonly fidelityLevel: string;
  readonly id: string;
  readonly product: string;
  readonly publicationStatus: string;
  readonly restrictions: readonly string[];
  readonly syntheticPreviewTheme: string;
}

export interface JsonSchema {
  readonly $id?: string;
  readonly $ref?: string;
  readonly const?: JsonValue;
  readonly default?: JsonValue;
  readonly description?: string;
  readonly enum?: readonly JsonPrimitive[];
  readonly format?: string;
  readonly items?: JsonSchema;
  readonly maximum?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly oneOf?: readonly JsonSchema[];
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly type?: string;
}

export interface StatusMessage {
  readonly kind?: 'error' | 'success';
  readonly text: string;
}

const legacyVariantOrder = [
  'positive',
  'matched-negative',
  'repaired',
  'incomplete-packet',
  'historical-distractor',
  'source-authority',
] as const;

export const variantDefinitions: Readonly<Record<string, string>> = {
  positive:
    'Contains controlled documentation defects that the expected QA ledger identifies as findings.',
  'matched-negative':
    'Clean comparison packet derived from the same case and seed, with the controlled defects absent.',
  repaired: 'The controlled defects are corrected through explicit correction or addendum events.',
  'incomplete-packet':
    'Authoritative comparison documents are intentionally unavailable, so QA should report insufficient evidence.',
  'historical-distractor':
    'Similar historical facts remain in the chart as distractors without creating a current actionable defect.',
  'source-authority':
    'Authoritative sources intentionally conflict, so QA should identify the ambiguity for review.',
};

export const ruleDefinitions: Readonly<Record<string, string>> = {
  'ALL-001': 'Allergy status omitted from the comparison profile.',
  'DIS-001': 'An unresolved goal is omitted from the discharge summary.',
  'IDT-001': 'A discipline concern is omitted from the IDT plan.',
  'MED-001': 'An active medication is omitted from the medication profile.',
  'ORD-001': 'A documented treatment lacks an active order.',
  'POC-001': 'A new symptom is omitted from the plan of care.',
  'SIG-001': 'Visit authentication is omitted.',
  'TMP-001': 'Required recertification is not timely.',
};

export const ruleTargetDocuments: Readonly<Record<string, readonly string[]>> = {
  'ALL-001': ['allergy-profile'],
  'DIS-001': ['discharge-summary'],
  'IDT-001': ['idt-care-plan'],
  'MED-001': ['medication-profile'],
  'ORD-001': ['active-orders'],
  'POC-001': ['plan-of-care'],
  'SIG-001': ['visit-signature-log'],
  'TMP-001': ['recertification'],
};

interface RuleDocumentPair {
  readonly triggerDocumentType: string;
  readonly comparisonDocumentType: string;
}

export const ruleDocumentPairs: Readonly<Record<string, RuleDocumentPair>> = {
  'ALL-001': {
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'allergy-profile',
  },
  'DIS-001': {
    triggerDocumentType: 'plan-of-care',
    comparisonDocumentType: 'discharge-summary',
  },
  'IDT-001': {
    triggerDocumentType: 'medical-social-work-note',
    comparisonDocumentType: 'idt-care-plan',
  },
  'MED-001': {
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'medication-profile',
  },
  'ORD-001': {
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'active-orders',
  },
  'POC-001': {
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'plan-of-care',
  },
  'SIG-001': {
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'visit-signature-log',
  },
  'TMP-001': {
    triggerDocumentType: 'start-of-care-assessment',
    comparisonDocumentType: 'recertification',
  },
};

export interface TargetedVariantDocumentPair {
  readonly comparisonDocumentId: string;
  readonly relatedDocument: BrowserDocument;
  readonly ruleId: string;
  readonly triggerDocumentId: string;
}

export function targetedVariantDocumentPairs(
  selectedDocument: BrowserDocument,
  documents: readonly BrowserDocument[],
): TargetedVariantDocumentPair[] {
  return documents.flatMap((relatedDocument) => {
    if (relatedDocument.documentId === selectedDocument.documentId) return [];
    const match = Object.entries(ruleDocumentPairs).find(([, pair]) => {
      const selectedIsTrigger =
        selectedDocument.documentType === pair.triggerDocumentType &&
        relatedDocument.documentType === pair.comparisonDocumentType;
      const selectedIsComparison =
        selectedDocument.documentType === pair.comparisonDocumentType &&
        relatedDocument.documentType === pair.triggerDocumentType;
      return selectedIsTrigger || selectedIsComparison;
    });
    if (!match) return [];
    const [ruleId, pair] = match;
    const selectedIsTrigger = selectedDocument.documentType === pair.triggerDocumentType;
    return [
      {
        ruleId,
        relatedDocument,
        triggerDocumentId: selectedIsTrigger
          ? selectedDocument.documentId
          : relatedDocument.documentId,
        comparisonDocumentId: selectedIsTrigger
          ? relatedDocument.documentId
          : selectedDocument.documentId,
      },
    ];
  });
}

const formatLabels: Readonly<Record<string, string>> = {
  pdf: 'Rendered PDF',
  'document-ast': 'Canonical document JSON',
  'vendor-document-presentation': 'Presentation model JSON',
  'fhir-r4-document-bundle': 'FHIR R4 document JSON',
  'ccda-document-export': 'C-CDA model JSON',
  'ccda-xml': 'C-CDA XML',
  'image-only-pdf': 'Image-only PDF',
  'page-image-png': 'Native page image',
  'overlay-image-png': 'Text-overlay page image',
  'degraded-image-jpeg': 'Scanner-degraded page image',
};

export function label(value: string): string {
  return value
    .replace(/\.pdf$/, '')
    .split('--')
    .map((part) => {
      const words = part.replaceAll('-', ' ').split(' ');
      return words
        .map((word, index) =>
          word.toLowerCase() === 'rn'
            ? 'RN'
            : index === 0
              ? word.charAt(0).toUpperCase() + word.slice(1)
              : word,
        )
        .join(' ');
    })
    .join(' · ');
}

export function dateTime(value: string | undefined): string {
  if (!value) return 'Not completed';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function dateOnly(value: string | undefined): string {
  if (!value) return 'Not completed';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
}

export function orderedVariants(entry: LibraryEntry): string[] {
  return Object.keys(entry.variants).sort((left, right) => {
    if (left === 'base') return -1;
    if (right === 'base') return 1;
    if (left.startsWith('targeted-') && !right.startsWith('targeted-')) return -1;
    if (right.startsWith('targeted-') && !left.startsWith('targeted-')) return 1;
    return (
      legacyVariantOrder.indexOf(left as (typeof legacyVariantOrder)[number]) -
        legacyVariantOrder.indexOf(right as (typeof legacyVariantOrder)[number]) ||
      left.localeCompare(right)
    );
  });
}

export function orderedDocuments(bundle: BrowserBundle): BrowserDocument[] {
  return Object.values(bundle.documents).sort(
    (left, right) =>
      Date.parse(left.canonicalOccurrenceAt) - Date.parse(right.canonicalOccurrenceAt) ||
      (left.occurrenceSequence ?? 0) - (right.occurrenceSequence ?? 0) ||
      left.title.localeCompare(right.title),
  );
}

export function preferredDocumentFormat(
  document: BrowserDocument,
  artifactType: string,
): DocumentFormat | undefined {
  return (
    document.formats.find((format) => format.artifactType === artifactType) ??
    document.formats.find((format) => format.artifactType === 'pdf') ??
    document.formats[0]
  );
}

export function variantName(bundle: BrowserBundle, variant: string): string {
  return variant === 'base'
    ? 'Base documents'
    : (bundle.manifest.targetedVariantRequest?.name ?? label(variant));
}

export function variantExplanation(bundle: BrowserBundle, variant: string): string {
  if (variant === 'base') {
    return 'Immutable valid documents. No targeted documentation failures are applied.';
  }
  return (
    bundle.manifest.targetedVariantRequest?.explanation ??
    variantDefinitions[variant] ??
    'Immutable targeted variant derived from the valid base documents.'
  );
}

export function formatLabel(format: DocumentFormat): string {
  return `${formatLabels[format.artifactType] ?? label(format.artifactType)}${format.pageNumber ? ` · page ${format.pageNumber}` : ''}`;
}

export function expectedIssues(bundle: BrowserBundle): ExpectedFinding[] {
  return (bundle.expectedQa?.findings ?? []).filter(
    (finding) => finding.disposition !== 'no-finding',
  );
}

export function buildDocumentLibrary(records: readonly LoadedBundleRecord[]): LibraryEntry[] {
  const defaultGroupKey = (record: LoadedBundleRecord): string =>
    `${record.run.scenarioContentHash}|${record.bundle.producerVersion}|${record.bundle.configurationHash}`;
  const baseGroups = new Map(
    records
      .filter((record) => record.bundle.manifest.variant === 'base')
      .map((record) => [record.bundle.manifest.runId, defaultGroupKey(record)]),
  );
  const grouped = new Map<
    string,
    Omit<LibraryEntry, 'documentTypes'> & { readonly documentTypes: Set<string> }
  >();
  const sorted = [...records].sort((left, right) =>
    left.bundle.manifest.variant === 'base' ? -1 : right.bundle.manifest.variant === 'base' ? 1 : 0,
  );
  for (const record of sorted) {
    const { bundle, run, scenario } = record;
    const targeted = bundle.manifest.targetedVariantRequest;
    const groupKey = targeted
      ? (baseGroups.get(targeted.baseRunId) ?? defaultGroupKey(record))
      : defaultGroupKey(record);
    let entry = grouped.get(groupKey);
    if (!entry) {
      entry = {
        key: groupKey,
        run,
        profileName: scenario ? label(scenario.patient.archetype) : 'Unknown patient profile',
        scenario,
        variants: {},
        documentTypes: new Set<string>(),
      };
      grouped.set(groupKey, entry);
    }
    const documents: Record<string, BrowserDocument> = {};
    for (const document of Object.values(bundle.documents)) {
      documents[document.documentId] = document;
      entry.documentTypes.add(document.documentType);
    }
    (entry.variants as Record<string, BrowserBundle>)[bundle.manifest.variant] = {
      ...bundle,
      documents,
    };
  }
  return [...grouped.values()]
    .map((entry) => ({
      ...entry,
      documentTypes: [...entry.documentTypes].sort(),
    }))
    .sort(
      (left, right) =>
        right.run.requestedAt.localeCompare(left.run.requestedAt) ||
        right.run.generationRunRecordId.localeCompare(left.run.generationRunRecordId),
    );
}

export function vendorProfileAvailable(profile: VendorProfile): boolean {
  return (
    profile.publicationStatus === 'published-generic' ||
    profile.publicationStatus === 'published' ||
    (profile.fidelityLevel === 'vendor-inspired' &&
      (profile.publicationStatus === 'candidate-public-evidence' ||
        profile.publicationStatus === 'candidate-authorized-evidence') &&
      profile.allowedUse === 'synthetic-test-artifacts-only')
  );
}

export function friendlyRunError(error: GenerationRun['lastError']): string {
  if (!error) return '';
  if (error.message === 'A different bundle is already published for this scoped run identifier.') {
    return 'An older pipeline build produced different bytes for an immutable bundle identity. The published documents were preserved; current generations use a new pipeline identity.';
  }
  return error.message;
}
