import type {
  CompiledScenarioPlan,
  DocumentOccurrenceEvent,
  DocumentOccurrenceInput,
  DocumentObligation,
  InitialDocumentType,
  ScenarioSpecification,
  ScenarioVariant,
  StaffRole,
  TargetRuleId,
} from '@synthetic-emr/contracts';
import { deriveSubseed, syntheticId } from '@synthetic-emr/domain-kernel';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const verticalSliceDocuments: readonly InitialDocumentType[] = [
  'rn-visit-note',
  'medication-profile',
  'active-orders',
  'plan-of-care',
];

const requiredVariants: readonly ScenarioVariant[] = [
  'positive',
  'matched-negative',
  'repaired',
  'incomplete-packet',
  'historical-distractor',
  'source-authority',
];

const verticalSliceRules: readonly TargetRuleId[] = ['MED-001', 'ORD-001', 'POC-001'];
const phaseTwoRules: readonly TargetRuleId[] = [
  'ALL-001',
  'DIS-001',
  'IDT-001',
  'MED-001',
  'ORD-001',
  'POC-001',
  'SIG-001',
  'TMP-001',
];
const phaseTwoCommonDocuments: readonly InitialDocumentType[] = [
  ...verticalSliceDocuments,
  'allergy-profile',
  'discharge-summary',
  'idt-care-plan',
  'medical-social-work-note',
  'prn-visit-note',
  'recertification',
  'referral-intake',
  'start-of-care-assessment',
  'visit-signature-log',
];
const phaseTwoDocumentsByProgram: Readonly<
  Record<ScenarioSpecification['episode']['program'], readonly InitialDocumentType[]>
> = {
  'home-health': [
    ...phaseTwoCommonDocuments,
    'aide-visit-note',
    'oasis-e2-assessment',
    'therapy-visit-note',
  ],
  hospice: [
    ...phaseTwoCommonDocuments,
    'aide-visit-note',
    'bereavement-plan',
    'chaplain-note',
    'death-visit-summary',
    'hope-assessment',
    'idg-note',
  ],
};
const mutationByRule: Readonly<
  Record<TargetRuleId, ScenarioSpecification['mistakes'][number]['mutation']>
> = {
  'MED-001': 'omit-active-medication-from-profile',
  'ORD-001': 'document-treatment-without-active-order',
  'POC-001': 'omit-new-symptom-from-care-plan',
  'ALL-001': 'omit-allergy-status-from-profile',
  'DIS-001': 'omit-unresolved-goal-from-discharge-summary',
  'IDT-001': 'omit-discipline-concern-from-idt-plan',
  'SIG-001': 'omit-visit-authentication',
  'TMP-001': 'omit-timely-recertification',
};
const stages = [
  'scenario-validate',
  'catalog-resolve',
  'patient-world-materialize',
  'actor-knowledge-snapshot',
  'clean-record-materialize',
  'record-mutate',
  'document-compose',
  'narrative-realize',
  'semantic-validate',
  'render-pdf',
  'render-validate',
  'expected-qa-compose',
  'run-bundle-export',
] as const;

const occurrenceEventsByDocument: Readonly<
  Record<InitialDocumentType, readonly DocumentOccurrenceEvent[]>
> = {
  'active-orders': ['order-update'],
  'aide-visit-note': ['routine-visit'],
  'allergy-profile': ['profile-update'],
  'bereavement-plan': ['bereavement-follow-up'],
  'chaplain-note': ['routine-visit'],
  'death-visit-summary': ['closure'],
  'discharge-summary': ['closure'],
  'hope-assessment': ['initial', 'assessment-update'],
  'idg-note': ['interdisciplinary-review'],
  'idt-care-plan': ['interdisciplinary-review'],
  'medical-social-work-note': ['routine-visit'],
  'medication-profile': ['profile-update'],
  'oasis-e2-assessment': ['initial', 'resumption-of-care', 'assessment-update'],
  'plan-of-care': ['care-plan-review'],
  'prn-visit-note': ['prn-visit'],
  recertification: ['recertification'],
  'referral-intake': ['initial'],
  'rn-visit-note': ['routine-visit'],
  'start-of-care-assessment': ['initial'],
  'therapy-visit-note': ['routine-visit'],
  'visit-signature-log': ['profile-update'],
};

function dateAt(startDate: string, dayOffset: number, time: string): string {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return `${date.toISOString().slice(0, 10)}T${time}-05:00`;
}

