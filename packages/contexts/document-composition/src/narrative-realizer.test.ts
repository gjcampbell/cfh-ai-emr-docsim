import { describe, expect, it } from 'vitest';

import {
  LanguageModelProvider,
  type LanguageModelRequest,
  type LanguageModelResponse,
  type ProviderCapabilities,
} from '@synthetic-emr/provider-contracts';

import { NarrativeRealizer, type NarrativeContract } from './narrative-realizer.js';

class FixedNarrativeProvider extends LanguageModelProvider {
  public lastRequest: LanguageModelRequest | null = null;

  public constructor(private readonly text: string) {
    super();
  }

  override async generateStructured<T>(
    request: LanguageModelRequest,
  ): Promise<LanguageModelResponse<T>> {
    this.lastRequest = request;
    return {
      value: { text: this.text } as T,
      provider: 'fixed-narrative-test',
      providerVersion: '1.0.0',
      model: null,
      promptHash: 'prompt-hash',
      schemaHash: 'schema-hash',
      durationMs: 0,
      cached: true,
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: true, detail: 'Fixed narrative test provider is available.' };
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

function contract(approvedStatement: string): NarrativeContract {
  return {
    sectionId: 'rn-assessment',
    requiredFacts: [],
    approvedStatements: [approvedStatement],
    forbiddenFactIds: [],
    styleProfile: 'rn-comprehensive-v2',
    temporalCutoff: '2026-06-10T10:00:00-05:00',
    mustNotInvent: true,
  };
}

describe('NarrativeRealizer', () => {
  it('accepts an exactly approved controlled narrative longer than 450 words', async () => {
    const approvedStatement = Array.from({ length: 660 }, () => 'controlled').join(' ');
    const provider = new FixedNarrativeProvider(approvedStatement);
    const realizer = new NarrativeRealizer(
      provider,
      {
        id: 'narrative-realization',
        version: '2.0.0',
        content: 'Use only the approved statements.',
      },
      1_000,
    );

    await expect(realizer.realize(contract(approvedStatement))).resolves.toBe(approvedStatement);
    expect(provider.lastRequest?.outputSchema).toMatchObject({
      properties: { text: { maxLength: 20_000 } },
    });
  });

  it('still rejects narrative text that differs from the approved statements', async () => {
    const approvedStatement = Array.from({ length: 660 }, () => 'controlled').join(' ');
    const provider = new FixedNarrativeProvider(`${approvedStatement} added`);
    const realizer = new NarrativeRealizer(
      provider,
      {
        id: 'narrative-realization',
        version: '2.0.0',
        content: 'Use only the approved statements.',
      },
      1_000,
    );

    await expect(realizer.realize(contract(approvedStatement))).rejects.toThrow(
      'Narrative differs from the deterministically approved clinical statements.',
    );
  });
});
