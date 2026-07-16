import type { RecordFact } from '@synthetic-emr/contracts';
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

function isNarrativeInput(input: unknown): input is NarrativeInput {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as {
    requiredFacts?: unknown;
    approvedStatements?: unknown;
  };
  return Array.isArray(candidate.requiredFacts) && Array.isArray(candidate.approvedStatements);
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