function assertSet<T extends string>(
  actual: readonly T[],
  required: readonly T[],
  label: string,
): void {
  const missing = required.filter((item) => !actual.includes(item));
  const extras = actual.filter((item) => !required.includes(item));
  if (missing.length || extras.length || new Set(actual).size !== actual.length) {
    throw new Error(
      `${label} must exactly match the controlled vertical slice. Missing: ${missing.join(', ') || 'none'}; extra: ${extras.join(', ') || 'none'}.`,
    );
  }
}

function assertContains<T extends string>(
  actual: readonly T[],
  required: readonly T[],
  label: string,
): void {
  const missing = required.filter((item) => !actual.includes(item));
  if (missing.length || new Set(actual).size !== actual.length) {
    throw new Error(
      `${label} is missing required Phase 2 members: ${missing.join(', ') || 'none'}.`,
    );
  }
}

function authorFor(documentType: InitialDocumentType): StaffRole {
  switch (documentType) {
    case 'aide-visit-note':
      return 'aide';
    case 'chaplain-note':
      return 'chaplain';
    case 'medical-social-work-note':
      return 'medical-social-worker';
    case 'therapy-visit-note':
      return 'physical-therapist';
    case 'active-orders':
    case 'recertification':
      return 'physician';
    default:
      return 'registered-nurse';
  }
}

function dueOffset(documentType: InitialDocumentType, durationDays: number): number {
  switch (documentType) {
    case 'referral-intake':
      return -1;
    case 'start-of-care-assessment':
    case 'oasis-e2-assessment':
    case 'hope-assessment':
      return 0;
    case 'therapy-visit-note':
      return 4;
    case 'medical-social-work-note':
    case 'chaplain-note':
      return 6;
    case 'aide-visit-note':
      return 7;
    case 'idg-note':
    case 'idt-care-plan':
      return 14;
    case 'recertification':
      return Math.max(1, durationDays - 7);
    case 'bereavement-plan':
      return durationDays + 1;
    case 'death-visit-summary':
    case 'discharge-summary':
      return durationDays;
    default:
      return 9;
  }
}

function defaultEvent(documentType: InitialDocumentType): DocumentOccurrenceEvent {
  return occurrenceEventsByDocument[documentType][0]!;
}

function assertOccurrenceSchedule(scenario: ScenarioSpecification): void {
  const occurrences = scenario.documents.occurrences ?? [];
  const occurrenceIds = new Set<string>();
  const earliest = Date.parse(dateAt(scenario.episode.startDate, -1, '00:00:00'));
  const latest = Date.parse(
    dateAt(scenario.episode.startDate, scenario.episode.durationDays + 2, '00:00:00'),
  );
  for (const occurrence of occurrences) {
    if (occurrence.occurrenceId === 'default') {
      throw new Error('documents.occurrences occurrenceId default is reserved.');
    }
    if (occurrenceIds.has(occurrence.occurrenceId)) {
      throw new Error(
        `documents.occurrences occurrenceId must be unique: ${occurrence.occurrenceId}.`,
      );
    }
    occurrenceIds.add(occurrence.occurrenceId);
    if (!scenario.documents.include.includes(occurrence.documentType)) {
      throw new Error(
        `Scheduled document type ${occurrence.documentType} must also appear in documents.include.`,
      );
    }
    if (!occurrenceEventsByDocument[occurrence.documentType].includes(occurrence.eventType)) {
      throw new Error(
        `${occurrence.documentType} does not support event type ${occurrence.eventType}.`,
      );
    }
    const dueAt = Date.parse(occurrence.dueAt);
    if (dueAt < earliest || dueAt >= latest) {
      throw new Error(
        `${occurrence.occurrenceId} dueAt must fall within the controlled episode window.`,
      );
    }
  }
}

