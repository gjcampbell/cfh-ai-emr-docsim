import type {
  CampaignPlan,
  ClinicalArchetypeDefinition,
  ClinicalArchetypeCandidate,
  ClinicalArchetypeDraftRecord,
  GenerationRunRecord,
  HumanReviewRecord,
  HumanReviewRole,
  HumanReviewTargetType,
  InitialDocumentType,
  MaintainedPatientClinicalModel,
  PatientClinicalModel,
  PatientProfileAuthoringRequest,
  PatientProfileAuthoringSuggestion,
  PatientProfileRecord,
  ProfileScenarioAuthoringRequest,
  RetentionArtifactDescriptor,
  RetentionEvaluation,
  RunBundleLocator,
  ScenarioAuthoringRequest,
  ScenarioSpecification,
  ServiceTelemetryEvent,
  ServiceWorkItem,
  StoredPatientProfileRecord,
  TargetedScenarioVariant,
  TargetedVariantAuthoringRequest,
  TargetedVariantAuthoringSuggestion,
  TargetedVariantRequest,
  TenantWorkspacePolicy,
} from '@synthetic-emr/contracts';
import {
  clinicalQuantity,
  sha256,
  stableStringify,
  syntheticId,
} from '@synthetic-emr/domain-kernel';
import type {
  CampaignSubmissionProvider,
  ClinicalArchetypeDraftRepository,
  HumanReviewRepository,
  LanguageModelProvider,
  RunRepository,
  RetentionEvaluationRepository,
  TelemetryProvider,
  TenantWorkspaceScope,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const targetDocuments: Readonly<
  Record<ScenarioSpecification['mistakes'][number]['targetRule'], readonly InitialDocumentType[]>
> = {
  'ALL-001': ['allergy-profile'],
  'DIS-001': ['discharge-summary'],
  'IDT-001': ['idt-care-plan'],
  'MED-001': ['medication-profile'],
  'ORD-001': ['active-orders'],
  'POC-001': ['plan-of-care'],
  'SIG-001': ['visit-signature-log'],
  'TMP-001': ['recertification'],
};

const modelKeywords: Readonly<Record<MaintainedPatientClinicalModel, readonly string[]>> = {
  'hospice-end-stage-dementia': ['dementia', 'memory', 'cognitive', 'hospice'],
  'hospice-metastatic-lung-cancer': ['cancer', 'lung', 'metastatic', 'hospice'],
  'older-adult-heart-failure-post-hospital': ['cardiac', 'cardiopulmonary', 'heart', 'hospital'],
  'post-stroke-home-health-rehabilitation': ['stroke', 'neurologic', 'rehabilitation'],
  'working-age-mvc-polytrauma-recovery': [
    'motor',
    'physical',
    'polytrauma',
    'therapy',
    'trauma',
    'young',
  ],
};

const maintainedClinicalModels: Readonly<
  Record<
    MaintainedPatientClinicalModel,
    {
      readonly conditionCode: string;
      readonly condition: string;
      readonly program: 'home-health' | 'hospice';
    }
  >
> = {
  'hospice-end-stage-dementia': {
    conditionCode: 'G30.9',
    condition: 'End-stage dementia',
    program: 'hospice',
  },
  'hospice-metastatic-lung-cancer': {
    conditionCode: 'C34.90',
    condition: 'Metastatic lung cancer',
    program: 'hospice',
  },
  'older-adult-heart-failure-post-hospital': {
    conditionCode: 'I50.9',
    condition: 'Heart failure after hospitalization',
    program: 'home-health',
  },
  'post-stroke-home-health-rehabilitation': {
    conditionCode: 'I63.9',
    condition: 'Post-stroke rehabilitation',
    program: 'home-health',
  },
  'working-age-mvc-polytrauma-recovery': {
    conditionCode: 'T07.XXXA',
    condition: 'Multisystem motor-vehicle trauma recovery',
    program: 'home-health',
  },
};

const homeHealthOnlyDocuments = new Set<InitialDocumentType>([
  'oasis-e2-assessment',
  'therapy-visit-note',
]);
const hospiceOnlyDocuments = new Set<InitialDocumentType>([
  'bereavement-plan',
  'chaplain-note',
  'death-visit-summary',
  'hope-assessment',
  'idg-note',
]);
const requiredDocuments: Readonly<
  Record<'home-health' | 'hospice', readonly InitialDocumentType[]>
> = {
  'home-health': [
    'active-orders',
    'allergy-profile',
    'discharge-summary',
    'medication-profile',
    'oasis-e2-assessment',
    'plan-of-care',
    'referral-intake',
    'rn-visit-note',
    'start-of-care-assessment',
  ],
  hospice: [
    'active-orders',
    'allergy-profile',
    'death-visit-summary',
    'discharge-summary',
    'hope-assessment',
    'idg-note',
    'medication-profile',
    'plan-of-care',
    'referral-intake',
    'rn-visit-note',
    'start-of-care-assessment',
  ],
};

function normalizedTokens(value: string): Set<string> {
  return new Set(
    value
      .toLocaleLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3),
  );
}

function lexicalSimilarity(left: string, right: string): number {
  const leftTokens = normalizedTokens(left);
  const rightTokens = normalizedTokens(right);
  const union = new Set([...leftTokens, ...rightTokens]);
  if (!union.size) return 0;
  return [...leftTokens].filter((token) => rightTokens.has(token)).length / union.size;
}

