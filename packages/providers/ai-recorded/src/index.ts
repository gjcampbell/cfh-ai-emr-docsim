import type {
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
  const medication = input.requiredFacts.find((fact) => fact.value.kind === 'medication');
  const symptom = input.requiredFacts.find((fact) => fact.value.kind === 'symptom');
  const intervention = input.requiredFacts.find((fact) => fact.value.kind === 'intervention');
  if (
    medication?.value.kind !== 'medication' ||
    symptom?.value.kind !== 'symptom' ||
    intervention?.value.kind !== 'intervention'
  ) {
    throw new ProviderError(
      'ProviderResponseValidationError',
      'Recorded RN narrative requires medication, symptom, and intervention facts.',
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
