import type { TargetRuleId } from './scenario.js';

export type QaDisposition =
  'finding' | 'insufficient-evidence' | 'needs-review' | 'no-finding' | 'resolved';

export interface ExpectedQaFinding {
  readonly findingId: string;
  readonly ruleId: TargetRuleId;
  readonly disposition: QaDisposition;
  readonly severity: 'high' | 'medium' | 'none';
  readonly summary: string;
  readonly activeAt: string;
  readonly mistakeIds: readonly string[];
  readonly evidence: readonly QaEvidenceReference[];
  readonly sourceCompleteness: 'complete' | 'conflicting-authority' | 'insufficient';
}

export interface QaEvidenceReference {
  readonly documentId: string;
  readonly evidenceAnchorId: string;
  readonly factIds: readonly string[];
  readonly role: 'comparison' | 'source' | 'trigger';
}

export interface ExpectedQaLedger {
  readonly ledgerId: string;
  readonly scenarioId: string;
  readonly variantId: string;
  readonly evaluatedAt: string;
  readonly findings: readonly ExpectedQaFinding[];
}