function assertClinicalDefinition(definition: ClinicalArchetypeDefinition): void {
  if (definition.ageRange[0] > definition.ageRange[1]) {
    throw new Error('The authored clinical definition has an invalid age range.');
  }
  const required = requiredDocuments[definition.program];
  const missing = required.filter(
    (documentType) => !definition.documentTypes.includes(documentType),
  );
  if (missing.length) {
    throw new Error(
      `The authored ${definition.program} definition is missing required documents: ${missing.join(', ')}.`,
    );
  }
  const incompatible = definition.documentTypes.filter((documentType) =>
    definition.program === 'hospice'
      ? homeHealthOnlyDocuments.has(documentType)
      : hospiceOnlyDocuments.has(documentType),
  );
  if (incompatible.length) {
    throw new Error(
      `The authored clinical definition includes program-incompatible documents: ${incompatible.join(', ')}.`,
    );
  }
  const medicationNames = definition.medications.map((medication) =>
    medication.name.toLocaleLowerCase(),
  );
  if (new Set(medicationNames).size !== medicationNames.length) {
    throw new Error('The authored clinical definition repeats a medication.');
  }
  const placeholderMedication = definition.medications.find((medication) =>
    /\b(?:drug|medication|placeholder|synthetic example|unknown)\b/i.test(medication.name),
  );
  if (placeholderMedication) {
    throw new Error(
      `Medication ${placeholderMedication.name} is not a real generic medication name.`,
    );
  }
  const invalidPrn = definition.medications.find(
    (medication) => medication.prn !== medication.frequency.includes('as-needed'),
  );
  if (invalidPrn) {
    throw new Error(`Medication ${invalidPrn.name} has inconsistent PRN instructions.`);
  }
  for (const medication of definition.medications) {
    clinicalQuantity(medication.dose.value, medication.dose.unit);
  }
  const orderNames = definition.orders.map((order) => order.name.toLocaleLowerCase());
  if (new Set(orderNames).size !== orderNames.length) {
    throw new Error('The authored clinical definition repeats an order.');
  }
  const scheduledDocumentTypes = definition.orders.flatMap((order) =>
    order.visitSchedule ? [order.visitSchedule.documentType] : [],
  );
  if (new Set(scheduledDocumentTypes).size !== scheduledDocumentTypes.length) {
    throw new Error('The authored clinical definition repeats a visit schedule.');
  }
  for (const order of definition.orders) {
    if (!order.visitSchedule) continue;
    if (!definition.documentTypes.includes(order.visitSchedule.documentType)) {
      throw new Error(
        `The authored ${order.visitSchedule.documentType} visit schedule requires that document type.`,
      );
    }
    const scheduledDays =
      order.visitSchedule.segments.reduce((total, segment) => total + segment.weeks, 0) * 7;
    if (scheduledDays > definition.episodeDurationDays) {
      throw new Error(
        `The authored ${order.visitSchedule.documentType} visit schedule exceeds the episode duration.`,
      );
    }
  }
  const carePlanProblems = definition.carePlanProblems.map((problem) =>
    problem.problem.toLocaleLowerCase(),
  );
  if (new Set(carePlanProblems).size !== carePlanProblems.length) {
    throw new Error('The authored clinical definition repeats a care-plan problem.');
  }
  const findingKeys = definition.assessmentFindings.map((finding) => finding.key);
  if (new Set(findingKeys).size !== findingKeys.length) {
    throw new Error('The authored clinical definition repeats an assessment finding key.');
  }
  for (const finding of definition.assessmentFindings) {
    if (finding.response.kind === 'quantity') {
      clinicalQuantity(finding.response.value, finding.response.unit);
    }
  }
}

export class DuplicateClinicalArchetypeError extends Error {}

const modelOutputUnsupportedKeywords = new Set([
  '$id',
  '$schema',
  'exclusiveMaximum',
  'exclusiveMinimum',
  'format',
  'maxItems',
  'maxLength',
  'maximum',
  'minItems',
  'minLength',
  'minimum',
  'pattern',
  'title',
  'uniqueItems',
]);

function modelOutputShapeSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(modelOutputShapeSchema);
  if (!value || typeof value !== 'object') return value;
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (modelOutputUnsupportedKeywords.has(key)) continue;
    output[key === 'oneOf' ? 'anyOf' : key] = modelOutputShapeSchema(child);
  }
  const typeOfLiteral = (literal: unknown): string => {
    if (literal === null) return 'null';
    if (Array.isArray(literal)) return 'array';
    return typeof literal === 'object' ? 'object' : typeof literal;
  };
  if (!output['type'] && 'const' in output) {
    output['type'] = typeOfLiteral(output['const']);
  }
  if (!output['type'] && Array.isArray(output['enum']) && output['enum'].length) {
    output['type'] = typeOfLiteral(output['enum'][0]);
  }
  return output;
}

function limited(value: string, maximum: number): string {
  return value.trim().slice(0, maximum).trimEnd();
}

function uniqueStrings<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function normalizePatientProfileSuggestion(
  suggestion: PatientProfileAuthoringSuggestion,
): PatientProfileAuthoringSuggestion {
  const definition = suggestion.clinicalDefinition;
  const usedFindingKeys = new Set<string>();
  const assessmentFindings = definition.assessmentFindings.slice(0, 60).map((finding, index) => {
    const base =
      finding.key
        .toLocaleLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 72) || `finding-${index + 1}`;
    let key = base;
    let duplicate = 2;
    while (usedFindingKeys.has(key)) {
      key = `${base.slice(0, 72)}-${duplicate}`;
      duplicate += 1;
    }
    usedFindingKeys.add(key);
    return {
      ...finding,
      key,
      label: limited(finding.label, 120),
      response:
        finding.response.kind === 'coded'
          ? { ...finding.response, display: limited(finding.response.display, 180) }
          : finding.response,
    };
  });
  const materialDifferences = uniqueStrings(
    suggestion.originality.materialDifferences.map((difference) => limited(difference, 180)),
  ).slice(0, 8);
  return {
    ...suggestion,
    description: limited(suggestion.description, 1_000),
    clinicalDefinition: {
      ...definition,
      primaryCondition: {
        ...definition.primaryCondition,
        display: limited(definition.primaryCondition.display, 120),
      },
      documentTypes: uniqueStrings([
        ...requiredDocuments[definition.program],
        ...definition.documentTypes,
      ]).slice(0, 21),
      medications: definition.medications.slice(0, 12).map((medication) => ({
        ...medication,
        name: limited(medication.name, 80),
        indication: limited(medication.indication, 120),
      })),
      orders: definition.orders.slice(0, 12).map((order) => ({
        name: limited(order.name, 100),
        instructions: limited(order.instructions, 240),
        indication: limited(order.indication, 120),
        ...(order.visitSchedule
          ? {
              visitSchedule: {
                documentType: order.visitSchedule.documentType,
                segments: order.visitSchedule.segments.slice(0, 8).map((segment) => ({
                  visitsPerWeek: segment.visitsPerWeek,
                  weeks: segment.weeks,
                })),
              },
            }
          : {}),
      })),
      carePlanProblems: definition.carePlanProblems.slice(0, 12).map((problem) => ({
        problem: limited(problem.problem, 120),
        goal: limited(problem.goal, 180),
        intervention: limited(problem.intervention, 240),
      })),
      assessmentFindings,
    },
    originality: {
      nearestExistingProfile: limited(suggestion.originality.nearestExistingProfile, 120),
      differentiationSummary: limited(suggestion.originality.differentiationSummary, 500),
      materialDifferences,
    },
  };
}

export function isPatientProfileRecord(
  value: StoredPatientProfileRecord,
): value is PatientProfileRecord {
  return 'profileId' in value;
}

function isMaintainedClinicalModel(
  value: PatientClinicalModel,
): value is MaintainedPatientClinicalModel {
  return value in modelKeywords;
}

function compatibleModel(
  legacy: ClinicalArchetypeDraftRecord,
  templates: readonly ScenarioSpecification[],
): PatientClinicalModel {
  const text =
    `${legacy.candidate.archetypeId} ${legacy.candidate.displayName} ${legacy.candidate.summary}`.toLowerCase();
  const requestedDocuments = new Set(legacy.candidate.documentObligations);
  const compatible = templates.filter((template) =>
    legacy.candidate.programs.includes(template.episode.program),
  );
  const candidates = compatible.length ? compatible : templates;
  const scored = candidates.map((template) => ({
    model: template.patient.archetype,
    score:
      template.documents.include.filter((documentType) => requestedDocuments.has(documentType))
        .length +
      (isMaintainedClinicalModel(template.patient.archetype)
        ? modelKeywords[template.patient.archetype].filter((keyword) => text.includes(keyword))
            .length * 6
        : 0),
  }));
  return (
    scored.sort(
      (left, right) => right.score - left.score || left.model.localeCompare(right.model),
    )[0]?.model ?? 'older-adult-heart-failure-post-hospital'
  );
}

