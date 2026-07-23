import type {
  ClinicalArchetypeDefinition,
  PatientProfileAuthoringSuggestion,
  RecordFact,
  ScenarioAuthoringRequest,
  TargetedVariantAuthoringSuggestion,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';
import {
  LanguageModelProvider,
  ProviderError,
  type LanguageModelRequest,
  type LanguageModelResponse,
  type ProviderCapabilities,
} from '@synthetic-emr/provider-contracts';

interface NarrativeInput {
  readonly requiredFacts: readonly RecordFact[];
  readonly approvedStatements: readonly string[];
}

interface TargetedVariantAuthoringInput {
  readonly instruction: string;
  readonly availableFailures: readonly {
    readonly ruleId: TargetedVariantAuthoringSuggestion['targetRuleIds'][number];
    readonly mutation: string;
  }[];
}

interface PatientProfileAuthoringInput {
  readonly request: {
    readonly name: string;
    readonly description: string;
  };
  readonly existingArchetypes: readonly {
    readonly profileName: string;
    readonly description: string;
  }[];
}

function isNarrativeInput(input: unknown): input is NarrativeInput {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as {
    requiredFacts?: unknown;
    approvedStatements?: unknown;
  };
  return Array.isArray(candidate.requiredFacts) && Array.isArray(candidate.approvedStatements);
}

function isScenarioAuthoringInput(input: unknown): input is ScenarioAuthoringRequest {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as { instruction?: unknown; scenario?: unknown };
  return (
    typeof candidate.instruction === 'string' &&
    Boolean(candidate.scenario) &&
    typeof candidate.scenario === 'object'
  );
}

function isTargetedVariantAuthoringInput(input: unknown): input is TargetedVariantAuthoringInput {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as { instruction?: unknown; availableFailures?: unknown };
  return (
    typeof candidate.instruction === 'string' &&
    Array.isArray(candidate.availableFailures) &&
    candidate.availableFailures.every((failure) => {
      if (!failure || typeof failure !== 'object') return false;
      const value = failure as { ruleId?: unknown; mutation?: unknown };
      return typeof value.ruleId === 'string' && typeof value.mutation === 'string';
    })
  );
}

function isPatientProfileAuthoringInput(input: unknown): input is PatientProfileAuthoringInput {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as { request?: unknown; existingArchetypes?: unknown };
  if (!candidate.request || typeof candidate.request !== 'object') return false;
  const request = candidate.request as { name?: unknown; description?: unknown };
  return (
    typeof request.name === 'string' &&
    typeof request.description === 'string' &&
    Array.isArray(candidate.existingArchetypes)
  );
}

const recordedAssessmentFindings: ClinicalArchetypeDefinition['assessmentFindings'] = [
  [
    'systolic-blood-pressure',
    'cardiopulmonary',
    'Systolic blood pressure',
    { kind: 'quantity', value: 132, unit: 'mmHg' },
    'needs-monitoring',
  ],
  [
    'diastolic-blood-pressure',
    'cardiopulmonary',
    'Diastolic blood pressure',
    { kind: 'quantity', value: 78, unit: 'mmHg' },
    'baseline',
  ],
  [
    'apical-pulse',
    'cardiopulmonary',
    'Apical pulse',
    { kind: 'quantity', value: 74, unit: 'bpm' },
    'baseline',
  ],
  [
    'respiratory-rate',
    'cardiopulmonary',
    'Respiratory rate',
    { kind: 'quantity', value: 18, unit: 'breaths/min' },
    'baseline',
  ],
  [
    'oral-temperature',
    'cardiopulmonary',
    'Oral temperature',
    { kind: 'quantity', value: 98.1, unit: 'degF' },
    'baseline',
  ],
  [
    'body-weight',
    'nutrition-hydration',
    'Body weight',
    { kind: 'quantity', value: 196, unit: 'lb' },
    'needs-monitoring',
  ],
  [
    'oxygen-saturation',
    'cardiopulmonary',
    'Oxygen saturation on room air',
    { kind: 'quantity', value: 96, unit: 'percent' },
    'baseline',
  ],
  [
    'orientation',
    'cognition',
    'Orientation',
    { kind: 'coded', display: 'Alert and oriented to person, place, time, and situation' },
    'baseline',
  ],
  [
    'decision-making',
    'cognition',
    'Everyday decision-making',
    { kind: 'coded', display: 'Independent for routine decisions' },
    'baseline',
  ],
  [
    'ambulation',
    'functional-status',
    'Ambulation',
    { kind: 'coded', display: 'Uses front-wheeled walker with standby assistance' },
    'needs-intervention',
  ],
  [
    'transfers',
    'functional-status',
    'Transfers',
    { kind: 'coded', display: 'Requires contact guard assistance' },
    'needs-intervention',
  ],
  [
    'bathing',
    'functional-status',
    'Bathing',
    { kind: 'coded', display: 'Requires setup and lower-extremity assistance' },
    'needs-intervention',
  ],
  [
    'activity-endurance',
    'functional-status',
    'Activity endurance',
    { kind: 'coded', display: 'Tolerates five minutes of standing before rest' },
    'needs-monitoring',
  ],
  [
    'pain-intensity',
    'pain',
    'Foot pain intensity',
    { kind: 'quantity', value: 3, unit: 'score' },
    'needs-monitoring',
  ],
  [
    'pain-pattern',
    'pain',
    'Pain pattern',
    { kind: 'coded', display: 'Intermittent aching during dressing changes' },
    'needs-monitoring',
  ],
  [
    'wound-status',
    'integumentary',
    'Plantar wound status',
    { kind: 'coded', display: 'Granulating wound with scant serous drainage and no purulence' },
    'needs-intervention',
  ],
  [
    'periwound-skin',
    'integumentary',
    'Periwound skin',
    { kind: 'coded', display: 'Intact with mild callus and no spreading erythema' },
    'needs-monitoring',
  ],
  [
    'pressure-injury-risk',
    'integumentary',
    'Pressure injury risk score',
    { kind: 'quantity', value: 15, unit: 'score' },
    'needs-monitoring',
  ],
  [
    'appetite',
    'nutrition-hydration',
    'Appetite',
    { kind: 'coded', display: 'Good appetite with consistent meals' },
    'baseline',
  ],
  [
    'hydration',
    'nutrition-hydration',
    'Hydration',
    { kind: 'coded', display: 'Oral intake adequate without dehydration signs' },
    'baseline',
  ],
  [
    'bowel-status',
    'elimination',
    'Bowel status',
    { kind: 'coded', display: 'Continent with regular pattern' },
    'baseline',
  ],
  [
    'urinary-status',
    'elimination',
    'Urinary status',
    { kind: 'coded', display: 'Continent without dysuria' },
    'baseline',
  ],
  [
    'medication-setup',
    'medication-management',
    'Medication setup',
    { kind: 'coded', display: 'Spouse fills weekly medication organizer' },
    'needs-monitoring',
  ],
  [
    'insulin-teachback',
    'medication-management',
    'Insulin teach-back',
    { kind: 'coded', display: 'Needs reinforcement for hypoglycemia response' },
    'needs-intervention',
  ],
  [
    'fall-risk',
    'safety',
    'Fall risk score',
    { kind: 'quantity', value: 7, unit: 'score' },
    'needs-intervention',
  ],
  [
    'home-hazards',
    'safety',
    'Observed home hazards',
    { kind: 'coded', display: 'Narrow bathroom path limits walker access' },
    'needs-intervention',
  ],
  [
    'mood',
    'psychosocial',
    'Observed mood',
    { kind: 'coded', display: 'Concerned but engaged in recovery plan' },
    'baseline',
  ],
  [
    'caregiver-availability',
    'caregiver-support',
    'Primary caregiver availability',
    { kind: 'coded', display: 'Spouse available daily for wound and mobility support' },
    'baseline',
  ],
  [
    'vision',
    'sensory',
    'Vision status',
    { kind: 'coded', display: 'Corrected vision; reads medication labels' },
    'baseline',
  ],
  [
    'homebound-effort',
    'homebound-status',
    'Effort required to leave home',
    { kind: 'coded', display: 'Off-loading device and another person make leaving home taxing' },
    'needs-intervention',
  ],
  [
    'skilled-nursing-need',
    'service-needs',
    'Skilled nursing need',
    { kind: 'coded', display: 'Wound assessment, dressing care, and diabetes teaching' },
    'needs-intervention',
  ],
  [
    'therapy-need',
    'service-needs',
    'Therapy need',
    { kind: 'coded', display: 'Gait and transfer training with off-loading precautions' },
    'needs-intervention',
  ],
].map(([key, domain, label, response, clinicalSignificance]) => ({
  key,
  domain,
  label,
  response,
  clinicalSignificance,
})) as ClinicalArchetypeDefinition['assessmentFindings'];

function recordedPatientProfile(
  input: PatientProfileAuthoringInput,
): PatientProfileAuthoringSuggestion {
  const supplied = input.request.description.trim();
  return {
    schemaVersion: '1.0',
    description:
      supplied.length >= 20
        ? supplied
        : `A synthetic adult recovering at home after treatment of a diabetes-related foot wound, with skilled nursing and rehabilitation needs.`,
    clinicalDefinition: {
      schemaVersion: '1.0',
      program: 'home-health',
      primaryCondition: {
        icd10Code: 'E11.621',
        display: 'Type 2 diabetes mellitus with foot ulcer',
      },
      sexAtBirth: 'female',
      ageRange: [58, 68],
      complexity: 'high',
      episodeDurationDays: 45,
      documentTypes: [
        'active-orders',
        'allergy-profile',
        'discharge-summary',
        'medication-profile',
        'oasis-e2-assessment',
        'plan-of-care',
        'referral-intake',
        'rn-visit-note',
        'start-of-care-assessment',
        'therapy-visit-note',
      ],
      medications: [
        {
          name: 'Metformin',
          dose: { value: 500, unit: 'mg' },
          route: 'oral',
          frequency: 'twice-daily',
          prn: false,
          indication: 'Type 2 diabetes mellitus',
        },
        {
          name: 'Insulin glargine',
          dose: { value: 18, unit: 'unit' },
          route: 'subcutaneous',
          frequency: 'at-bedtime',
          prn: false,
          indication: 'Basal glucose control',
        },
        {
          name: 'Lisinopril',
          dose: { value: 10, unit: 'mg' },
          route: 'oral',
          frequency: 'once-daily',
          prn: false,
          indication: 'Hypertension and renal protection',
        },
        {
          name: 'Atorvastatin',
          dose: { value: 20, unit: 'mg' },
          route: 'oral',
          frequency: 'once-daily-evening',
          prn: false,
          indication: 'Cardiovascular risk reduction',
        },
      ],
      orders: [
        {
          name: 'Skilled nursing visits',
          instructions: 'Assess the wound and perform ordered dressing care three times weekly.',
          indication: 'Diabetic foot wound management',
          visitSchedule: {
            documentType: 'rn-visit-note',
            segments: [{ visitsPerWeek: 3, weeks: 6 }],
          },
        },
        {
          name: 'Plantar wound care',
          instructions:
            'Cleanse with normal saline and apply calcium alginate with dry cover dressing.',
          indication: 'Promote moist wound healing and manage drainage',
        },
        {
          name: 'Off-loading footwear',
          instructions: 'Wear the prescribed off-loading shoe during all weight-bearing activity.',
          indication: 'Reduce plantar pressure during healing',
        },
        {
          name: 'Physical therapy evaluation',
          instructions:
            'Evaluate gait, transfers, balance, and safe use of the off-loading device.',
          indication: 'Mobility limitation and fall prevention',
        },
      ],
      carePlanProblems: [
        {
          problem: 'Impaired skin integrity at the plantar foot',
          goal: 'Wound dimensions decrease without infection during the episode',
          intervention: 'Measure the wound and perform ordered dressing care at each skilled visit',
        },
        {
          problem: 'Unstable diabetes self-management during recovery',
          goal: 'Patient and caregiver explain medication and glucose-response plans',
          intervention:
            'Reconcile diabetes medications and reinforce glucose monitoring and hypoglycemia response',
        },
        {
          problem: 'Impaired mobility with off-loading precautions',
          goal: 'Patient transfers and ambulates safely with the prescribed device',
          intervention: 'Train protected gait, transfers, and consistent off-loading-device use',
        },
        {
          problem: 'Elevated fall risk in the home',
          goal: 'Patient remains free of falls throughout the home-health episode',
          intervention:
            'Assess hazards and reinforce walker use, clear pathways, and caregiver standby',
        },
      ],
      assessmentFindings: recordedAssessmentFindings,
    },
    originality: {
      nearestExistingProfile: 'older-adult-heart-failure-post-hospital',
      differentiationSummary:
        'Focuses on diabetic foot-wound healing, off-loading, and glucose self-management rather than cardiopulmonary recovery.',
      materialDifferences: [
        'Primary condition is diabetes with foot ulcer.',
        'Skilled care centers on wound treatment and infection surveillance.',
        'Mobility planning uses plantar off-loading precautions.',
      ],
    },
  };
}

function recordedTargetedVariant(
  input: TargetedVariantAuthoringInput,
): TargetedVariantAuthoringSuggestion {
  const ignoredTokens = new Set([
    'active',
    'case',
    'create',
    'document',
    'documents',
    'failure',
    'from',
    'omit',
    'omission',
    'profile',
    'targeted',
    'test',
    'variant',
    'verify',
  ]);
  const searchableTokens = input.instruction
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !ignoredTokens.has(token));
  const scored = input.availableFailures.map((failure) => ({
    failure,
    score: searchableTokens.filter((token) =>
      `${failure.ruleId} ${failure.mutation}`.toLowerCase().includes(token),
    ).length,
  }));
  const bestScore = Math.max(0, ...scored.map(({ score }) => score));
  const matched = scored
    .filter(({ score }) => score > 0 && score === bestScore)
    .map(({ failure }) => failure);
  const selected = matched.length ? matched : input.availableFailures.slice(0, 1);
  const targetRuleIds = [...new Set(selected.map((failure) => failure.ruleId))].slice(0, 8);
  const ruleLabel = targetRuleIds.join(' + ');
  return {
    schemaVersion: '1.0',
    name: `${ruleLabel} targeted failure`.slice(0, 80),
    explanation: `Exercises ${ruleLabel} so QA can verify this request: ${input.instruction}`.slice(
      0,
      500,
    ),
    targetRuleIds,
  };
}

