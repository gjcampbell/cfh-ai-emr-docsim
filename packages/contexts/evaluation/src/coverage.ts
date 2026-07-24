import type {
  InitialDocumentType,
  ScenarioSpecification,
  ScenarioVariant,
  StaffRole,
  TargetRuleId,
  VendorProfile,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

const targetDocumentTypes: readonly InitialDocumentType[] = [
  'active-orders',
  'aide-visit-note',
  'allergy-profile',
  'bereavement-plan',
  'chaplain-note',
  'death-visit-summary',
  'discharge-summary',
  'hope-assessment',
  'idg-note',
  'idt-care-plan',
  'medical-social-work-note',
  'medication-profile',
  'oasis-e2-assessment',
  'plan-of-care',
  'prn-visit-note',
  'recertification',
  'referral-intake',
  'rn-visit-note',
  'start-of-care-assessment',
  'therapy-visit-note',
  'visit-signature-log',
];
const targetRules: readonly TargetRuleId[] = [
  'ALL-001',
  'DIS-001',
  'IDT-001',
  'MED-001',
  'ORD-001',
  'POC-001',
  'SIG-001',
  'TMP-001',
];

export interface ScenarioCoverageRow {
  readonly scenarioId: string;
  readonly program: ScenarioSpecification['episode']['program'];
  readonly archetype: ScenarioSpecification['patient']['archetype'];
  readonly documentTypes: readonly InitialDocumentType[];
  readonly actorRoles: readonly StaffRole[];
  readonly ruleIds: readonly TargetRuleId[];
  readonly variants: readonly ScenarioVariant[];
  readonly outputFormats: readonly string[];
  readonly vendorProfile: string;
  readonly clinicalReviewStatus: 'pending-human-review';
  readonly automatedVisualGate: 'required';
}

export interface CoverageReport {
  readonly reportId: string;
  readonly schemaVersion: '1.0';
  readonly dataClassification: 'synthetic';
  readonly scenarioCount: number;
  readonly rows: readonly ScenarioCoverageRow[];
  readonly axes: {
    readonly programs: readonly string[];
    readonly archetypes: readonly string[];
    readonly documentTypes: readonly string[];
    readonly actorRoles: readonly string[];
    readonly ruleIds: readonly string[];
    readonly variants: readonly string[];
    readonly outputFormats: readonly string[];
    readonly vendorProfiles: readonly string[];
  };
  readonly availableVendorProfiles: readonly string[];
  readonly gaps: readonly string[];
  readonly releaseGates: {
    readonly clinicalReview: 'blocked-pending-human-review';
    readonly visualReview: 'blocked-pending-phase2-golden-approval';
    readonly automatedContractValidation: 'passed';
    readonly vendorProfileLegalReview: 'blocked-pending-independent-legal-review' | 'not-required';
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

export function buildCoverageReport(
  scenarios: readonly ScenarioSpecification[],
  vendorProfiles: readonly VendorProfile[] = [],
): CoverageReport {
  const rows: ScenarioCoverageRow[] = scenarios
    .map((scenario) => ({
      scenarioId: scenario.scenarioId,
      program: scenario.episode.program,
      archetype: scenario.patient.archetype,
      documentTypes: [...scenario.documents.include].sort(),
      actorRoles: [...new Set(scenario.staff.map((actor) => actor.role))].sort(),
      ruleIds: [...new Set(scenario.mistakes.map((mistake) => mistake.targetRule))].sort(),
      variants: [...scenario.variants].sort(),
      outputFormats: [...scenario.outputs.formats].sort(),
      vendorProfile: scenario.documents.vendorProfile,
      clinicalReviewStatus: 'pending-human-review' as const,
      automatedVisualGate: 'required' as const,
    }))
    .sort((left, right) => left.scenarioId.localeCompare(right.scenarioId));
  const axes = {
    programs: unique(rows.map((row) => row.program)),
    archetypes: unique(rows.map((row) => row.archetype)),
    documentTypes: unique(rows.flatMap((row) => row.documentTypes)),
    actorRoles: unique(rows.flatMap((row) => row.actorRoles)),
    ruleIds: unique(rows.flatMap((row) => row.ruleIds)),
    variants: unique(rows.flatMap((row) => row.variants)),
    outputFormats: unique(rows.flatMap((row) => row.outputFormats)),
    vendorProfiles: unique(rows.map((row) => row.vendorProfile)),
  };
  const gaps = [
    ...targetDocumentTypes
      .filter((documentType) => !axes.documentTypes.includes(documentType))
      .map((documentType) => `document-type:${documentType}`),
    ...targetRules
      .filter((ruleId) => !axes.ruleIds.includes(ruleId))
      .map((ruleId) => `rule-family:${ruleId}`),
  ];
  if (!axes.outputFormats.includes('fhir-r4')) gaps.push('output-format:fhir-r4');
  if (!axes.outputFormats.includes('c-cda')) gaps.push('output-format:c-cda');
  if (!axes.outputFormats.includes('page-images')) gaps.push('output-format:page-images');
  if (!axes.outputFormats.includes('scanner-artifacts'))
    gaps.push('output-format:scanner-artifacts');
  if (!axes.outputFormats.includes('dicom')) gaps.push('output-format:dicom');
  const availableVendorProfiles = unique(vendorProfiles.map((profile) => profile.id));
  if (vendorProfiles.filter((profile) => profile.fidelityLevel === 'vendor-inspired').length < 2)
    gaps.push('vendor-profile:evidence-backed-profiles-2-required');
  const candidateProfiles = vendorProfiles.filter(
    (profile) =>
      profile.publicationStatus === 'candidate-public-evidence' ||
      profile.publicationStatus === 'candidate-authorized-evidence',
  );
  if (candidateProfiles.length) gaps.push('human-review:vendor-profile-legal-candidates');
  gaps.push('human-review:clinical-phase2-goldens', 'human-review:visual-phase2-goldens');

  return {
    reportId: syntheticId('coverage-report', { rows, availableVendorProfiles }),
    schemaVersion: '1.0',
    dataClassification: 'synthetic',
    scenarioCount: rows.length,
    rows,
    axes,
    availableVendorProfiles,
    gaps: gaps.sort(),
    releaseGates: {
      clinicalReview: 'blocked-pending-human-review',
      visualReview: 'blocked-pending-phase2-golden-approval',
      automatedContractValidation: 'passed',
      vendorProfileLegalReview:
        candidateProfiles.length > 0 ? 'blocked-pending-independent-legal-review' : 'not-required',
    },
  };
}

export function coverageMarkdown(report: CoverageReport): string {
  const rows = report.rows
    .map(
      (row) =>
        `| ${row.scenarioId} | ${row.program} | ${row.archetype} | ${row.documentTypes.length} | ${row.ruleIds.length} |`,
    )
    .join('\n');
  return `# Synthetic EMR coverage\n\n**SYNTHETIC - NOT FOR CLINICAL USE**\n\n- Scenarios: ${report.scenarioCount}\n- Programs: ${report.axes.programs.join(', ')}\n- Archetypes: ${report.axes.archetypes.length}\n- Document types: ${report.axes.documentTypes.length}/${targetDocumentTypes.length}\n- QA rule families: ${report.axes.ruleIds.length}/${targetRules.length}\n- Available vendor profiles: ${report.availableVendorProfiles.join(', ') || 'none'}\n- Clinical review gate: ${report.releaseGates.clinicalReview}\n- Visual review gate: ${report.releaseGates.visualReview}\n- Vendor-profile legal review: ${report.releaseGates.vendorProfileLegalReview}\n\n| Scenario | Program | Archetype | Documents | Rules |\n| --- | --- | --- | ---: | ---: |\n${rows}\n\n## Explicit gaps\n\n${report.gaps.map((gap) => `- ${gap}`).join('\n')}\n`;
}
