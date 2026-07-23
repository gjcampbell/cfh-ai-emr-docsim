import type { RecordFact } from '@synthetic-emr/contracts';
import { sha256, stableStringify } from '@synthetic-emr/domain-kernel';
import type { LanguageModelProvider } from '@synthetic-emr/provider-contracts';

export interface PromptAsset {
  readonly id: 'narrative-realization';
  readonly version: '2.0.0';
  readonly content: string;
}

export interface NarrativeContract {
  readonly sectionId: 'rn-assessment';
  readonly requiredFacts: readonly RecordFact[];
  readonly approvedStatements: readonly string[];
  readonly forbiddenFactIds: readonly string[];
  readonly styleProfile: 'rn-comprehensive-v2';
  readonly temporalCutoff: string;
  readonly maxWords: 450;
  readonly mustNotInvent: true;
}

interface NarrativeResult {
  readonly text: string;
}

const outputSchema: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['text'],
  properties: { text: { type: 'string', minLength: 40, maxLength: 5_000 } },
};

function allowedCriticalValues(contract: NarrativeContract): string[] {
  const values: string[] = [];
  for (const fact of contract.requiredFacts) {
    if (fact.value.kind === 'medication')
      values.push(`${fact.value.dose.value} ${fact.value.dose.unit}`);
    if (fact.value.kind === 'intervention') {
      values.push(`${fact.value.flowRate.value} ${fact.value.flowRate.unit}`);
    }
    if (fact.value.kind === 'assessment-finding' && fact.value.response.kind === 'quantity') {
      values.push(`${fact.value.response.quantity.value} ${fact.value.response.quantity.unit}`);
    }
  }
  return values;
}

function assertNarrativeContract(contract: NarrativeContract, text: string): void {
  const wordCount = text.trim().split(/\s+/).length;
  if (wordCount > contract.maxWords)
    throw new Error(`Narrative exceeds ${contract.maxWords} words.`);
  const lower = text.toLowerCase();
  const firstMedication = contract.requiredFacts.find((fact) => fact.value.kind === 'medication');
  const firstSymptom = contract.requiredFacts.find((fact) => fact.value.kind === 'symptom');
  const firstIntervention = contract.requiredFacts.find(
    (fact) => fact.value.kind === 'intervention',
  );
  const requiredConcepts = [
    firstMedication?.value.kind === 'medication'
      ? firstMedication.value.name.split(' ')[0]!.toLowerCase()
      : null,
    firstSymptom?.value.kind === 'symptom' ? firstSymptom.value.name.replaceAll('-', ' ') : null,
    firstIntervention?.value.kind === 'intervention'
      ? firstIntervention.value.treatment.split('-')[0]!
      : null,
  ].filter((value): value is string => value !== null);
  for (const required of requiredConcepts) {
    if (!lower.includes(required))
      throw new Error(`Narrative omitted required concept: ${required}. Narrative: ${text}`);
  }
  const allowed = new Set(allowedCriticalValues(contract));
  const criticalValues =
    text.match(
      /\b\d+(?:\.\d+)?\s*(?:g|mcg|mg|mL|unit|L\/min|bpm|breaths\/min|degF|lb|mmHg|percent|score)\b/g,
    ) ?? [];
  for (const value of criticalValues) {
    if (!allowed.has(value.replace(/\s+/, ' '))) {
      throw new Error(`Narrative invented or altered a critical value: ${value}.`);
    }
  }
  for (const forbiddenId of contract.forbiddenFactIds) {
    if (text.includes(forbiddenId))
      throw new Error(`Narrative leaked forbidden fact ${forbiddenId}.`);
  }
  const approvedText = contract.approvedStatements.join(' ');
  if (text !== approvedText) {
    throw new Error('Narrative differs from the deterministically approved clinical statements.');
  }
}

export class NarrativeRealizer {
  public constructor(
    private readonly provider: LanguageModelProvider,
    private readonly promptAsset: PromptAsset,
    private readonly timeoutMs: number,
  ) {}

  async realize(contract: NarrativeContract): Promise<string> {
    const response = await this.provider.generateStructured<NarrativeResult>({
      taskType: 'narrative-realization',
      promptTemplateId: this.promptAsset.id,
      promptTemplateVersion: this.promptAsset.version,
      prompt: `${this.promptAsset.content}\n\nCONTROLLED INPUT JSON:\n${stableStringify(contract)}`,
      structuredInput: contract,
      inputArtifactHashes: [sha256(contract)],
      outputSchema,
      timeoutMs: this.timeoutMs,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    });
    assertNarrativeContract(contract, response.value.text);
    return response.value.text;
  }
}