function recordedNarrative(input: NarrativeInput): string {
  if (!input.requiredFacts.length || !input.approvedStatements.length) {
    throw new ProviderError(
      'ProviderResponseValidationError',
      'Recorded RN narrative requires canonical facts and approved statements.',
      false,
    );
  }
  return input.approvedStatements.join(' ');
}

export class RecordedLanguageModelProvider extends LanguageModelProvider {
  override async generateStructured<T>(
    request: LanguageModelRequest,
  ): Promise<LanguageModelResponse<T>> {
    const started = performance.now();
    let value: unknown;
    if (request.taskType === 'health-check') {
      value = { status: 'ok' };
    } else if (
      request.taskType === 'narrative-realization' &&
      isNarrativeInput(request.structuredInput)
    ) {
      value = { text: recordedNarrative(request.structuredInput) };
    } else if (
      request.taskType === 'patient-profile-authoring' &&
      isPatientProfileAuthoringInput(request.structuredInput)
    ) {
      value = recordedPatientProfile(request.structuredInput);
    } else if (
      request.taskType === 'scenario-authoring' &&
      isScenarioAuthoringInput(request.structuredInput)
    ) {
      value = { scenarioJson: JSON.stringify(request.structuredInput.scenario) };
    } else if (
      request.taskType === 'targeted-variant-authoring' &&
      isTargetedVariantAuthoringInput(request.structuredInput)
    ) {
      value = recordedTargetedVariant(request.structuredInput);
    } else {
      throw new ProviderError(
        'ProviderCapabilityError',
        `No recorded response for task ${request.taskType}.`,
        false,
      );
    }
    return {
      value: value as T,
      provider: 'recorded',
      providerVersion: '1.0.0',
      model: null,
      promptHash: sha256(request.prompt),
      schemaHash: sha256(request.outputSchema),
      durationMs: Math.max(0, Math.round(performance.now() - started)),
      cached: true,
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: true, detail: 'Recorded provider is available offline.' };
  }

  override getCapabilities(): ProviderCapabilities {
    return {
      structuredOutput: true,
      textOutput: false,
      deterministic: true,
      networkPolicy: ['offline'],
    };
  }
}
