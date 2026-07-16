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
  'oasis-e2-assessment': 'OASIS-E2 Assessment',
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
): string {
  return syntheticId('document', { scenarioId, variant, documentType });
}

function comparisonAnchor(documentType: InitialDocumentType): string {
  return `anchor-${documentType}-${documentType === 'rn-visit-note' ? 'trigger' : 'comparison'}`;
}

function triggerAnchor(documentType: InitialDocumentType): string {
  return `anchor-${documentType}-trigger`;
}

function qualityTriggerFacts(ledger: CaseLedger, documentType: InitialDocumentType): RecordFact[] {
  const rulesByDocument: Partial<Record<InitialDocumentType, readonly string[]>> = {
    'medical-social-work-note': ['IDT-001'],
    'plan-of-care': ['DIS-001'],
    'rn-visit-note': ['ALL-001', 'SIG-001'],
    'start-of-care-assessment': ['TMP-001'],
  };
  const rules = rulesByDocument[documentType] ?? [];
  return ledger.clinicalReality.filter(
    (fact) => fact.value.kind === 'quality-obligation' && rules.includes(fact.value.ruleId),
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
    case 'medication':
      return [
        fact.value.name,
        `${fact.value.dose.value} ${fact.value.dose.unit}`,
        fact.value.route,
        'Once daily as needed',
        'Active',
      ];
    case 'order':
      return [
        'Oxygen via nasal cannula',
        `${fact.value.flowRate.value} ${fact.value.flowRate.unit}`,
        'Worsening dyspnea',
        fact.value.effectiveStart,
        'Active',
      ];
    case 'care-plan-problem':
      return [
        'Worsening dyspnea',
        'Patient reports improved breathing',
        'Assess respiratory status and escalate',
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
    'medication-profile': ['Medication', 'Dose', 'Route', 'Frequency', 'Status'],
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
      const documentId = docId(ledger.scenarioId, variant, documentType);
      const triggerFacts = qualityTriggerFacts(ledger, documentType);
      let sections: DocumentSection[];
      if (documentType === 'rn-visit-note') {
        if (!surface) throw new Error('Narrative record surface is missing.');
        const narrativeFacts = [...surface.facts, ...triggerFacts];
        const contract: NarrativeContract = {
          sectionId: 'rn-assessment',
          requiredFacts: narrativeFacts,
          approvedStatements: approvedNarrativeStatements(narrativeFacts),
          forbiddenFactIds: [],
          styleProfile: 'rn-concise-v1',
          temporalCutoff: record.actualRecordState.effectiveAt,
          maxWords: 180,
          mustNotInvent: true,
        };
        const text = await this.narratives.realize(contract);
        sections = [
          {
            sectionId: 'visit-assessment',
            heading: 'Assessment and Interventions',
            blocks: [
              {
                type: 'narrative',
                text,
                evidenceAnchorId: comparisonAnchor(documentType),
                sourceFactIds: narrativeFacts.map((fact) => fact.factId),
              },
            ],
          },
        ];
      } else if (surface) {
        sections = [
          {
            sectionId: `${documentType}-content`,
            heading: titles[documentType],
            blocks: [
              surface.availability === 'available'
                ? tableFor(documentType, surface.facts)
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
        title: titles[documentType],
        status: addenda.length > 0 ? 'amended' : 'final',
        patientId: ledger.patient.patientId,
        episodeId: ledger.episode.episodeId,
        encounterId: syntheticId('encounter', {
          episodeId: ledger.episode.episodeId,
          documentType,
          dueAt: obligation.dueAt,
        }),
        authorId: author.actorId,
        authoredAt: obligation.dueAt,
        signedAt: obligation.dueAt,
        synthetic: true,
        watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
        sourceFactIds: [
          ...(surface?.facts.map((fact) => fact.factId) ?? []),
          ...triggerFacts.map((fact) => fact.factId),
        ],
        sections,
        addenda,
      });
    }
    return documents;
  }
}
