import type {
  AssessmentDomain,
  CaseLedger,
  CompiledScenarioPlan,
  DocumentAddendum,
  DocumentAst,
  DocumentBlock,
  DocumentSection,
  IndustryDocumentDefinition,
  InitialDocumentType,
  RecordFact,
  RecordSurface,
  ScenarioVariant,
  VariantRecord,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

import { assertHomeHealthRichnessV1, assertPostAcuteProfileV1 } from './document-density.js';
import { NarrativeRealizer, type NarrativeContract } from './narrative-realizer.js';

const titles: Record<InitialDocumentType, string> = {
  'active-orders': 'Active Orders',
  'aide-visit-note': 'Home Health Aide Visit Note',
  'allergy-profile': 'Allergy Profile',
  'ambulatory-consult-note': 'Ambulatory Consult Note',
  'ambulatory-progress-note': 'Ambulatory Progress Note',
  'bereavement-plan': 'Bereavement Plan',
  'chaplain-note': 'Chaplain Visit Note',
  'death-visit-summary': 'Death Visit Summary',
  'discharge-summary': 'Discharge Summary',
  'diagnostic-imaging-report': 'Diagnostic Imaging Report',
  'emergency-department-note': 'Emergency Department Note',
  'hope-assessment': 'HOPE Assessment - Controlled Summary',
  'idg-note': 'Interdisciplinary Group Note',
  'idt-care-plan': 'Interdisciplinary Team Care Plan',
  'inpatient-admission-history-physical': 'Inpatient Admission History and Physical',
  'inpatient-progress-note': 'Inpatient Progress Note',
  'laboratory-report': 'Laboratory Report',
  'medical-social-work-note': 'Medical Social Work Note',
  'mental-health-progress-note': 'Mental Health Progress Note',
  'medication-profile': 'Medication Profile',
  'oasis-e2-assessment': 'OASIS-E2 Assessment - Controlled Summary',
  'plan-of-care': 'Plan of Care',
  'physical-therapy-evaluation': 'Physical Therapy Evaluation',
  'physical-therapy-progress-note': 'Physical Therapy Progress Note',
  'prn-visit-note': 'PRN Visit Note',
  'procedure-note': 'Procedure Note',
  'psychiatry-initial-evaluation': 'Psychiatry Initial Evaluation',
  recertification: 'Recertification',
  'referral-intake': 'Referral and Intake',
  'rn-visit-note': 'Registered Nurse Visit Note',
  'start-of-care-assessment': 'Start of Care Assessment',
  'therapy-visit-note': 'Physical Therapy Visit Note',
  'operative-note': 'Operative Note',
  'visit-signature-log': 'Visit Signature Log',
};

const surfaceByDocument: Partial<Record<InitialDocumentType, RecordSurface>> = {
  'active-orders': 'active-orders',
  'allergy-profile': 'allergy-profile',
  'ambulatory-consult-note': 'clinical-document',
  'ambulatory-progress-note': 'clinical-document',
  'start-of-care-assessment': 'comprehensive-assessment',
  'oasis-e2-assessment': 'comprehensive-assessment',
  'discharge-summary': 'discharge-summary',
  'diagnostic-imaging-report': 'clinical-document',
  'emergency-department-note': 'clinical-document',
  'idt-care-plan': 'idt-care-plan',
  'inpatient-admission-history-physical': 'clinical-document',
  'inpatient-progress-note': 'clinical-document',
  'laboratory-report': 'clinical-document',
  'medication-profile': 'medication-profile',
  'mental-health-progress-note': 'clinical-document',
  'plan-of-care': 'care-plan',
  'physical-therapy-evaluation': 'clinical-document',
  'physical-therapy-progress-note': 'clinical-document',
  'procedure-note': 'clinical-document',
  'psychiatry-initial-evaluation': 'clinical-document',
  recertification: 'recertification',
  'rn-visit-note': 'narrative-note',
  'operative-note': 'clinical-document',
  'visit-signature-log': 'visit-signature-log',
};

function industrySections(
  definition: IndustryDocumentDefinition,
  facts: readonly RecordFact[],
  occurrenceId: string,
): DocumentSection[] {
  const sectionFacts = facts.filter(
    (fact) =>
      fact.value.kind === 'clinical-document-section' &&
      fact.value.documentType === definition.documentType &&
      (fact.value.occurrenceId === null || fact.value.occurrenceId === occurrenceId),
  );
  return [...definition.requiredSections, ...definition.optionalSections].flatMap((requirement) => {
    const fact = sectionFacts.find(
      (candidate) =>
        candidate.value.kind === 'clinical-document-section' &&
        candidate.value.sectionId === requirement.sectionId,
    );
    if (!fact || fact.value.kind !== 'clinical-document-section') {
      if (definition.requiredSections.some((item) => item.sectionId === requirement.sectionId)) {
        throw new Error(
          `${definition.documentType} is missing controlled ledger section ${requirement.sectionId}.`,
        );
      }
      return [];
    }
    const values = new Map(fact.value.fields.map((field) => [field.fieldId, field.value]));
    const fields = [...requirement.requiredFields, ...requirement.optionalFields].flatMap(
      (field) => {
        const value = values.get(field.fieldId);
        if (!value) {
          if (requirement.requiredFields.some((item) => item.fieldId === field.fieldId)) {
            throw new Error(
              `${definition.documentType}/${requirement.sectionId} is missing controlled ledger field ${field.fieldId}.`,
            );
          }
          return [];
        }
        return [
          {
            label: field.label,
            value,
            state: 'populated' as const,
            evidenceAnchorId: `anchor-${definition.documentType}-${requirement.sectionId}-${field.fieldId}`,
            sourceFactIds: [fact.factId],
          },
        ];
      },
    );
    return [
      {
        sectionId: requirement.sectionId,
        heading: requirement.title,
        blocks: [{ type: 'field-list' as const, fields }],
      },
    ];
  });
}

function docId(
  scenarioId: string,
  variant: ScenarioVariant,
  documentType: InitialDocumentType,
  occurrenceId: string,
): string {
  return syntheticId('document', {
    scenarioId,
    variant,
    documentType,
    ...(occurrenceId === 'default' ? {} : { occurrenceId }),
  });
}

function comparisonAnchor(documentType: InitialDocumentType): string {
  return `anchor-${documentType}-${documentType === 'rn-visit-note' ? 'trigger' : 'comparison'}`;
}

function triggerAnchor(documentType: InitialDocumentType): string {
  return `anchor-${documentType}-trigger`;
}

function qualityTriggerFacts(
  ledger: CaseLedger,
  documentType: InitialDocumentType,
  cutoff: string,
): RecordFact[] {
  const rulesByDocument: Partial<Record<InitialDocumentType, readonly string[]>> = {
    'medical-social-work-note': ['IDT-001'],
    'plan-of-care': ['DIS-001'],
    'rn-visit-note': ['ALL-001', 'SIG-001'],
    'start-of-care-assessment': ['TMP-001'],
  };
  const rules = rulesByDocument[documentType] ?? [];
  return ledger.clinicalReality.filter(
    (fact) =>
      fact.value.kind === 'quality-obligation' &&
      rules.includes(fact.value.ruleId) &&
      Date.parse(fact.occurrenceAt) <= Date.parse(cutoff),
  );
}

function qualityTriggerSection(
  documentType: InitialDocumentType,
  facts: readonly RecordFact[],
): DocumentSection {
  return {
    sectionId: `${documentType}-controlled-source-evidence`,
    heading: 'Controlled Source Evidence',
    blocks: facts.map((fact) => {
      if (fact.value.kind !== 'quality-obligation') {
        throw new Error('Quality trigger section received a non-quality fact.');
      }
      return {
        type: 'narrative' as const,
        text: fact.value.triggerStatement,
        evidenceAnchorId: triggerAnchor(documentType),
        sourceFactIds: [fact.factId],
      };
    }),
  };
}

function formatFact(fact: RecordFact): readonly string[] {
  switch (fact.value.kind) {
    case 'clinical-document-section':
      return [
        humanize(fact.value.documentType),
        humanize(fact.value.sectionId),
        fact.value.fields.map((field) => field.value).join(' '),
      ];
    case 'assessment-finding':
      return [
        fact.value.label,
        assessmentResponseText(fact),
        humanize(fact.value.clinicalSignificance),
      ];
    case 'medication':
      return [
        fact.value.name,
        `${fact.value.dose.value} ${fact.value.dose.unit}`,
        fact.value.route,
        humanize(fact.value.frequency),
        humanize(fact.value.reason),
        'Active',
      ];
    case 'order':
      return [
        fact.value.display ?? humanize(fact.value.treatment),
        fact.value.flowRate
          ? `${fact.value.flowRate.value} ${fact.value.flowRate.unit}`
          : (fact.value.instructions ?? 'Not applicable'),
        humanize(fact.value.indication),
        fact.value.effectiveStart,
        'Active',
      ];
    case 'care-plan-problem':
      return [
        fact.value.problemDisplay ?? humanize(fact.value.problem),
        fact.value.goalDisplay ?? humanize(fact.value.goal),
        fact.value.interventionDisplay ?? humanize(fact.value.intervention),
        'Active',
      ];
    case 'intervention':
      return ['Oxygen intervention', `${fact.value.flowRate.value} ${fact.value.flowRate.unit}`];
    case 'symptom':
      return ['Dyspnea', fact.value.severity, fact.value.observedAt];
    case 'quality-obligation':
      return [fact.value.expectedRecordStatement, 'Recorded'];
  }
}

function humanize(value: string): string {
  const text = value.replaceAll('-', ' ');
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

function assessmentResponseText(fact: RecordFact): string {
  if (fact.value.kind !== 'assessment-finding') {
    throw new Error('Assessment response formatter received a non-assessment fact.');
  }
  return fact.value.response.kind === 'coded'
    ? fact.value.response.display
    : `${fact.value.response.quantity.value} ${fact.value.response.quantity.unit}`;
}

function approvedNarrativeStatements(facts: readonly RecordFact[]): string[] {
  const statements: string[] = [];
  const medication = facts.find((fact) => fact.value.kind === 'medication');
  const symptom = facts.find((fact) => fact.value.kind === 'symptom');
  const intervention = facts.find((fact) => fact.value.kind === 'intervention');
  if (medication?.value.kind === 'medication') {
    statements.push(
      `Medication reconciliation includes ${medication.value.name} ${medication.value.dose.value} ${medication.value.dose.unit} via the ${medication.value.route} route, ${humanize(medication.value.frequency).toLowerCase()}, for ${humanize(medication.value.reason).toLowerCase()}.`,
    );
  }
  if (symptom?.value.kind === 'symptom') {
    statements.push('Worsening dyspnea was observed during the visit.');
  }
  if (intervention?.value.kind === 'intervention') {
    statements.push(
      `Oxygen was applied by nasal cannula at ${intervention.value.flowRate.value} ${intervention.value.flowRate.unit}; dyspnea improved after the intervention.`,
    );
  }
  for (const fact of facts) {
    if (fact.value.kind === 'assessment-finding') {
      statements.push(`${fact.value.label}: ${assessmentResponseText(fact)}.`);
    }
  }
  for (const fact of facts) {
    if (fact.value.kind === 'quality-obligation') {
      statements.push(fact.value.triggerStatement);
    }
  }
  return statements;
}

function tableFor(documentType: InitialDocumentType, facts: readonly RecordFact[]): DocumentBlock {
  const columns: Partial<Record<InitialDocumentType, readonly string[]>> = {
    'active-orders': ['Treatment', 'Dose/Rate', 'Indication', 'Effective', 'Status'],
    'allergy-profile': ['Reconciliation requirement', 'Status'],
    'discharge-summary': ['Continuity requirement', 'Status'],
    'idt-care-plan': ['Interdisciplinary requirement', 'Status'],
    'medication-profile': ['Medication', 'Dose', 'Route', 'Frequency', 'Reason', 'Status'],
    'plan-of-care': ['Problem', 'Goal', 'Intervention', 'Status'],
    recertification: ['Certification requirement', 'Status'],
    'visit-signature-log': ['Authentication requirement', 'Status'],
  };
  const documentColumns = columns[documentType];
  if (!documentColumns) throw new Error(`${documentType} does not use a record-surface table.`);
  return {
    type: 'table',
    columns: documentColumns,
    rows: facts.map(formatFact),
    evidenceAnchorId: comparisonAnchor(documentType),
    sourceFactIds: facts.map((fact) => fact.factId),
  };
}

const assessmentDomainHeadings: Readonly<Record<string, string>> = {
  cardiopulmonary: 'Cardiopulmonary and Vital Signs',
  'caregiver-support': 'Caregiver Support',
  cognition: 'Cognition',
  elimination: 'Elimination',
  'functional-status': 'Functional Status',
  'homebound-status': 'Homebound Status',
  integumentary: 'Integumentary',
  'medication-management': 'Medication Management',
  'nutrition-hydration': 'Nutrition and Hydration',
  pain: 'Pain',
  psychosocial: 'Psychosocial',
  safety: 'Safety and Emergency Planning',
  sensory: 'Sensory Status',
  'service-needs': 'Skilled Service Needs',
};

function patientEpisodeSection(
  ledger: CaseLedger,
  documentType: InitialDocumentType,
  dueAt: string,
): DocumentSection {
  return {
    sectionId: `${documentType}-patient-episode-overview`,
    heading: 'Patient and Episode Overview',
    blocks: [
      {
        type: 'field-list',
        fields: [
          {
            label: 'Patient',
            value: ledger.patient.displayName,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-patient`,
            sourceFactIds: [],
          },
          {
            label: 'Date of birth',
            value: ledger.patient.birthDate,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-birth-date`,
            sourceFactIds: [],
          },
          {
            label: 'Sex at birth',
            value: humanize(ledger.patient.sexAtBirth),
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-sex-at-birth`,
            sourceFactIds: [],
          },
          {
            label: 'Home address',
            value: `${ledger.patient.address.line1}, ${ledger.patient.address.city}, ${ledger.patient.address.state} ${ledger.patient.address.postalCode}`,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-home-address`,
            sourceFactIds: [],
          },
          {
            label: 'Contact',
            value: `${ledger.patient.contact.phone} · ${ledger.patient.contact.email}`,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-contact`,
            sourceFactIds: [],
          },
          {
            label: 'Program',
            value: ledger.episode.program === 'home-health' ? 'Home Health' : 'Hospice',
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-program`,
            sourceFactIds: [],
          },
          {
            label: 'Primary condition',
            value: ledger.episode.primaryCondition.display,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-condition`,
            sourceFactIds: [],
          },
          {
            label: 'Episode start',
            value: ledger.episode.startAt,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-episode-start`,
            sourceFactIds: [],
          },
          {
            label: 'Document event time',
            value: dueAt,
            state: 'populated',
            evidenceAnchorId: `anchor-${documentType}-event-time`,
            sourceFactIds: [],
          },
        ],
      },
    ],
  };
}

function assessmentSections(
  documentType: InitialDocumentType,
  facts: readonly RecordFact[],
  includedDomains?: ReadonlySet<string>,
): DocumentSection[] {
  const assessmentFacts = facts.filter(
    (fact) =>
      fact.value.kind === 'assessment-finding' &&
      (!includedDomains || includedDomains.has(fact.value.domain)),
  );
  const domains = [
    ...new Set(
      assessmentFacts.map((fact) =>
        fact.value.kind === 'assessment-finding' ? fact.value.domain : 'unknown',
      ),
    ),
  ];
  return domains.map((domain) => {
    const domainFacts = assessmentFacts.filter(
      (fact) => fact.value.kind === 'assessment-finding' && fact.value.domain === domain,
    );
    return {
      sectionId: `${documentType}-assessment-${domain}`,
      heading: assessmentDomainHeadings[domain] ?? humanize(domain),
      blocks: [
        {
          type: 'field-list' as const,
          fields: domainFacts.map((fact) => {
            if (fact.value.kind !== 'assessment-finding') {
              throw new Error('Assessment section received a non-assessment fact.');
            }
            return {
              label: fact.value.label,
              value: assessmentResponseText(fact),
              state: 'populated' as const,
              evidenceAnchorId: `anchor-${documentType}-${fact.value.itemCode}`,
              sourceFactIds: [fact.factId],
            };
          }),
        },
      ],
    };
  });
}

function oasisControlledNotice(): DocumentSection {
  return {
    sectionId: 'oasis-e2-assessment-controlled-use',
    heading: 'Controlled Use Notice',
    blocks: [
      {
        type: 'notice',
        tone: 'warning',
        text: 'This controlled summary is not a complete OASIS instrument, does not reproduce CMS item wording, and does not claim submission or conformance fidelity. It projects only repository-controlled synthetic assessment facts for testing.',
        evidenceAnchorId: 'anchor-oasis-e2-assessment-controlled-use',
        sourceFactIds: [],
      },
    ],
  };
}

function hopeControlledNotice(): DocumentSection {
  return {
    sectionId: 'hope-assessment-controlled-use',
    heading: 'Controlled Use Notice',
    blocks: [
      {
        type: 'notice',
        tone: 'warning',
        text: 'This controlled summary is not a complete HOPE instrument and does not reproduce official item wording or claim submission or conformance fidelity. It projects only repository-controlled synthetic assessment facts for testing.',
        evidenceAnchorId: 'anchor-hope-assessment-controlled-use',
        sourceFactIds: [],
      },
    ],
  };
}

function factsFromSurface(record: VariantRecord, surface: RecordSurface): RecordFact[] {
  const source = record.actualRecordState.surfaces.find(
    (candidate) => candidate.surface === surface,
  );
  return source?.availability === 'available' ? [...source.facts] : [];
}

function factsAuthoredBy(facts: readonly RecordFact[], cutoff: string): RecordFact[] {
  return facts.filter((fact) => Date.parse(fact.authoredAt) <= Date.parse(cutoff));
}

function uniqueFacts(facts: readonly RecordFact[]): RecordFact[] {
  return [...new Map(facts.map((fact) => [fact.factId, fact])).values()];
}

const assessmentDomainsByDocument: Partial<
  Record<InitialDocumentType, readonly AssessmentDomain[]>
> = {
  'active-orders': ['cardiopulmonary', 'homebound-status', 'safety', 'service-needs'],
  'aide-visit-note': [
    'caregiver-support',
    'elimination',
    'functional-status',
    'integumentary',
    'nutrition-hydration',
    'safety',
    'service-needs',
  ],
  'allergy-profile': ['medication-management'],
  'bereavement-plan': ['caregiver-support', 'psychosocial'],
  'chaplain-note': ['caregiver-support', 'psychosocial'],
  'death-visit-summary': [
    'cardiopulmonary',
    'caregiver-support',
    'functional-status',
    'psychosocial',
  ],
  'discharge-summary': [
    'cardiopulmonary',
    'caregiver-support',
    'functional-status',
    'homebound-status',
    'medication-management',
    'safety',
    'service-needs',
  ],
  'hope-assessment': [
    'cardiopulmonary',
    'caregiver-support',
    'cognition',
    'elimination',
    'functional-status',
    'integumentary',
    'medication-management',
    'nutrition-hydration',
    'pain',
    'psychosocial',
    'safety',
    'sensory',
    'service-needs',
  ],
  'idg-note': [
    'cardiopulmonary',
    'caregiver-support',
    'functional-status',
    'medication-management',
    'nutrition-hydration',
    'pain',
    'psychosocial',
    'safety',
    'service-needs',
  ],
  'idt-care-plan': [
    'cardiopulmonary',
    'caregiver-support',
    'functional-status',
    'homebound-status',
    'medication-management',
    'nutrition-hydration',
    'pain',
    'psychosocial',
    'safety',
    'service-needs',
  ],
  'medical-social-work-note': ['caregiver-support', 'psychosocial', 'safety'],
  'medication-profile': ['medication-management'],
  'plan-of-care': [
    'cardiopulmonary',
    'functional-status',
    'homebound-status',
    'medication-management',
    'safety',
    'service-needs',
  ],
  'prn-visit-note': ['cardiopulmonary', 'medication-management', 'pain', 'safety'],
  recertification: [
    'cardiopulmonary',
    'functional-status',
    'homebound-status',
    'medication-management',
    'safety',
    'service-needs',
  ],
  'therapy-visit-note': [
    'functional-status',
    'homebound-status',
    'pain',
    'safety',
    'service-needs',
  ],
  'visit-signature-log': ['cardiopulmonary', 'functional-status'],
};

function assessmentFactsForDocument(
  record: VariantRecord,
  documentType: InitialDocumentType,
  cutoff: string,
): RecordFact[] {
  const domains = assessmentDomainsByDocument[documentType];
  if (!domains) return [];
  const included = new Set(domains);
  return factsAuthoredBy(factsFromSurface(record, 'comprehensive-assessment'), cutoff).filter(
    (fact) => fact.value.kind === 'assessment-finding' && included.has(fact.value.domain),
  );
}

interface SnapshotSpec {
  readonly heading: string;
  readonly sourceDocumentType: InitialDocumentType;
  readonly surface: RecordSurface;
  readonly suffix: string;
}

const snapshotSpecsByDocument: Partial<Record<InitialDocumentType, readonly SnapshotSpec[]>> = {
  'aide-visit-note': [
    {
      heading: 'Assigned Plan-of-Care Interventions',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'assigned-plan-of-care',
    },
  ],
  'allergy-profile': [
    {
      heading: 'Medication Reconciliation Context',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-reconciliation',
    },
  ],
  'bereavement-plan': [
    {
      heading: 'Care Plan at Episode Closure',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'closure-care-plan',
    },
  ],
  'chaplain-note': [
    {
      heading: 'Interdisciplinary Care Plan Context',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'interdisciplinary-care-plan',
    },
  ],
  'death-visit-summary': [
    {
      heading: 'Medication Profile at Closure',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'closure-medications',
    },
    {
      heading: 'Care Plan at Closure',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'closure-care-plan',
    },
  ],
  'discharge-summary': [
    {
      heading: 'Medication Profile at Discharge',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'discharge-medications',
    },
    {
      heading: 'Orders at Discharge',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'discharge-orders',
    },
    {
      heading: 'Goal and Intervention Status',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'discharge-care-plan',
    },
  ],
  'hope-assessment': [
    {
      heading: 'Medication Profile',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-profile',
    },
    {
      heading: 'Active Orders',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'active-orders',
    },
    {
      heading: 'Plan of Care',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'plan-of-care',
    },
  ],
  'idg-note': [
    {
      heading: 'Medication Review',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-review',
    },
    {
      heading: 'Order Review',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'order-review',
    },
    {
      heading: 'Interdisciplinary Plan Review',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'plan-review',
    },
  ],
  'idt-care-plan': [
    {
      heading: 'Medication Review',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-review',
    },
    {
      heading: 'Order Review',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'order-review',
    },
    {
      heading: 'Active Plan Problems',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'active-plan-problems',
    },
  ],
  'medical-social-work-note': [
    {
      heading: 'Interdisciplinary Plan Context',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'interdisciplinary-plan',
    },
  ],
  'plan-of-care': [
    {
      heading: 'Medication Reconciliation',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-reconciliation',
    },
    {
      heading: 'Orders Supporting the Plan',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'supporting-orders',
    },
  ],
  'prn-visit-note': [
    {
      heading: 'Medication Profile Reviewed',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'medication-review',
    },
    {
      heading: 'Active Orders Reviewed',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'order-review',
    },
    {
      heading: 'Plan of Care Reviewed',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'plan-review',
    },
  ],
  recertification: [
    {
      heading: 'Current Medication Profile',
      sourceDocumentType: 'medication-profile',
      surface: 'medication-profile',
      suffix: 'current-medications',
    },
    {
      heading: 'Current Orders',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'current-orders',
    },
    {
      heading: 'Goals and Skilled Interventions',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'goals-and-interventions',
    },
  ],
  'therapy-visit-note': [
    {
      heading: 'Therapy Orders',
      sourceDocumentType: 'active-orders',
      surface: 'active-orders',
      suffix: 'therapy-orders',
    },
    {
      heading: 'Therapy-Related Plan of Care',
      sourceDocumentType: 'plan-of-care',
      surface: 'care-plan',
      suffix: 'therapy-plan-of-care',
    },
  ],
};

function snapshotFactsForDocument(
  record: VariantRecord,
  documentType: InitialDocumentType,
  cutoff: string,
): RecordFact[] {
  return uniqueFacts(
    (snapshotSpecsByDocument[documentType] ?? []).flatMap((spec) =>
      factsAuthoredBy(factsFromSurface(record, spec.surface), cutoff),
    ),
  );
}

function snapshotSectionsForDocument(
  record: VariantRecord,
  documentType: InitialDocumentType,
  cutoff: string,
): DocumentSection[] {
  return (snapshotSpecsByDocument[documentType] ?? [])
    .map((spec) =>
      snapshotSection(
        documentType,
        spec.heading,
        spec.sourceDocumentType,
        factsAuthoredBy(factsFromSurface(record, spec.surface), cutoff),
        spec.suffix,
      ),
    )
    .filter((section): section is DocumentSection => section !== null);
}

function snapshotSection(
  documentType: InitialDocumentType,
  heading: string,
  sourceDocumentType: InitialDocumentType,
  facts: readonly RecordFact[],
  suffix: string,
): DocumentSection | null {
  if (facts.length === 0) return null;
  const block = tableFor(sourceDocumentType, facts);
  return {
    sectionId: `${documentType}-${suffix}`,
    heading,
    blocks: [
      block.type === 'table'
        ? {
            ...block,
            evidenceAnchorId: `anchor-${documentType}-${suffix}`,
          }
        : block,
    ],
  };
}

function lifecycleSection(
  ledger: CaseLedger,
  documentType: InitialDocumentType,
  dueAt: string,
): DocumentSection[] {
  return [
    patientEpisodeSection(ledger, documentType, dueAt),
    {
      sectionId: `${documentType}-episode-context`,
      heading: 'Document and Transition Context',
      blocks: [
        {
          type: 'field-list',
          fields: [
            {
              label: 'Document purpose',
              value: titles[documentType],
              state: 'populated',
              evidenceAnchorId: `anchor-${documentType}-purpose`,
              sourceFactIds: [],
            },
            {
              label: 'Care setting',
              value: 'Patient home',
              state: 'populated',
              evidenceAnchorId: `anchor-${documentType}-care-setting`,
              sourceFactIds: [],
            },
            {
              label: 'Episode event time',
              value: dueAt,
              state: 'populated',
              evidenceAnchorId: `anchor-${documentType}-event-time`,
              sourceFactIds: [],
            },
            {
              label: 'Episode end',
              value: ledger.episode.endAt,
              state: 'populated',
              evidenceAnchorId: `anchor-${documentType}-episode-end`,
              sourceFactIds: [],
            },
          ],
        },
      ],
    },
  ];
}

function unavailableBlock(documentType: InitialDocumentType, reason: string): DocumentBlock {
  return {
    type: 'notice',
    tone: 'warning',
    text: reason,
    evidenceAnchorId: comparisonAnchor(documentType),
    sourceFactIds: [],
  };
}

function addendaFor(
  ledger: CaseLedger,
  record: VariantRecord,
  documentId: string,
): DocumentAddendum[] {
  const rn = ledger.staff.find((actor) => actor.role === 'registered-nurse');
  if (!rn) throw new Error('RN author is missing.');
  return record.corrections
    .filter((correction) => correction.supersedesDocumentIds.includes(documentId))
    .map((correction) => ({
      addendumId: correction.correctionId,
      authoredAt: correction.occurredAt,
      authorId: rn.actorId,
      text: 'Controlled correction completed after QA review; the authoritative record surface was updated.',
      evidenceAnchorId: `anchor-addendum-${correction.correctionId}`,
      sourceFactIds: correction.correctedFactIds,
    }));
}

export class DocumentComposer {
  private readonly industryDefinitions: ReadonlyMap<string, IndustryDocumentDefinition>;

  public constructor(
    private readonly narratives: NarrativeRealizer,
    industryDefinitions: readonly IndustryDocumentDefinition[] = [],
  ) {
    this.industryDefinitions = new Map(
      industryDefinitions.map((definition) => [definition.documentType, definition]),
    );
  }

  async compose(
    plan: CompiledScenarioPlan,
    ledger: CaseLedger,
    record: VariantRecord,
    variant: ScenarioVariant,
  ): Promise<readonly DocumentAst[]> {
    const rn = ledger.staff.find((actor) => actor.role === 'registered-nurse');
    const encounter = ledger.encounters.find((item) => item.type === 'rn-home-visit');
    if (!rn || !encounter) throw new Error('RN author and visit encounter are required.');

    const documents: DocumentAst[] = [];
    for (const obligation of plan.documentObligations) {
      const documentType = obligation.documentType;
      const mappedSurface = surfaceByDocument[documentType];
      const surface = mappedSurface
        ? record.actualRecordState.surfaces.find((candidate) => candidate.surface === mappedSurface)
        : undefined;
      if (mappedSurface && !surface)
        throw new Error(`Record surface is missing for ${documentType}.`);
      const documentId = docId(ledger.scenarioId, variant, documentType, obligation.occurrenceId);
      const triggerFacts = qualityTriggerFacts(ledger, documentType, obligation.dueAt);
      const surfaceFacts =
        surface?.availability === 'available'
          ? factsAuthoredBy(surface.facts, obligation.dueAt)
          : [];
      let sections: DocumentSection[];
      let sourceFacts: RecordFact[] = [...surfaceFacts, ...triggerFacts];
      const industryDefinition = this.industryDefinitions.get(documentType);
      if (industryDefinition) {
        const eligibleFacts = factsAuthoredBy(
          factsFromSurface(record, 'clinical-document'),
          obligation.dueAt,
        ).filter(
          (fact) =>
            fact.value.kind === 'clinical-document-section' &&
            fact.value.documentType === documentType &&
            (fact.value.occurrenceId === null ||
              fact.value.occurrenceId === obligation.occurrenceId),
        );
        sourceFacts = eligibleFacts;
        sections = industrySections(industryDefinition, eligibleFacts, obligation.occurrenceId);
      } else if (documentType === 'rn-visit-note') {
        if (!surface) throw new Error('Narrative record surface is missing.');
        const narrativeFacts = uniqueFacts([
          ...factsAuthoredBy(surface.facts, obligation.dueAt),
          ...triggerFacts,
        ]);
        const contract: NarrativeContract = {
          sectionId: 'rn-assessment',
          requiredFacts: narrativeFacts,
          approvedStatements: approvedNarrativeStatements(narrativeFacts),
          forbiddenFactIds: [],
          styleProfile: 'rn-comprehensive-v2',
          temporalCutoff: record.actualRecordState.effectiveAt,
          maxWords: 450,
          mustNotInvent: true,
        };
        const text = await this.narratives.realize(contract);
        sourceFacts = narrativeFacts;
        const rnAssessmentDomains = new Set([
          'cardiopulmonary',
          'functional-status',
          'homebound-status',
          'medication-management',
          'safety',
        ]);
        const medicationSection = snapshotSection(
          documentType,
          'Medication Reconciliation Snapshot',
          'medication-profile',
          narrativeFacts.filter((fact) => fact.value.kind === 'medication'),
          'medication-reconciliation',
        );
        const orderFacts = factsAuthoredBy(
          factsFromSurface(record, 'active-orders'),
          obligation.dueAt,
        );
        const carePlanFacts = factsAuthoredBy(
          factsFromSurface(record, 'care-plan'),
          obligation.dueAt,
        );
        const orderSection = snapshotSection(
          documentType,
          'Active Orders Reviewed',
          'active-orders',
          orderFacts,
          'order-review',
        );
        const carePlanSection = snapshotSection(
          documentType,
          'Plan of Care Reviewed',
          'plan-of-care',
          carePlanFacts,
          'plan-review',
        );
        sourceFacts = uniqueFacts([...narrativeFacts, ...orderFacts, ...carePlanFacts]);
        sections = [
          patientEpisodeSection(ledger, documentType, obligation.dueAt),
          {
            sectionId: 'visit-assessment',
            heading: 'Skilled Assessment and Interventions',
            blocks: [
              {
                type: 'narrative',
                text,
                evidenceAnchorId: comparisonAnchor(documentType),
                sourceFactIds: narrativeFacts.map((fact) => fact.factId),
              },
            ],
          },
          ...assessmentSections(documentType, narrativeFacts, rnAssessmentDomains),
          ...(medicationSection ? [medicationSection] : []),
          ...(orderSection ? [orderSection] : []),
          ...(carePlanSection ? [carePlanSection] : []),
        ];
      } else if (
        documentType === 'oasis-e2-assessment' ||
        documentType === 'start-of-care-assessment'
      ) {
        if (!surface)
          throw new Error(`Comprehensive assessment surface is missing for ${documentType}.`);
        if (surface.availability !== 'available') {
          sourceFacts = triggerFacts;
          sections = [
            ...(documentType === 'oasis-e2-assessment' ? [oasisControlledNotice()] : []),
            patientEpisodeSection(ledger, documentType, obligation.dueAt),
            {
              sectionId: `${documentType}-unavailable`,
              heading: 'Assessment Source Status',
              blocks: [
                unavailableBlock(
                  documentType,
                  surface.unavailableReason ?? 'Assessment source unavailable.',
                ),
              ],
            },
          ];
        } else {
          const assessmentFacts = factsAuthoredBy(surface.facts, obligation.dueAt);
          if (assessmentFacts.length === 0) {
            sourceFacts = triggerFacts;
            sections = [
              ...(documentType === 'oasis-e2-assessment' ? [oasisControlledNotice()] : []),
              ...lifecycleSection(ledger, documentType, obligation.dueAt),
            ];
          } else {
            const medicationFacts = factsAuthoredBy(
              factsFromSurface(record, 'medication-profile'),
              obligation.dueAt,
            );
            const orderFacts = factsAuthoredBy(
              factsFromSurface(record, 'active-orders'),
              obligation.dueAt,
            );
            const carePlanFacts = factsAuthoredBy(
              factsFromSurface(record, 'care-plan'),
              obligation.dueAt,
            );
            const snapshots =
              documentType === 'start-of-care-assessment'
                ? [
                    snapshotSection(
                      documentType,
                      'Medication Reconciliation',
                      'medication-profile',
                      medicationFacts,
                      'medication-reconciliation',
                    ),
                    snapshotSection(
                      documentType,
                      'Initial Orders',
                      'active-orders',
                      orderFacts,
                      'initial-orders',
                    ),
                    snapshotSection(
                      documentType,
                      'Initial Plan of Care',
                      'plan-of-care',
                      carePlanFacts,
                      'initial-plan-of-care',
                    ),
                  ].filter((section): section is DocumentSection => section !== null)
                : [];
            sourceFacts = uniqueFacts([
              ...assessmentFacts,
              ...medicationFacts,
              ...orderFacts,
              ...carePlanFacts,
              ...triggerFacts,
            ]);
            sections = [
              ...(documentType === 'oasis-e2-assessment' ? [oasisControlledNotice()] : []),
              patientEpisodeSection(ledger, documentType, obligation.dueAt),
              ...assessmentSections(documentType, assessmentFacts),
              ...snapshots,
            ];
          }
        }
      } else if (documentType === 'plan-of-care' && surface) {
        const assessmentSupport =
          surface.availability === 'available'
            ? factsAuthoredBy(
                factsFromSurface(record, 'comprehensive-assessment'),
                obligation.dueAt,
              ).filter(
                (fact) =>
                  fact.value.kind === 'assessment-finding' &&
                  fact.value.clinicalSignificance !== 'baseline' &&
                  [
                    'cardiopulmonary',
                    'functional-status',
                    'homebound-status',
                    'medication-management',
                    'safety',
                    'service-needs',
                  ].includes(fact.value.domain),
              )
            : [];
        const snapshotFacts = snapshotFactsForDocument(record, documentType, obligation.dueAt);
        sourceFacts = uniqueFacts([
          ...surfaceFacts,
          ...assessmentSupport,
          ...snapshotFacts,
          ...triggerFacts,
        ]);
        sections = [
          patientEpisodeSection(ledger, documentType, obligation.dueAt),
          {
            sectionId: `${documentType}-content`,
            heading: titles[documentType],
            blocks: [
              surface.availability === 'available'
                ? tableFor(documentType, surfaceFacts)
                : unavailableBlock(
                    documentType,
                    surface.unavailableReason ?? 'Source unavailable.',
                  ),
            ],
          },
          ...assessmentSections(documentType, assessmentSupport),
          ...snapshotSectionsForDocument(record, documentType, obligation.dueAt),
        ];
      } else if (surface) {
        const assessmentSupport = assessmentFactsForDocument(
          record,
          documentType,
          obligation.dueAt,
        );
        const snapshotFacts = snapshotFactsForDocument(record, documentType, obligation.dueAt);
        sourceFacts = uniqueFacts([
          ...surfaceFacts,
          ...assessmentSupport,
          ...snapshotFacts,
          ...triggerFacts,
        ]);
        sections = [
          patientEpisodeSection(ledger, documentType, obligation.dueAt),
          {
            sectionId: `${documentType}-content`,
            heading: titles[documentType],
            blocks: [
              surface.availability === 'available'
                ? tableFor(documentType, surfaceFacts)
                : unavailableBlock(
                    documentType,
                    surface.unavailableReason ?? 'Source unavailable.',
                  ),
            ],
          },
          ...assessmentSections(documentType, assessmentSupport),
          ...snapshotSectionsForDocument(record, documentType, obligation.dueAt),
        ];
      } else {
        const assessmentSupport = assessmentFactsForDocument(
          record,
          documentType,
          obligation.dueAt,
        );
        const snapshotFacts = snapshotFactsForDocument(record, documentType, obligation.dueAt);
        sourceFacts = uniqueFacts([...assessmentSupport, ...snapshotFacts, ...triggerFacts]);
        const clinicalSections = [
          ...assessmentSections(documentType, assessmentSupport),
          ...snapshotSectionsForDocument(record, documentType, obligation.dueAt),
        ];
        sections =
          clinicalSections.length > 0
            ? [
                ...(documentType === 'hope-assessment' ? [hopeControlledNotice()] : []),
                patientEpisodeSection(ledger, documentType, obligation.dueAt),
                ...clinicalSections,
              ]
            : [
                ...(documentType === 'hope-assessment' ? [hopeControlledNotice()] : []),
                ...lifecycleSection(ledger, documentType, obligation.dueAt),
              ];
      }
      if (documentType !== 'rn-visit-note' && triggerFacts.length > 0) {
        sections.push(qualityTriggerSection(documentType, triggerFacts));
      }

      const addenda = addendaFor(ledger, record, documentId);
      const author = ledger.staff.find((actor) => actor.role === obligation.authorRole) ?? rn;
      documents.push({
        schemaVersion: '1.0',
        documentId,
        documentType,
        ...(obligation.occurrenceId === 'default'
          ? {}
          : {
              occurrenceId: obligation.occurrenceId,
              occurrenceSequence: obligation.occurrenceSequence,
              eventType: obligation.eventType,
            }),
        title: titles[documentType],
        status: addenda.length > 0 ? 'amended' : 'final',
        patientId: ledger.patient.patientId,
        episodeId: ledger.episode.episodeId,
        encounterId: syntheticId('encounter', {
          episodeId: ledger.episode.episodeId,
          documentType,
          dueAt: obligation.dueAt,
          ...(obligation.occurrenceId === 'default'
            ? {}
            : { occurrenceId: obligation.occurrenceId }),
        }),
        authorId: author.actorId,
        authoredAt: obligation.dueAt,
        signedAt: obligation.dueAt,
        synthetic: true,
        watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
        sourceFactIds: uniqueFacts(sourceFacts).map((fact) => fact.factId),
        sections,
        addenda,
      });
    }
    const richAssessmentCount =
      ledger.expectedRecordState.surfaces
        .find((surface) => surface.surface === 'comprehensive-assessment')
        ?.facts.filter((fact) => fact.value.kind === 'assessment-finding').length ?? 0;
    const hasDenseAssessment = richAssessmentCount >= 28;
    if (hasDenseAssessment && variant !== 'incomplete-packet') {
      for (const document of documents) {
        if (!this.industryDefinitions.has(document.documentType)) {
          assertPostAcuteProfileV1(document);
        }
      }
    }
    const isDenseHeartFailureProfile =
      ledger.episode.primaryCondition.conceptId === 'I50.9-example' && hasDenseAssessment;
    if (isDenseHeartFailureProfile && variant !== 'incomplete-packet') {
      for (const document of documents) assertHomeHealthRichnessV1(document);
    }
    return documents;
  }
}
