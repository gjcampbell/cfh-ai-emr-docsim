import type {
  CaseLedger,
  CompiledScenarioPlan,
  DocumentAddendum,
  DocumentAst,
  DocumentBlock,
  DocumentSection,
  InitialDocumentType,
  RecordFact,
  RecordSurface,
  ScenarioVariant,
  VariantRecord,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

import { assertHomeHealthRichnessV1 } from './document-density.js';
import { NarrativeRealizer, type NarrativeContract } from './narrative-realizer.js';

const titles: Record<InitialDocumentType, string> = {
  'active-orders': 'Active Orders',
  'aide-visit-note': 'Home Health Aide Visit Note',
  'allergy-profile': 'Allergy Profile',
  'bereavement-plan': 'Bereavement Plan',
  'chaplain-note': 'Chaplain Visit Note',
  'death-visit-summary': 'Death Visit Summary',
  'discharge-summary': 'Discharge Summary',
  'hope-assessment': 'HOPE Assessment',
  'idg-note': 'Interdisciplinary Group Note',
  'idt-care-plan': 'Interdisciplinary Team Care Plan',
  'medical-social-work-note': 'Medical Social Work Note',
  'medication-profile': 'Medication Profile',
  'oasis-e2-assessment': 'OASIS-E2 Assessment - Controlled Summary',
  'plan-of-care': 'Plan of Care',
  'prn-visit-note': 'PRN Visit Note',
  recertification: 'Recertification',
  'referral-intake': 'Referral and Intake',
  'rn-visit-note': 'Registered Nurse Visit Note',
  'start-of-care-assessment': 'Start of Care Assessment',
  'therapy-visit-note': 'Physical Therapy Visit Note',
  'visit-signature-log': 'Visit Signature Log',
};

const surfaceByDocument: Partial<Record<InitialDocumentType, RecordSurface>> = {
  'active-orders': 'active-orders',
  'allergy-profile': 'allergy-profile',
  'start-of-care-assessment': 'comprehensive-assessment',
  'oasis-e2-assessment': 'comprehensive-assessment',
  'discharge-summary': 'discharge-summary',
  'idt-care-plan': 'idt-care-plan',
  'medication-profile': 'medication-profile',
  'plan-of-care': 'care-plan',
  recertification: 'recertification',
  'rn-visit-note': 'narrative-note',
  'visit-signature-log': 'visit-signature-log',
};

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
        humanize(fact.value.treatment),
        fact.value.flowRate
          ? `${fact.value.flowRate.value} ${fact.value.flowRate.unit}`
          : 'Not applicable',
        humanize(fact.value.indication),
        fact.value.effectiveStart,
        'Active',
      ];
    case 'care-plan-problem':
      return [
        humanize(fact.value.problem),
        humanize(fact.value.goal),
        humanize(fact.value.intervention),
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
      `Medication reconciliation includes ${medication.value.name} ${medication.value.dose.value} ${medication.value.dose.unit} by mouth once daily as needed for edema or dyspnea.`,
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
    {
      sectionId: `${documentType}-episode-context`,
      heading: titles[documentType],
      blocks: [
        {
          type: 'field-list',
          fields: [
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
              label: 'Episode event time',
              value: dueAt,
              state: 'populated',
              evidenceAnchorId: `anchor-${documentType}-event-time`,
              sourceFactIds: [],
            },
            {
              label: 'Controlled status',
              value: 'Completed in synthetic longitudinal episode',
              state: 'populated',
              evidenceAnchorId: comparisonAnchor(documentType),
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
  public constructor(private readonly narratives: NarrativeRealizer) {}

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
      if (documentType === 'rn-visit-note') {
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
        sourceFacts = uniqueFacts([...surfaceFacts, ...assessmentSupport, ...triggerFacts]);
        sections = [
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
        ];
      } else if (surface) {
        sections = [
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
        ];
      } else {
        sections = lifecycleSection(ledger, documentType, obligation.dueAt);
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
    const hasRichAssessment = richAssessmentCount >= 28;
    if (hasRichAssessment && variant !== 'incomplete-packet') {
      for (const document of documents) assertHomeHealthRichnessV1(document);
    }
    return documents;
  }
}
