import type {
  ClinicalArchetypeDefinition,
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
import { deriveSubseed, sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const verticalSliceDocuments: readonly InitialDocumentType[] = [
  'rn-visit-note',
  'medication-profile',
  'active-orders',
  'plan-of-care',
];

const requiredVariants: readonly ScenarioVariant[] = ['base'];

const verticalSliceRules: readonly TargetRuleId[] = ['MED-001', 'ORD-001', 'POC-001'];

export interface TargetedVariantCapability {
  readonly ruleId: TargetRuleId;
  readonly mutation: ScenarioSpecification['mistakes'][number]['mutation'];
  readonly triggerDocumentType: InitialDocumentType;
  readonly comparisonDocumentType: InitialDocumentType;
  readonly repairAfterHours: number;
}

export const targetedVariantCapabilities: readonly TargetedVariantCapability[] = [
  {
    ruleId: 'ALL-001',
    mutation: 'omit-allergy-status-from-profile',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'allergy-profile',
    repairAfterHours: 24,
  },
  {
    ruleId: 'DIS-001',
    mutation: 'omit-unresolved-goal-from-discharge-summary',
    triggerDocumentType: 'plan-of-care',
    comparisonDocumentType: 'discharge-summary',
    repairAfterHours: 48,
  },
  {
    ruleId: 'IDT-001',
    mutation: 'omit-discipline-concern-from-idt-plan',
    triggerDocumentType: 'medical-social-work-note',
    comparisonDocumentType: 'idt-care-plan',
    repairAfterHours: 48,
  },
  {
    ruleId: 'MED-001',
    mutation: 'omit-active-medication-from-profile',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'medication-profile',
    repairAfterHours: 30,
  },
  {
    ruleId: 'ORD-001',
    mutation: 'document-treatment-without-active-order',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'active-orders',
    repairAfterHours: 30,
  },
  {
    ruleId: 'POC-001',
    mutation: 'omit-new-symptom-from-care-plan',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'plan-of-care',
    repairAfterHours: 30,
  },
  {
    ruleId: 'SIG-001',
    mutation: 'omit-visit-authentication',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'visit-signature-log',
    repairAfterHours: 12,
  },
  {
    ruleId: 'TMP-001',
    mutation: 'omit-timely-recertification',
    triggerDocumentType: 'start-of-care-assessment',
    comparisonDocumentType: 'recertification',
    repairAfterHours: 72,
  },
];

const targetedVariantCapabilityByRule = new Map(
  targetedVariantCapabilities.map((capability) => [capability.ruleId, capability]),
);

export function targetedVariantCapabilitiesForDocuments(
  documentTypes: readonly InitialDocumentType[],
): TargetedVariantCapability[] {
  const selected = new Set(documentTypes);
  return targetedVariantCapabilities.filter(
    (capability) =>
      selected.has(capability.triggerDocumentType) &&
      selected.has(capability.comparisonDocumentType),
  );
}

export function targetedVariantCapabilityForPair(
  triggerDocumentType: string,
  comparisonDocumentType: string,
): TargetedVariantCapability | undefined {
  return targetedVariantCapabilities.find(
    (capability) =>
      capability.triggerDocumentType === triggerDocumentType &&
      capability.comparisonDocumentType === comparisonDocumentType,
  );
}

export function deriveTargetedVariantScenario(
  baseScenario: ScenarioSpecification,
  targetRuleIds: readonly TargetRuleId[],
): ScenarioSpecification {
  const uniqueRuleIds = [...new Set(targetRuleIds)].sort();
  const capabilities = uniqueRuleIds.map((ruleId) => {
    const capability = targetedVariantCapabilityByRule.get(ruleId);
    if (!capability) throw new Error(`Targeted failure ${ruleId} is not controlled.`);
    const missingDocuments = [
      capability.triggerDocumentType,
      capability.comparisonDocumentType,
    ].filter((documentType) => !baseScenario.documents.include.includes(documentType));
    if (missingDocuments.length) {
      throw new Error(
        `${ruleId} is unavailable because the base omits ${missingDocuments.join(', ')}.`,
      );
    }
    return capability;
  });
  const existingRules = new Set(baseScenario.mistakes.map((mistake) => mistake.targetRule));
  return {
    ...baseScenario,
    mistakes: [
      ...baseScenario.mistakes,
      ...capabilities
        .filter((capability) => !existingRules.has(capability.ruleId))
        .map((capability) => ({
          targetRule: capability.ruleId,
          mutation: capability.mutation,
          introducedAt: dateAt(
            baseScenario.episode.startDate,
            introductionOffset(capability.ruleId, baseScenario.episode.durationDays),
            '10:00:00',
          ),
          repairAfterHours: capability.repairAfterHours,
        })),
    ],
  };
}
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
  'ambulatory-consult-note': ['ambulatory-follow-up'],
  'ambulatory-progress-note': ['ambulatory-follow-up'],
  'bereavement-plan': ['bereavement-follow-up'],
  'chaplain-note': ['routine-visit'],
  'death-visit-summary': ['closure'],
  'discharge-summary': ['closure'],
  'diagnostic-imaging-report': ['diagnostic-study'],
  'emergency-department-note': ['emergency-evaluation'],
  'hope-assessment': ['initial', 'assessment-update'],
  'idg-note': ['interdisciplinary-review'],
  'idt-care-plan': ['interdisciplinary-review'],
  'inpatient-admission-history-physical': ['inpatient-admission'],
  'inpatient-progress-note': ['inpatient-round'],
  'laboratory-report': ['diagnostic-study'],
  'medical-social-work-note': ['routine-visit'],
  'mental-health-progress-note': ['routine-visit'],
  'medication-profile': ['profile-update'],
  'oasis-e2-assessment': ['initial', 'resumption-of-care', 'assessment-update'],
  'plan-of-care': ['care-plan-review'],
  'physical-therapy-evaluation': ['therapy-evaluation'],
  'physical-therapy-progress-note': ['routine-visit'],
  'prn-visit-note': ['prn-visit'],
  'procedure-note': ['procedure-event'],
  'psychiatry-initial-evaluation': ['psychiatric-evaluation'],
  recertification: ['recertification'],
  'referral-intake': ['initial'],
  'rn-visit-note': ['routine-visit'],
  'start-of-care-assessment': ['initial'],
  'therapy-visit-note': ['routine-visit'],
  'operative-note': ['operative-event'],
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

function authorFor(documentType: InitialDocumentType): StaffRole {
  switch (documentType) {
    case 'aide-visit-note':
      return 'aide';
    case 'chaplain-note':
      return 'chaplain';
    case 'medical-social-work-note':
      return 'medical-social-worker';
    case 'therapy-visit-note':
    case 'physical-therapy-evaluation':
    case 'physical-therapy-progress-note':
      return 'physical-therapist';
    case 'ambulatory-consult-note':
    case 'ambulatory-progress-note':
    case 'diagnostic-imaging-report':
    case 'emergency-department-note':
    case 'inpatient-admission-history-physical':
    case 'inpatient-progress-note':
    case 'laboratory-report':
    case 'mental-health-progress-note':
    case 'operative-note':
    case 'procedure-note':
    case 'psychiatry-initial-evaluation':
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
    case 'emergency-department-note':
    case 'diagnostic-imaging-report':
    case 'laboratory-report':
      return 0;
    case 'inpatient-admission-history-physical':
    case 'procedure-note':
      return 1;
    case 'operative-note':
      return 2;
    case 'inpatient-progress-note':
      return 3;
    case 'psychiatry-initial-evaluation':
      return 18;
    case 'ambulatory-consult-note':
    case 'physical-therapy-evaluation':
      return 21;
    case 'physical-therapy-progress-note':
    case 'mental-health-progress-note':
      return 28;
    case 'ambulatory-progress-note':
      return 35;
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

type VisitSchedule = NonNullable<ClinicalArchetypeDefinition['orders'][number]['visitSchedule']>;
type VisitScheduleSegment = VisitSchedule['segments'][number];

function visitsPerWeek(value: string | undefined): number {
  if (!value) return 1;
  const normalized = value.toLocaleLowerCase().trim();
  const named: Readonly<Record<string, number>> = {
    once: 1,
    twice: 2,
    'three times': 3,
    'four times': 4,
    'five times': 5,
    'six times': 6,
    'seven times': 7,
  };
  return named[normalized] ?? Number.parseInt(normalized, 10);
}

function legacyNursingSchedule(definition: ClinicalArchetypeDefinition): VisitSchedule | undefined {
  for (const order of definition.orders) {
    const text = `${order.name}. ${order.instructions}`;
    if (
      !/\b(?:rn|registered nurse|skilled nursing|nursing visits?|nurse(?:\s+visits?)?)\b/i.test(
        text,
      )
    )
      continue;
    const segments: VisitScheduleSegment[] = [];
    const pattern =
      /(?:(once|twice|(?:three|four|five|six|seven|\d+)\s+times?)\s+weekly|weekly|(\d+)\s*x\s*\/?\s*(?:wk|week))\s+for\s+(?:(?:the\s+)?following\s+)?(\d+)\s*(?:wks?|weeks?)/gi;
    for (const match of text.matchAll(pattern)) {
      const frequency = visitsPerWeek(match[1] ?? match[2]);
      const weeks = Number.parseInt(match[3] ?? '', 10);
      if (
        Number.isInteger(frequency) &&
        frequency >= 1 &&
        frequency <= 7 &&
        Number.isInteger(weeks) &&
        weeks >= 1 &&
        weeks <= 17
      ) {
        segments.push({ visitsPerWeek: frequency, weeks });
      }
    }
    if (segments.length) return { documentType: 'rn-visit-note', segments };
  }
  return undefined;
}

function profileVisitOccurrences(scenario: ScenarioSpecification): DocumentOccurrenceInput[] {
  const definition = scenario.patient.clinicalDefinition;
  if (!definition) return [];
  const typedSchedules = definition.orders.flatMap((order) =>
    order.visitSchedule ? [order.visitSchedule] : [],
  );
  if (typedSchedules.length > 1) {
    throw new Error('A generated clinical definition cannot repeat an RN visit schedule.');
  }
  const schedule = typedSchedules[0] ?? legacyNursingSchedule(definition);
  if (!schedule) return [];
  if (!scenario.documents.include.includes(schedule.documentType)) {
    throw new Error(
      `The ${schedule.documentType} visit schedule requires that document type in documents.include.`,
    );
  }
  const scheduledWeeks = schedule.segments.reduce((total, segment) => total + segment.weeks, 0);
  if (scheduledWeeks * 7 > scenario.episode.durationDays) {
    throw new Error(`The ${schedule.documentType} visit schedule exceeds the episode duration.`);
  }

  const occurrences: DocumentOccurrenceInput[] = [];
  let weekOffset = 0;
  for (const segment of schedule.segments) {
    for (let week = 0; week < segment.weeks; week += 1) {
      for (let visit = 0; visit < segment.visitsPerWeek; visit += 1) {
        const dayWithinWeek = Math.floor(((visit + 1) * 7) / (segment.visitsPerWeek + 1));
        const sequence = occurrences.length + 1;
        occurrences.push({
          occurrenceId: `${schedule.documentType}-scheduled-${String(sequence).padStart(2, '0')}`,
          documentType: schedule.documentType,
          eventType: 'routine-visit',
          dueAt: dateAt(
            scenario.episode.startDate,
            (weekOffset + week) * 7 + dayWithinWeek,
            '10:00:00',
          ),
        });
      }
    }
    weekOffset += segment.weeks;
  }
  return occurrences;
}

function obligationsFor(scenario: ScenarioSpecification): DocumentObligation[] {
  const scheduledByType = new Map<InitialDocumentType, DocumentOccurrenceInput[]>();
  const explicitlyScheduledTypes = new Set(
    (scenario.documents.occurrences ?? []).map((occurrence) => occurrence.documentType),
  );
  for (const occurrence of scenario.documents.occurrences ?? []) {
    const scheduled = scheduledByType.get(occurrence.documentType) ?? [];
    scheduled.push(occurrence);
    scheduledByType.set(occurrence.documentType, scheduled);
  }
  for (const occurrence of profileVisitOccurrences(scenario)) {
    if (explicitlyScheduledTypes.has(occurrence.documentType)) continue;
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
      if (new Set(scenario.documents.include).size !== scenario.documents.include.length) {
        throw new Error('documents.include must not contain duplicates.');
      }
      const targetRules = scenario.mistakes.map((mistake) => mistake.targetRule);
      if (new Set(targetRules).size !== targetRules.length) {
        throw new Error('mistakes.targetRule must not contain duplicates.');
      }
      const generatedArchetype = scenario.patient.archetype.startsWith('syn-archetype-');
      if (generatedArchetype && !scenario.patient.clinicalDefinition) {
        throw new Error(
          'A generated patient archetype requires its canonical clinical definition.',
        );
      }
      if (
        generatedArchetype &&
        scenario.patient.clinicalDefinition &&
        scenario.patient.archetype !==
          `syn-archetype-${sha256(scenario.patient.clinicalDefinition).slice(0, 12)}`
      ) {
        throw new Error(
          'The generated patient archetype identifier does not match its clinical definition.',
        );
      }
      if (!generatedArchetype && scenario.patient.clinicalDefinition) {
        throw new Error('A maintained patient archetype cannot override its clinical definition.');
      }
      const definition = scenario.patient.clinicalDefinition;
      if (definition) {
        const documentsMatch =
          definition.documentTypes.length === scenario.documents.include.length &&
          definition.documentTypes.every((documentType) =>
            scenario.documents.include.includes(documentType),
          );
        if (
          definition.program !== scenario.episode.program ||
          definition.sexAtBirth !== scenario.patient.sexAtBirth ||
          definition.ageRange[0] !== scenario.patient.ageRange[0] ||
          definition.ageRange[1] !== scenario.patient.ageRange[1] ||
          definition.complexity !== scenario.patient.complexity ||
          definition.episodeDurationDays !== scenario.episode.durationDays ||
          !documentsMatch
        ) {
          throw new Error(
            'The generated patient scenario must preserve its canonical program, demographics, duration, and document set.',
          );
        }
      }
      const hospiceArchetype = definition
        ? definition.program === 'hospice'
        : scenario.patient.archetype.startsWith('hospice-');
      if (hospiceArchetype !== (scenario.episode.program === 'hospice')) {
        throw new Error('Clinical archetype and episode program are incompatible.');
      }
    }

    assertOccurrenceSchedule(scenario);
    for (const mistake of scenario.mistakes) {
      const capability = targetedVariantCapabilityByRule.get(mistake.targetRule)!;
      const missingDocuments = [
        capability.triggerDocumentType,
        capability.comparisonDocumentType,
      ].filter((documentType) => !scenario.documents.include.includes(documentType));
      if (missingDocuments.length) {
        throw new Error(
          `${mistake.targetRule} is unavailable because documents.include omits ${missingDocuments.join(', ')}.`,
        );
      }
      if (mistake.mutation !== capability.mutation) {
        throw new Error(
          `${mistake.targetRule} requires mutation ${capability.mutation}, not ${mistake.mutation}.`,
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