export function normalizePatientProfile(
  stored: StoredPatientProfileRecord,
  templates: readonly ScenarioSpecification[],
): PatientProfileRecord {
  if (isPatientProfileRecord(stored)) return stored;
  const semanticProfile = {
    name: stored.candidate.displayName,
    description: stored.candidate.summary,
    clinicalModel: compatibleModel(stored, templates),
    ageRange: stored.candidate.ageRange,
    complexity: stored.candidate.complexity,
  } as const;
  const profileContentHash = sha256(semanticProfile);
  return {
    schemaVersion: '1.0',
    profileId: syntheticId('patient-profile', {
      legacyDraftId: stored.draftId,
      profileContentHash,
    }),
    tenantId: stored.tenantId,
    workspaceId: stored.workspaceId,
    revision: stored.revision,
    ...semanticProfile,
    profileContentHash,
    createdBy: stored.authoredBy,
    createdAt: stored.createdAt,
    synthetic: true,
    dataClassification: 'synthetic',
  };
}

function staffForDocuments(
  staff: ScenarioSpecification['staff'],
  documents: readonly InitialDocumentType[],
): ScenarioSpecification['staff'] {
  const requiredRoles = new Set(staff.map((actor) => actor.role));
  if (documents.includes('chaplain-note')) requiredRoles.add('chaplain');
  if (
    documents.some((documentType) =>
      [
        'physical-therapy-evaluation',
        'physical-therapy-progress-note',
        'therapy-visit-note',
      ].includes(documentType),
    )
  ) {
    requiredRoles.add('physical-therapist');
  }
  if (documents.includes('medical-social-work-note')) requiredRoles.add('medical-social-worker');
  if (documents.includes('aide-visit-note')) requiredRoles.add('aide');
  const additions = [...requiredRoles]
    .filter((role) => !staff.some((actor) => actor.role === role))
    .map((role) => ({
      actorId: `profile-${role}`,
      role,
      documentationStyle: role === 'physician' ? ('brief' as const) : ('concise' as const),
    }));
  return [...staff, ...additions];
}

function telemetryEvent(
  operation: ServiceTelemetryEvent['operation'],
  scope: TenantWorkspaceScope,
  occurredAt: string,
  correlationId: string,
  attributes: ServiceTelemetryEvent['attributes'],
): ServiceTelemetryEvent {
  return {
    eventId: syntheticId('telemetry-event', { operation, scope, occurredAt, correlationId }),
    ...scope,
    operation,
    occurredAt,
    correlationId,
    attributes,
    dataClassification: 'operational-metadata',
  };
}

export function createTargetedVariantRequest(input: {
  readonly name: string;
  readonly explanation: string;
  readonly baseGenerationRunRecordId: string;
  readonly baseRunId: string;
  readonly triggerDocumentId?: string;
  readonly comparisonDocumentId?: string;
  readonly targetRuleIds: TargetedVariantRequest['targetRuleIds'];
  readonly requestedBy: string;
  readonly requestedAt: string;
}): TargetedVariantRequest {
  if (Boolean(input.triggerDocumentId) !== Boolean(input.comparisonDocumentId)) {
    throw new Error('Trigger and comparison document IDs must be supplied together.');
  }
  const name = input.name.trim();
  const explanation = input.explanation.trim();
  const targetRuleIds = [...new Set(input.targetRuleIds)].sort();
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'failure';
  const identity = {
    name,
    explanation,
    baseGenerationRunRecordId: input.baseGenerationRunRecordId,
    baseRunId: input.baseRunId,
    ...(input.triggerDocumentId && input.comparisonDocumentId
      ? {
          triggerDocumentId: input.triggerDocumentId,
          comparisonDocumentId: input.comparisonDocumentId,
        }
      : {}),
    targetRuleIds,
    requestedBy: input.requestedBy,
    requestedAt: input.requestedAt,
  };
  return {
    schemaVersion: '1.0',
    variantId: `targeted-${slug}-${sha256(identity).slice(0, 12)}` as TargetedScenarioVariant,
    kind: 'targeted-failure',
    name,
    explanation,
    baseGenerationRunRecordId: input.baseGenerationRunRecordId,
    baseRunId: input.baseRunId,
    ...(input.triggerDocumentId && input.comparisonDocumentId
      ? {
          triggerDocumentId: input.triggerDocumentId,
          comparisonDocumentId: input.comparisonDocumentId,
        }
      : {}),
    targetRuleIds,
    requestedBy: input.requestedBy,
    requestedAt: input.requestedAt,
    immutable: true,
  };
}

export interface AuthoringAssistantPromptAsset {
  readonly id:
    | 'patient-profile-authoring'
    | 'profile-scenario-authoring'
    | 'scenario-authoring'
    | 'targeted-variant-authoring';
  readonly version: '1.0.0' | '1.0.1' | '1.0.2';
  readonly content: string;
}

export interface AvailableTargetedFailure {
  readonly ruleId: TargetedVariantRequest['targetRuleIds'][number];
  readonly mutation: string;
}

export class AuthoringAssistantService {
  public constructor(
    private readonly provider: LanguageModelProvider,
    private readonly patientProfilePrompt: AuthoringAssistantPromptAsset,
    private readonly scenarioPrompt: AuthoringAssistantPromptAsset,
    private readonly profileScenarioPrompt: AuthoringAssistantPromptAsset,
    private readonly targetedVariantPrompt: AuthoringAssistantPromptAsset,
    private readonly schemas: SchemaRegistry,
    private readonly compileScenario: (scenario: unknown) => void,
    private readonly timeoutMs: number,
  ) {}

