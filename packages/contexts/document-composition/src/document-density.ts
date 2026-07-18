import type { DocumentAst } from '@synthetic-emr/contracts';

export interface DocumentDensityMetrics {
  readonly sourceFactCount: number;
  readonly sectionCount: number;
  readonly blockCount: number;
  readonly populatedFieldCount: number;
  readonly tableRowCount: number;
  readonly narrativeWordCount: number;
}

interface DocumentDensityRequirement {
  readonly sourceFactCount: number;
  readonly sectionCount: number;
  readonly populatedFieldCount: number;
  readonly tableRowCount: number;
  readonly narrativeWordCount: number;
}

const homeHealthRichnessV1: Readonly<Record<string, DocumentDensityRequirement>> = {
  'active-orders': {
    sourceFactCount: 15,
    sectionCount: 5,
    populatedFieldCount: 20,
    tableRowCount: 4,
    narrativeWordCount: 0,
  },
  'aide-visit-note': {
    sourceFactCount: 15,
    sectionCount: 8,
    populatedFieldCount: 20,
    tableRowCount: 2,
    narrativeWordCount: 0,
  },
  'allergy-profile': {
    sourceFactCount: 5,
    sectionCount: 3,
    populatedFieldCount: 9,
    tableRowCount: 4,
    narrativeWordCount: 0,
  },
  'discharge-summary': {
    sourceFactCount: 30,
    sectionCount: 10,
    populatedFieldCount: 25,
    tableRowCount: 11,
    narrativeWordCount: 0,
  },
  'idt-care-plan': {
    sourceFactCount: 35,
    sectionCount: 13,
    populatedFieldCount: 30,
    tableRowCount: 11,
    narrativeWordCount: 0,
  },
  'medical-social-work-note': {
    sourceFactCount: 8,
    sectionCount: 5,
    populatedFieldCount: 12,
    tableRowCount: 2,
    narrativeWordCount: 0,
  },
  'medication-profile': {
    sourceFactCount: 6,
    sectionCount: 3,
    populatedFieldCount: 10,
    tableRowCount: 4,
    narrativeWordCount: 0,
  },
  'oasis-e2-assessment': {
    sourceFactCount: 28,
    sectionCount: 10,
    populatedFieldCount: 28,
    tableRowCount: 0,
    narrativeWordCount: 0,
  },
  'plan-of-care': {
    sourceFactCount: 20,
    sectionCount: 6,
    populatedFieldCount: 15,
    tableRowCount: 3,
    narrativeWordCount: 0,
  },
  'prn-visit-note': {
    sourceFactCount: 22,
    sectionCount: 7,
    populatedFieldCount: 20,
    tableRowCount: 10,
    narrativeWordCount: 0,
  },
  recertification: {
    sourceFactCount: 30,
    sectionCount: 10,
    populatedFieldCount: 25,
    tableRowCount: 11,
    narrativeWordCount: 0,
  },
  'referral-intake': {
    sourceFactCount: 0,
    sectionCount: 2,
    populatedFieldCount: 13,
    tableRowCount: 0,
    narrativeWordCount: 0,
  },
  'rn-visit-note': {
    sourceFactCount: 40,
    sectionCount: 8,
    populatedFieldCount: 25,
    tableRowCount: 4,
    narrativeWordCount: 180,
  },
  'start-of-care-assessment': {
    sourceFactCount: 45,
    sectionCount: 15,
    populatedFieldCount: 35,
    tableRowCount: 10,
    narrativeWordCount: 0,
  },
  'therapy-visit-note': {
    sourceFactCount: 15,
    sectionCount: 7,
    populatedFieldCount: 18,
    tableRowCount: 6,
    narrativeWordCount: 0,
  },
  'visit-signature-log': {
    sourceFactCount: 10,
    sectionCount: 3,
    populatedFieldCount: 18,
    tableRowCount: 0,
    narrativeWordCount: 0,
  },
};

export function documentDensityMetrics(document: DocumentAst): DocumentDensityMetrics {
  const blocks = document.sections.flatMap((section) => section.blocks);
  return {
    sourceFactCount: new Set(document.sourceFactIds).size,
    sectionCount: document.sections.length,
    blockCount: blocks.length,
    populatedFieldCount: blocks
      .filter((block) => block.type === 'field-list')
      .flatMap((block) => block.fields)
      .filter((field) => field.state === 'populated').length,
    tableRowCount: blocks
      .filter((block) => block.type === 'table')
      .reduce((count, block) => count + block.rows.length, 0),
    narrativeWordCount: blocks
      .filter((block) => block.type === 'narrative')
      .reduce((count, block) => count + block.text.trim().split(/\s+/).length, 0),
  };
}

export function assertHomeHealthRichnessV1(document: DocumentAst): void {
  const requirement = homeHealthRichnessV1[document.documentType];
  if (!requirement) return;
  const metrics = documentDensityMetrics(document);
  const errors = (Object.keys(requirement) as (keyof DocumentDensityRequirement)[])
    .filter((key) => metrics[key] < requirement[key])
    .map((key) => `${key} ${metrics[key]} is below ${requirement[key]}`);
  if (errors.length > 0) {
    throw new Error(
      `${document.documentType} failed home-health-richness-v1: ${errors.join('; ')}.`,
    );
  }
}

export function assertPostAcuteProfileV1(document: DocumentAst): void {
  const metrics = documentDensityMetrics(document);
  const isReferral = document.documentType === 'referral-intake';
  const requirements = isReferral
    ? { sectionCount: 2, populatedFieldCount: 13, sourceFactCount: 0 }
    : { sectionCount: 3, populatedFieldCount: 10, sourceFactCount: 2 };
  const errors = (Object.keys(requirements) as (keyof typeof requirements)[])
    .filter((key) => metrics[key] < requirements[key])
    .map((key) => `${key} ${metrics[key]} is below ${requirements[key]}`);
  if (errors.length > 0) {
    throw new Error(`${document.documentType} failed post-acute-profile-v1: ${errors.join('; ')}.`);
  }
}