function obligationsFor(scenario: ScenarioSpecification): DocumentObligation[] {
  const scheduledByType = new Map<InitialDocumentType, DocumentOccurrenceInput[]>();
  for (const occurrence of scenario.documents.occurrences ?? []) {
    const scheduled = scheduledByType.get(occurrence.documentType) ?? [];
    scheduled.push(occurrence);
    scheduledByType.set(occurrence.documentType, scheduled);
  }

  return scenario.documents.include.flatMap((documentType) => {
    const scheduled = scheduledByType.get(documentType);
    const occurrences: readonly DocumentOccurrenceInput[] = scheduled
      ? [...scheduled].sort(
          (left, right) =>
            Date.parse(left.dueAt) - Date.parse(right.dueAt) ||
            left.occurrenceId.localeCompare(right.occurrenceId),
        )
      : [
          {
            occurrenceId: 'default',
            documentType,
            eventType: defaultEvent(documentType),
            dueAt: dateAt(
              scenario.episode.startDate,
              dueOffset(documentType, scenario.episode.durationDays),
              '10:00:00',
            ),
          },
        ];

    return occurrences.map((occurrence, index) => ({
      obligationId: syntheticId('obligation', {
        scenarioId: scenario.scenarioId,
        documentType,
        ...(occurrence.occurrenceId === 'default' ? {} : { occurrenceId: occurrence.occurrenceId }),
      }),
      documentType,
      occurrenceId: occurrence.occurrenceId,
      occurrenceSequence: index + 1,
      eventType: occurrence.eventType,
      required: true as const,
      dueAt: occurrence.dueAt,
      authorRole: authorFor(documentType),
    }));
  });
}

function introductionOffset(ruleId: TargetRuleId, durationDays: number): number {
  switch (ruleId) {
    case 'IDT-001':
      return 14;
    case 'TMP-001':
      return Math.max(1, durationDays - 7);
    case 'DIS-001':
      return durationDays;
    default:
      return 9;
  }
}

export class ScenarioCompiler {
  public constructor(private readonly schemas: SchemaRegistry) {}

  compile(input: unknown): CompiledScenarioPlan {
    this.schemas.assert(SchemaIds.scenario, input);
    const scenario = input as ScenarioSpecification;
    assertSet(scenario.variants, requiredVariants, 'variants');
    const isVerticalSlice =
      scenario.patient.archetype === 'older-adult-heart-failure-post-hospital' &&
      scenario.episode.program === 'home-health' &&
      scenario.mistakes.length === verticalSliceRules.length &&
      scenario.documents.include.length === verticalSliceDocuments.length;
    if (isVerticalSlice) {
      assertSet(scenario.documents.include, verticalSliceDocuments, 'documents.include');
      assertSet(
        scenario.mistakes.map((mistake) => mistake.targetRule),
        verticalSliceRules,
        'mistakes.targetRule',
      );
    } else {
      assertContains(
        scenario.documents.include,
        phaseTwoDocumentsByProgram[scenario.episode.program],
        'documents.include',
      );
      assertSet(
        scenario.mistakes.map((mistake) => mistake.targetRule),
        phaseTwoRules,
        'mistakes.targetRule',
      );
      const hospiceArchetype = scenario.patient.archetype.startsWith('hospice-');
      if (hospiceArchetype !== (scenario.episode.program === 'hospice')) {
        throw new Error('Clinical archetype and episode program are incompatible.');
      }
    }

    assertOccurrenceSchedule(scenario);
    for (const mistake of scenario.mistakes) {
      if (mistake.mutation !== mutationByRule[mistake.targetRule]) {
        throw new Error(
          `${mistake.targetRule} requires mutation ${mutationByRule[mistake.targetRule]}, not ${mistake.mutation}.`,
        );
      }
      const expectedIntroduction = dateAt(
        scenario.episode.startDate,
        introductionOffset(mistake.targetRule, scenario.episode.durationDays),
        '10:00:00',
      );
      if (mistake.introducedAt !== expectedIntroduction) {
        throw new Error(
          `${mistake.targetRule} must be introduced at its controlled obligation time ${expectedIntroduction}.`,
        );
      }
    }

    const documentObligations = obligationsFor(scenario);

    const plan: CompiledScenarioPlan = {
      scenario,
      compiledAt: dateAt(scenario.episode.startDate, 0, '00:00:00'),
      catalogLock: {
        catalogReleaseId: isVerticalSlice ? 'catalog-post-acute-1.0.0' : 'catalog-post-acute-2.0.0',
        mistakeDefinitionReleaseId: isVerticalSlice
          ? 'mistakes-careficient-targets-1.0.0'
          : 'mistakes-post-acute-2.0.0',
        vendorProfileId: scenario.documents.vendorProfile,
      },
      stageSubseeds: Object.fromEntries(
        stages.map((stage) => [stage, deriveSubseed(scenario.seed, stage)]),
      ),
      documentObligations,
      variants: [...scenario.variants],
    };
    this.schemas.assert(SchemaIds.compiledScenario, plan);
    return plan;
  }
}