  async draftPatientProfile(
    request: PatientProfileAuthoringRequest,
    templates: readonly ScenarioSpecification[],
    existingProfiles: readonly PatientProfileRecord[] = [],
  ): Promise<PatientProfileAuthoringSuggestion> {
    this.schemas.assert(SchemaIds.patientProfileAuthoringRequest, request);
    const existingArchetypes = [
      ...Object.entries(maintainedClinicalModels).map(([clinicalModel, model]) => ({
        profileName: clinicalModel,
        description: model.condition,
        program: model.program,
        primaryCondition: { icd10Code: model.conditionCode, display: model.condition },
      })),
      ...existingProfiles.map((profile) => ({
        profileName: profile.name,
        description: profile.description,
        program:
          profile.clinicalDefinition?.program ??
          templates.find((template) => template.patient.archetype === profile.clinicalModel)
            ?.episode.program ??
          'home-health',
        primaryCondition: profile.clinicalDefinition?.primaryCondition ?? null,
        medicationNames:
          profile.clinicalDefinition?.medications.map((medication) => medication.name) ?? [],
        orderNames: profile.clinicalDefinition?.orders.map((order) => order.name) ?? [],
        carePlanProblems:
          profile.clinicalDefinition?.carePlanProblems.map((problem) => problem.problem) ?? [],
      })),
    ];
    const structuredInput = {
      request,
      existingArchetypes,
      requiredDocumentsByProgram: requiredDocuments,
    };
    const outputSchema = this.schemas.schema(SchemaIds.patientProfileAuthoringSuggestion);
    const outputProperties = outputSchema['properties'] as Record<string, unknown>;
    outputProperties['clinicalDefinition'] = this.schemas.schema(
      SchemaIds.clinicalArchetypeDefinition,
    );
    const response = await this.provider.generateStructured<PatientProfileAuthoringSuggestion>({
      taskType: 'patient-profile-authoring',
      promptTemplateId: this.patientProfilePrompt.id,
      promptTemplateVersion: this.patientProfilePrompt.version,
      prompt: `${this.patientProfilePrompt.content}\n\nPATIENT PROFILE REQUEST JSON:\n${stableStringify(structuredInput)}`,
      structuredInput,
      inputArtifactHashes: [sha256(structuredInput)],
      outputSchema: modelOutputShapeSchema(outputSchema) as Record<string, unknown>,
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    const suggestion = normalizePatientProfileSuggestion(response.value);
    this.schemas.assert(SchemaIds.patientProfileAuthoringSuggestion, suggestion);
    assertClinicalDefinition(suggestion.clinicalDefinition);
    return suggestion;
  }

  async draftScenario(request: ScenarioAuthoringRequest): Promise<ScenarioSpecification> {
    this.schemas.assert(SchemaIds.scenarioAuthoringRequest, request);
    if (request.scenario.variants.length !== 1 || request.scenario.variants[0] !== 'base') {
      throw new Error(
        'Assisted scenario authoring requires an immutable base-only starting point.',
      );
    }
    const response = await this.provider.generateStructured<{ readonly scenarioJson: string }>({
      taskType: 'scenario-authoring',
      promptTemplateId: this.scenarioPrompt.id,
      promptTemplateVersion: this.scenarioPrompt.version,
      prompt: `${this.scenarioPrompt.content}\n\nAUTHORING REQUEST JSON:\n${stableStringify(request)}`,
      structuredInput: request,
      inputArtifactHashes: [sha256(request.scenario)],
      outputSchema: this.schemas.schema(SchemaIds.scenarioAuthoringModelResult),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    let scenario: ScenarioSpecification;
    try {
      const value = JSON.parse(response.value.scenarioJson) as ScenarioSpecification;
      scenario = {
        ...value,
        documents: {
          ...value.documents,
          vendorProfile: request.scenario.documents.vendorProfile,
        },
      };
    } catch {
      throw new Error('The authoring assistant returned invalid scenario JSON.');
    }
    this.schemas.assert(SchemaIds.scenario, scenario);
    if (
      scenario.scenarioId !== request.scenario.scenarioId ||
      scenario.seed !== request.scenario.seed
    ) {
      throw new Error('The authoring assistant changed the operator-controlled scenario identity.');
    }
    if (scenario.variants.length !== 1 || scenario.variants[0] !== 'base') {
      throw new Error('The authoring assistant may only return an immutable base scenario.');
    }
    this.compileScenario(scenario);
    return scenario;
  }

  async draftScenarioFromProfile(
    request: ProfileScenarioAuthoringRequest,
    profile: PatientProfileRecord,
  ): Promise<ScenarioSpecification> {
    this.schemas.assert(SchemaIds.profileScenarioAuthoringRequest, request);
    this.schemas.assert(SchemaIds.patientProfileRecord, profile);
    if (request.scenario.variants.length !== 1 || request.scenario.variants[0] !== 'base') {
      throw new ProfileScenarioAuthoringError(
        'Profile-assisted authoring requires an immutable base-only starting point.',
      );
    }
    const profileProgram =
      profile.clinicalDefinition?.program ??
      (profile.clinicalModel.startsWith('hospice-') ? 'hospice' : 'home-health');
    if (profileProgram !== request.scenario.episode.program) {
      throw new ProfileScenarioAuthoringError(
        `The selected profile does not include the ${request.scenario.episode.program} program.`,
      );
    }
    const controlledDocuments =
      profile.clinicalDefinition?.documentTypes ?? request.scenario.documents.include;
    const controlledMistakes = request.scenario.mistakes.filter((mistake) =>
      targetDocuments[mistake.targetRule].every((documentType) =>
        controlledDocuments.includes(documentType),
      ),
    );
    const sourceProfile = (): NonNullable<ScenarioSpecification['sourceProfile']> => ({
      profileId: profile.profileId,
      revision: profile.revision,
      profileContentHash: profile.profileContentHash,
      name: profile.name,
      description: profile.description,
    });
    const controlledScenario: ScenarioSpecification = {
      ...request.scenario,
      patient: {
        ...request.scenario.patient,
        archetype: profile.clinicalModel,
        ageRange: profile.ageRange,
        complexity: profile.complexity,
        ...(profile.clinicalDefinition
          ? { sexAtBirth: profile.clinicalDefinition.sexAtBirth }
          : {}),
        ...(profile.clinicalDefinition ? { clinicalDefinition: profile.clinicalDefinition } : {}),
      },
      episode: {
        ...request.scenario.episode,
        ...(profile.clinicalDefinition
          ? { durationDays: profile.clinicalDefinition.episodeDurationDays }
          : {}),
      },
      staff: staffForDocuments(request.scenario.staff, controlledDocuments),
      documents: {
        vendorProfile: request.scenario.documents.vendorProfile,
        include: controlledDocuments,
        ...(request.scenario.documents.occurrences
          ? { occurrences: request.scenario.documents.occurrences }
          : {}),
      },
      mistakes: controlledMistakes,
      sourceProfile: sourceProfile(),
    };
    this.schemas.assert(SchemaIds.scenario, controlledScenario);
    this.compileScenario(controlledScenario);
    const controlledInput = {
      ...request,
      patientProfile: profile,
      scenario: controlledScenario,
    };
    const response = await this.provider.generateStructured<{ readonly scenarioJson: string }>({
      taskType: 'scenario-authoring',
      promptTemplateId: this.profileScenarioPrompt.id,
      promptTemplateVersion: this.profileScenarioPrompt.version,
      prompt: `${this.profileScenarioPrompt.content}\n\nPROFILE AUTHORING REQUEST JSON:\n${stableStringify(controlledInput)}`,
      structuredInput: controlledInput,
      inputArtifactHashes: [profile.profileContentHash, sha256(controlledScenario)],
      outputSchema: this.schemas.schema(SchemaIds.scenarioAuthoringModelResult),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    let scenario: ScenarioSpecification;
    try {
      const value = JSON.parse(response.value.scenarioJson) as ScenarioSpecification;
      scenario = {
        ...value,
        // Mistake definitions are compiler-owned targets for later, explicitly requested
        // variants. They do not mean that the immutable base contains those failures, and an
        // authoring model must not remove or rewrite them while drafting the base scenario.
        mistakes: controlledScenario.mistakes,
        patient: controlledScenario.patient,
        staff: staffForDocuments(value.staff ?? controlledScenario.staff, controlledDocuments),
        documents: {
          include: controlledDocuments,
          vendorProfile: controlledScenario.documents.vendorProfile,
          ...(value.documents?.occurrences
            ? {
                occurrences: value.documents.occurrences.filter((occurrence) =>
                  controlledDocuments.includes(occurrence.documentType),
                ),
              }
            : {}),
        },
        sourceProfile: sourceProfile(),
      };
    } catch {
      throw new Error('The profile authoring assistant returned invalid scenario JSON.');
    }
    this.schemas.assert(SchemaIds.scenario, scenario);
    if (
      scenario.scenarioId !== request.scenario.scenarioId ||
      scenario.seed !== request.scenario.seed
    ) {
      throw new Error(
        'The profile authoring assistant changed the operator-controlled scenario identity.',
      );
    }
    if (scenario.patient.archetype !== controlledScenario.patient.archetype) {
      throw new Error(
        'The profile authoring assistant changed the profile clinical implementation.',
      );
    }
    if (scenario.episode.program !== request.scenario.episode.program) {
      throw new Error('The profile authoring assistant changed the controlled episode program.');
    }
    if (
      scenario.patient.ageRange[0] !== profile.ageRange[0] ||
      scenario.patient.ageRange[1] !== profile.ageRange[1] ||
      scenario.patient.complexity !== profile.complexity
    ) {
      throw new Error(
        'The profile authoring assistant changed immutable patient-profile constraints.',
      );
    }
    if (scenario.variants.length !== 1 || scenario.variants[0] !== 'base') {
      throw new Error(
        'The profile authoring assistant may only return an immutable base scenario.',
      );
    }
    const changedDocuments =
      scenario.documents.include.length !== controlledDocuments.length ||
      scenario.documents.include.some(
        (documentType) => !controlledDocuments.includes(documentType),
      );
    if (changedDocuments) {
      throw new Error('The profile authoring assistant changed the profile-selected document set.');
    }
    this.compileScenario(scenario);
    return scenario;
  }

  async suggestTargetedVariant(input: {
    readonly request: TargetedVariantAuthoringRequest;
    readonly availableFailures: readonly AvailableTargetedFailure[];
  }): Promise<TargetedVariantAuthoringSuggestion> {
    this.schemas.assert(SchemaIds.targetedVariantAuthoringRequest, input.request);
    if (!input.availableFailures.length) {
      throw new Error('The base scenario does not declare any targeted failures.');
    }
    const controlledInput = {
      instruction: input.request.instruction,
      availableFailures: input.availableFailures,
    };
    const response = await this.provider.generateStructured<TargetedVariantAuthoringSuggestion>({
      taskType: 'targeted-variant-authoring',
      promptTemplateId: this.targetedVariantPrompt.id,
      promptTemplateVersion: this.targetedVariantPrompt.version,
      prompt: `${this.targetedVariantPrompt.content}\n\nCONTROLLED REQUEST JSON:\n${stableStringify(controlledInput)}`,
      structuredInput: controlledInput,
      inputArtifactHashes: [sha256(controlledInput)],
      outputSchema: this.schemas.schema(SchemaIds.targetedVariantAuthoringSuggestion),
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    this.schemas.assert(SchemaIds.targetedVariantAuthoringSuggestion, response.value);
    if (new Set(response.value.targetRuleIds).size !== response.value.targetRuleIds.length) {
      throw new Error('The authoring assistant repeated a targeted failure rule.');
    }
    const availableRuleIds = new Set(input.availableFailures.map((failure) => failure.ruleId));
    const unavailable = response.value.targetRuleIds.filter(
      (ruleId) => !availableRuleIds.has(ruleId),
    );
    if (unavailable.length) {
      throw new Error(
        `The authoring assistant selected unavailable failures: ${unavailable.join(', ')}.`,
      );
    }
    return response.value;
  }
}

export class ProfileScenarioAuthoringError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ProfileScenarioAuthoringError';
  }
}

export class CampaignPlanningService {
  public constructor(
    private readonly submissions: CampaignSubmissionProvider,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async planAndEnqueue(request: {
    readonly policy: TenantWorkspacePolicy;
    readonly scenarios: readonly ScenarioSpecification[];
    readonly createdAt: string;
    readonly createdBy: string;
    readonly idempotencyKey: string;
    readonly targetedVariantRequest?: TargetedVariantRequest;
  }): Promise<CampaignPlan> {
    this.schemas.assert(SchemaIds.tenantWorkspacePolicy, request.policy);
    if (!request.scenarios.length) throw new Error('A campaign requires at least one scenario.');
    if (request.scenarios.length > request.policy.maximumScenariosPerCampaign) {
      throw new Error('Campaign exceeds the tenant workspace scenario limit.');
    }
    if (request.targetedVariantRequest && request.scenarios.length !== 1) {
      throw new Error('A targeted variant request must derive from exactly one base scenario.');
    }
    if (request.targetedVariantRequest) {
      this.schemas.assert(SchemaIds.targetedVariantRequest, request.targetedVariantRequest);
      const availableRules = new Set(
        request.scenarios[0]!.mistakes.map((mistake) => mistake.targetRule),
      );
      const unavailable = request.targetedVariantRequest.targetRuleIds.filter(
        (ruleId) => !availableRules.has(ruleId),
      );
      if (unavailable.length) {
        throw new Error(
          `Targeted variant requests unavailable scenario failures: ${unavailable.join(', ')}.`,
        );
      }
    }
    const scenarioIds = request.scenarios.map((scenario) => scenario.scenarioId);
    if (new Set(scenarioIds).size !== scenarioIds.length) {
      throw new Error('Campaign scenario IDs must be unique.');
    }
    for (const scenario of request.scenarios) {
      this.schemas.assert(SchemaIds.scenario, scenario);
      if (scenario.dataClassification !== 'synthetic') {
        throw new Error(`Campaign scenario ${scenario.scenarioId} is not synthetic.`);
      }
      const forbiddenFormats = scenario.outputs.formats.filter(
        (format) => !request.policy.allowedOutputFormats.includes(format),
      );
      if (forbiddenFormats.length) {
        throw new Error(
          `Scenario ${scenario.scenarioId} requests disallowed formats: ${forbiddenFormats.join(', ')}.`,
        );
      }
    }
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(request.idempotencyKey)) {
      throw new Error('Campaign Idempotency-Key format is invalid.');
    }
    const identity = {
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      idempotencyKey: request.idempotencyKey,
    };
    const campaignId = syntheticId('campaign', identity);
    const requestContentHash = sha256({
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      createdBy: request.createdBy,
      scenarios: request.scenarios,
      targetedVariantIntent: request.targetedVariantRequest
        ? {
            name: request.targetedVariantRequest.name,
            explanation: request.targetedVariantRequest.explanation,
            baseGenerationRunRecordId: request.targetedVariantRequest.baseGenerationRunRecordId,
            baseRunId: request.targetedVariantRequest.baseRunId,
            ...(request.targetedVariantRequest.triggerDocumentId &&
            request.targetedVariantRequest.comparisonDocumentId
              ? {
                  triggerDocumentId: request.targetedVariantRequest.triggerDocumentId,
                  comparisonDocumentId: request.targetedVariantRequest.comparisonDocumentId,
                }
              : {}),
            targetRuleIds: request.targetedVariantRequest.targetRuleIds,
            requestedBy: request.targetedVariantRequest.requestedBy,
          }
        : null,
    });
    const scenarioItems = request.scenarios.map((scenario, index) => {
      const scenarioContentHash = sha256(scenario);
      return {
        workItemId: syntheticId('work-item', { campaignId, scenarioContentHash }),
        scenarioId: scenario.scenarioId,
        scenarioContentHash,
        scenario,
        variants: request.targetedVariantRequest
          ? [request.targetedVariantRequest.variantId]
          : [...scenario.variants],
        ...(request.targetedVariantRequest
          ? { targetedVariantRequest: request.targetedVariantRequest }
          : {}),
        outputFormats: [...scenario.outputs.formats],
        priority: request.scenarios.length - index,
        idempotencyKey: sha256({
          tenantId: request.policy.tenantId,
          workspaceId: request.policy.workspaceId,
          campaignId,
          scenarioContentHash,
        }),
      };
    });
    const planWithoutHash = {
      schemaVersion: '1.0' as const,
      campaignId,
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      createdAt: request.createdAt,
      createdBy: request.createdBy,
      requestIdempotencyKey: request.idempotencyKey,
      status: 'planned' as const,
      dataClassification: 'synthetic' as const,
      maximumConcurrency: Math.min(request.policy.maximumConcurrentJobs, scenarioItems.length),
      scenarios: scenarioItems,
      requestContentHash,
    };
    const plan: CampaignPlan = {
      ...planWithoutHash,
      planContentHash: sha256(planWithoutHash),
    };
    this.schemas.assert(SchemaIds.campaignPlan, plan);
    const workItems: ServiceWorkItem[] = plan.scenarios.map((item) => ({
      schemaVersion: '1.0',
      workItemId: item.workItemId,
      campaignId: plan.campaignId,
      tenantId: plan.tenantId,
      workspaceId: plan.workspaceId,
      scenarioId: item.scenarioId,
      scenarioContentHash: item.scenarioContentHash,
      scenario: item.scenario,
      ...(item.targetedVariantRequest
        ? { targetedVariantRequest: item.targetedVariantRequest }
        : {}),
      idempotencyKey: item.idempotencyKey,
      priority: item.priority,
      status: 'queued',
      attempt: 0,
      maximumAttempts: request.policy.maximumAttempts,
      availableAt: request.createdAt,
      lease: null,
      resultRunIds: [],
      lastError: null,
      createdAt: request.createdAt,
      updatedAt: request.createdAt,
    }));
    for (const workItem of workItems) this.schemas.assert(SchemaIds.serviceWorkItem, workItem);
    const submitted = await this.submissions.submit(plan, workItems);
    await this.telemetry.record(
      telemetryEvent('campaign-planned', plan, request.createdAt, plan.campaignId, {
        campaignId: plan.campaignId,
        scenarioCount: plan.scenarios.length,
      }),
    );
    return submitted.plan;
  }
}

export class PatientProfileService {
  public constructor(
    private readonly drafts: ClinicalArchetypeDraftRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
    private readonly templates: readonly ScenarioSpecification[],
  ) {}

  async create(request: {
    readonly scope: TenantWorkspaceScope;
    readonly authoringRequest: PatientProfileAuthoringRequest;
    readonly suggestion: PatientProfileAuthoringSuggestion;
    readonly createdBy: string;
    readonly createdAt: string;
  }): Promise<PatientProfileRecord> {
    this.schemas.assert(SchemaIds.patientProfileAuthoringRequest, request.authoringRequest);
    this.schemas.assert(SchemaIds.patientProfileAuthoringSuggestion, request.suggestion);
    const clinicalDefinition = request.suggestion.clinicalDefinition;
    assertClinicalDefinition(clinicalDefinition);
    const clinicalModel = `syn-archetype-${sha256(clinicalDefinition).slice(0, 12)}` as const;
    const semanticProfile = {
      name: request.authoringRequest.name.trim(),
      description: request.suggestion.description.trim(),
      clinicalModel,
      ageRange: clinicalDefinition.ageRange,
      complexity: clinicalDefinition.complexity,
      clinicalDefinition,
    } as const;
    const profileContentHash = sha256(semanticProfile);
    const existing = (await this.drafts.list(request.scope)).map((stored) =>
      normalizePatientProfile(stored, this.templates),
    );
    const normalizedName = semanticProfile.name.toLocaleLowerCase();
    const unchanged = existing.find(
      (profile) =>
        profile.name.toLocaleLowerCase() === normalizedName &&
        profile.profileContentHash === profileContentHash,
    );
    if (unchanged) return unchanged;
    const duplicateName = existing.find(
      (profile) => profile.name.toLocaleLowerCase() === normalizedName,
    );
    if (duplicateName) {
      throw new DuplicateClinicalArchetypeError(
        `A patient profile named ${duplicateName.name} already exists. Choose a distinct memorable name.`,
      );
    }
    const exactCondition = [
      ...Object.entries(maintainedClinicalModels).map(([name, model]) => ({
        name,
        code: model.conditionCode,
      })),
      ...existing
        .filter((profile) => profile.clinicalDefinition)
        .map((profile) => ({
          name: profile.name,
          code: profile.clinicalDefinition!.primaryCondition.icd10Code,
        })),
    ].find(
      (candidate) =>
        candidate.code.toLocaleUpperCase() ===
        clinicalDefinition.primaryCondition.icd10Code.toLocaleUpperCase(),
    );
    if (exactCondition) {
      throw new DuplicateClinicalArchetypeError(
        `This clinical definition duplicates the primary condition used by ${exactCondition.name}. Try a materially different patient concept.`,
      );
    }
    const similarCondition = [
      ...Object.entries(maintainedClinicalModels).map(([name, model]) => ({
        name,
        display: model.condition,
      })),
      ...existing
        .filter((profile) => profile.clinicalDefinition)
        .map((profile) => ({
          name: profile.name,
          display: profile.clinicalDefinition!.primaryCondition.display,
        })),
    ].find(
      (candidate) =>
        lexicalSimilarity(candidate.display, clinicalDefinition.primaryCondition.display) >= 0.6,
    );
    if (similarCondition) {
      throw new DuplicateClinicalArchetypeError(
        `This primary condition is too similar to ${similarCondition.name}. Try a materially different patient concept.`,
      );
    }
    const candidateText = `${semanticProfile.name} ${semanticProfile.description} ${clinicalDefinition.primaryCondition.display}`;
    const nearDuplicate = existing.find(
      (profile) =>
        lexicalSimilarity(
          candidateText,
          `${profile.name} ${profile.description} ${profile.clinicalDefinition?.primaryCondition.display ?? ''}`,
        ) >= 0.72,
    );
    if (nearDuplicate) {
      throw new DuplicateClinicalArchetypeError(
        `This patient is too similar to ${nearDuplicate.name}. Try a more distinct care need or condition.`,
      );
    }
    const revision =
      Math.max(
        0,
        ...existing
          .filter((profile) => profile.name.toLocaleLowerCase() === normalizedName)
          .map((profile) => profile.revision),
      ) + 1;
    const record: PatientProfileRecord = {
      schemaVersion: '1.0',
      profileId: syntheticId('patient-profile', {
        ...request.scope,
        name: normalizedName,
        revision,
        profileContentHash,
      }),
      ...request.scope,
      revision,
      ...semanticProfile,
      profileContentHash,
      createdBy: request.createdBy,
      createdAt: request.createdAt,
      synthetic: true,
      dataClassification: 'synthetic',
    };
    this.schemas.assert(SchemaIds.patientProfileRecord, record);
    await this.drafts.save(record);
    await this.telemetry.record(
      telemetryEvent(
        'patient-profile-created',
        request.scope,
        request.createdAt,
        record.profileId,
        {
          profileId: record.profileId,
          name: record.name,
          revision: record.revision,
        },
      ),
    );
    return record;
  }
}

function rolesFor(targetType: HumanReviewTargetType): readonly HumanReviewRole[] {
  return targetType === 'vendor-profile' ? ['legal'] : ['clinical', 'visual'];
}

export class HumanReviewService {
  public constructor(
    private readonly reviews: HumanReviewRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async submit(request: {
    readonly scope: TenantWorkspaceScope;
    readonly targetType: HumanReviewTargetType;
    readonly targetId: string;
    readonly targetContentHash: string;
    readonly submittedBy: string;
    readonly submittedAt: string;
  }): Promise<HumanReviewRecord> {
    const record: HumanReviewRecord = {
      schemaVersion: '1.0',
      reviewId: syntheticId('review', {
        ...request.scope,
        targetType: request.targetType,
        targetId: request.targetId,
        targetContentHash: request.targetContentHash,
      }),
      ...request.scope,
      targetType: request.targetType,
      targetId: request.targetId,
      targetContentHash: request.targetContentHash,
      submittedBy: request.submittedBy,
      submittedAt: request.submittedAt,
      requiredRoles: rolesFor(request.targetType),
      decisions: [],
      status: 'pending',
      synthetic: true,
    };
    this.schemas.assert(SchemaIds.humanReviewRecord, record);
    await this.reviews.save(record);
    await this.telemetry.record(
      telemetryEvent('review-submitted', request.scope, request.submittedAt, record.reviewId, {
        reviewId: record.reviewId,
        targetType: record.targetType,
      }),
    );
    return record;
  }

  async decide(request: {
    readonly scope: TenantWorkspaceScope;
    readonly reviewId: string;
    readonly role: HumanReviewRole;
    readonly reviewerId: string;
    readonly disposition: 'approved' | 'rejected';
    readonly comment: string;
    readonly decidedAt: string;
  }): Promise<HumanReviewRecord> {
    const existing = await this.reviews.get(request.scope, request.reviewId);
    if (!existing) throw new Error(`Review ${request.reviewId} was not found in this workspace.`);
    if (existing.status !== 'pending') throw new Error('A completed review cannot be changed.');
    if (!existing.requiredRoles.includes(request.role)) {
      throw new Error(`Review role ${request.role} is not required for this target.`);
    }
    if (existing.decisions.some((decision) => decision.role === request.role)) {
      throw new Error(`Review role ${request.role} already has a decision.`);
    }
    if (request.reviewerId.replace('syn-reviewer-', 'syn-user-') === existing.submittedBy) {
      throw new Error('A submitter cannot approve their own review target.');
    }
    const decisions = [
      ...existing.decisions,
      {
        decisionId: syntheticId('review-decision', {
          reviewId: existing.reviewId,
          role: request.role,
          reviewerId: request.reviewerId,
          decidedAt: request.decidedAt,
        }),
        role: request.role,
        reviewerId: request.reviewerId,
        disposition: request.disposition,
        comment: request.comment,
        decidedAt: request.decidedAt,
      },
    ];
    const status = decisions.some((decision) => decision.disposition === 'rejected')
      ? 'rejected'
      : existing.requiredRoles.every((role) =>
            decisions.some(
              (decision) => decision.role === role && decision.disposition === 'approved',
            ),
          )
        ? 'approved'
        : 'pending';
    const updated: HumanReviewRecord = { ...existing, decisions, status };
    this.schemas.assert(SchemaIds.humanReviewRecord, updated);
    await this.reviews.save(updated);
    await this.telemetry.record(
      telemetryEvent('review-decided', request.scope, request.decidedAt, existing.reviewId, {
        disposition: request.disposition,
        reviewId: existing.reviewId,
        role: request.role,
        status,
      }),
    );
    return updated;
  }
}

export class RetentionPlanningService {
  public constructor(
    private readonly evaluations: RetentionEvaluationRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async evaluate(request: {
    readonly policy: TenantWorkspacePolicy;
    readonly artifacts: readonly RetentionArtifactDescriptor[];
    readonly evaluatedAt: string;
  }): Promise<RetentionEvaluation> {
    this.schemas.assert(SchemaIds.tenantWorkspacePolicy, request.policy);
    const threshold =
      Date.parse(request.evaluatedAt) - request.policy.artifactRetentionDays * 24 * 60 * 60 * 1000;
    const decisions = request.artifacts.map((artifact) => {
      const legalHold = request.policy.legalHold || artifact.legalHold;
      const pendingReview = !['approved', 'not-required'].includes(artifact.humanReviewStatus);
      const expired = Date.parse(artifact.createdAt) < threshold;
      if (legalHold)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'legal-hold' as const,
        };
      if (pendingReview)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'pending-human-review' as const,
        };
      if (!expired)
        return {
          artifactId: artifact.artifactId,
          action: 'retain' as const,
          reason: 'retention-period-active' as const,
        };
      return {
        artifactId: artifact.artifactId,
        action: 'delete-eligible' as const,
        reason: 'approved-retention-expired' as const,
      };
    });
    const evaluation: RetentionEvaluation = {
      schemaVersion: '1.0',
      evaluationId: syntheticId('retention-evaluation', {
        tenantId: request.policy.tenantId,
        workspaceId: request.policy.workspaceId,
        evaluatedAt: request.evaluatedAt,
        artifacts: request.artifacts.map((artifact) => artifact.artifactId),
      }),
      tenantId: request.policy.tenantId,
      workspaceId: request.policy.workspaceId,
      evaluatedAt: request.evaluatedAt,
      policyRetentionDays: request.policy.artifactRetentionDays,
      dryRun: true,
      decisions,
    };
    this.schemas.assert(SchemaIds.retentionEvaluation, evaluation);
    await this.evaluations.save(evaluation);
    await this.telemetry.record(
      telemetryEvent(
        'retention-evaluated',
        request.policy,
        request.evaluatedAt,
        evaluation.evaluationId,
        {
          artifactCount: decisions.length,
          deleteEligibleCount: decisions.filter((decision) => decision.action === 'delete-eligible')
            .length,
          dryRun: true,
        },
      ),
    );
    return evaluation;
  }
}

export interface ClaimedGenerationWork {
  readonly item: ServiceWorkItem;
  readonly run: GenerationRunRecord;
}

export function generationRunRecordId(workItemId: string): string {
  return syntheticId('generation-run-record', { workItemId });
}

export function queuedGenerationRunRecord(item: ServiceWorkItem): GenerationRunRecord {
  return {
    schemaVersion: '1.0',
    generationRunRecordId: generationRunRecordId(item.workItemId),
    campaignId: item.campaignId,
    workItemId: item.workItemId,
    tenantId: item.tenantId,
    workspaceId: item.workspaceId,
    scenarioId: item.scenarioId,
    scenarioContentHash: item.scenarioContentHash,
    ...(item.targetedVariantRequest ? { targetedVariantRequest: item.targetedVariantRequest } : {}),
    status: 'queued',
    requestedAt: item.createdAt,
    startedAt: null,
    completedAt: null,
    attempt: item.attempt,
    bundleLocators: [],
    lastError: item.lastError,
  };
}

export class GenerationWorkCoordinator {
  public constructor(
    private readonly queue: WorkQueue,
    private readonly runs: RunRepository,
    private readonly telemetry: TelemetryProvider,
    private readonly schemas: SchemaRegistry,
  ) {}

  async claim(request: {
    readonly scope: TenantWorkspaceScope;
    readonly workerId: string;
    readonly now: string;
    readonly leaseSeconds: number;
  }): Promise<ClaimedGenerationWork | null> {
    const recovered = await this.queue.recoverExpired(request.scope, request.now);
    if (recovered > 0) {
      await this.telemetry.record(
        telemetryEvent('work-recovered', request.scope, request.now, request.workerId, {
          recoveredCount: recovered,
          workerId: request.workerId,
        }),
      );
    }
    const item = await this.queue.claim(
      request.scope,
      request.workerId,
      request.now,
      request.leaseSeconds,
    );
    if (!item) return null;
    this.schemas.assert(SchemaIds.serviceWorkItem, item);
    const run: GenerationRunRecord = {
      schemaVersion: '1.0',
      generationRunRecordId: generationRunRecordId(item.workItemId),
      campaignId: item.campaignId,
      workItemId: item.workItemId,
      tenantId: item.tenantId,
      workspaceId: item.workspaceId,
      scenarioId: item.scenarioId,
      scenarioContentHash: item.scenarioContentHash,
      ...(item.targetedVariantRequest
        ? { targetedVariantRequest: item.targetedVariantRequest }
        : {}),
      status: 'running',
      requestedAt: item.createdAt,
      startedAt: request.now,
      completedAt: null,
      attempt: item.attempt,
      bundleLocators: [],
      lastError: null,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-leased', request.scope, request.now, run.generationRunRecordId, {
        attempt: item.attempt,
        campaignId: item.campaignId,
        workItemId: item.workItemId,
        workerId: request.workerId,
      }),
    );
    return { item, run };
  }

  async complete(request: {
    readonly claimed: ClaimedGenerationWork;
    readonly workerId: string;
    readonly now: string;
    readonly bundleLocators: readonly RunBundleLocator[];
  }): Promise<GenerationRunRecord> {
    const scope = request.claimed.item;
    const completedItem = await this.queue.complete(
      scope,
      request.claimed.item.workItemId,
      request.workerId,
      request.now,
      request.bundleLocators.map((locator) => locator.runId),
    );
    this.schemas.assert(SchemaIds.serviceWorkItem, completedItem);
    const run: GenerationRunRecord = {
      ...request.claimed.run,
      status: 'completed',
      completedAt: request.now,
      bundleLocators: request.bundleLocators,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-completed', scope, request.now, run.generationRunRecordId, {
        runCount: request.bundleLocators.length,
        workItemId: completedItem.workItemId,
      }),
    );
    return run;
  }

  async fail(request: {
    readonly claimed: ClaimedGenerationWork;
    readonly workerId: string;
    readonly now: string;
    readonly error: NonNullable<ServiceWorkItem['lastError']>;
  }): Promise<GenerationRunRecord> {
    const scope = request.claimed.item;
    const failedItem = await this.queue.fail(
      scope,
      request.claimed.item.workItemId,
      request.workerId,
      request.now,
      request.error,
    );
    this.schemas.assert(SchemaIds.serviceWorkItem, failedItem);
    const run: GenerationRunRecord = {
      ...request.claimed.run,
      status: 'failed',
      completedAt: request.now,
      lastError: request.error,
    };
    this.schemas.assert(SchemaIds.generationRunRecord, run);
    await this.runs.save(run);
    await this.telemetry.record(
      telemetryEvent('work-failed', scope, request.now, run.generationRunRecordId, {
        retryable: request.error.retryable,
        workItemId: failedItem.workItemId,
      }),
    );
    return run;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function coverageDashboardHtml(report: {
  readonly scenarioCount: number;
  readonly axes: {
    readonly programs: readonly string[];
    readonly documentTypes: readonly string[];
    readonly ruleIds: readonly string[];
    readonly outputFormats: readonly string[];
  };
  readonly gaps: readonly string[];
}): string {
  const cards = [
    ['Scenarios', report.scenarioCount],
    ['Programs', report.axes.programs.length],
    ['Document types', report.axes.documentTypes.length],
    ['QA rule families', report.axes.ruleIds.length],
    ['Output formats', report.axes.outputFormats.length],
    ['Explicit gates/gaps', report.gaps.length],
  ];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic EMR coverage</title><style>body{font:16px system-ui;margin:0;background:#f3f6f8;color:#142331}header{background:#174f68;color:white;padding:24px}main{max-width:1100px;margin:auto;padding:24px}.watermark{color:#9b2533;font-weight:700}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px}.card{background:white;border:1px solid #ccd9df;border-radius:8px;padding:18px}.value{font-size:30px;font-weight:700;color:#174f68}li{margin:8px 0}</style></head><body><header><div class="watermark">SYNTHETIC - NOT FOR CLINICAL USE</div><h1>Coverage dashboard</h1></header><main><div class="cards">${cards.map(([label, value]) => `<section class="card"><div class="value">${value}</div><div>${escapeHtml(String(label))}</div></section>`).join('')}</div><h2>Explicit gates and gaps</h2><ul>${report.gaps.map((gap) => `<li>${escapeHtml(gap)}</li>`).join('')}</ul></main></body></html>`;
}
