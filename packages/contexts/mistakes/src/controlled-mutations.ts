import type {
  CaseLedger,
  CorrectionEvent,
  DocumentObligation,
  ExpectedQaFinding,
  ExpectedQaLedger,
  InitialDocumentType,
  MistakeInstance,
  QaDisposition,
  QaEvidenceReference,
  RecordFact,
  RecordState,
  RecordSurface,
  ScenarioVariant,
  MistakeScenarioInput,
  TargetRuleId,
  VariantRecord,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

interface RuleControl {
  readonly ruleId: TargetRuleId;
  readonly factKind: RecordFact['value']['kind'];
  readonly triggerFactKind?: RecordFact['value']['kind'];
  readonly qualityRuleId?: TargetRuleId;
  readonly surface: RecordSurface;
  readonly triggerDocumentType: InitialDocumentType;
  readonly comparisonDocumentType: InitialDocumentType;
  readonly severity: 'high' | 'medium';
  readonly summary: string;
  readonly causeType: 'documentation-omission' | 'workflow-omission';
  readonly mutation: MistakeScenarioInput['mutation'];
}

const controls: readonly RuleControl[] = [
  {
    ruleId: 'ALL-001',
    factKind: 'quality-obligation',
    qualityRuleId: 'ALL-001',
    surface: 'allergy-profile',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'allergy-profile',
    severity: 'high',
    summary:
      'Allergy reconciliation in the visit record is absent from the active allergy profile.',
    causeType: 'documentation-omission',
    mutation: 'omit-allergy-status-from-profile',
  },
  {
    ruleId: 'DIS-001',
    factKind: 'quality-obligation',
    qualityRuleId: 'DIS-001',
    surface: 'discharge-summary',
    triggerDocumentType: 'plan-of-care',
    comparisonDocumentType: 'discharge-summary',
    severity: 'medium',
    summary:
      'An unresolved goal documented before transition is absent from the discharge summary.',
    causeType: 'documentation-omission',
    mutation: 'omit-unresolved-goal-from-discharge-summary',
  },
  {
    ruleId: 'IDT-001',
    factKind: 'quality-obligation',
    qualityRuleId: 'IDT-001',
    surface: 'idt-care-plan',
    triggerDocumentType: 'medical-social-work-note',
    comparisonDocumentType: 'idt-care-plan',
    severity: 'high',
    summary: 'A discipline-specific safety concern is absent from the interdisciplinary plan.',
    causeType: 'workflow-omission',
    mutation: 'omit-discipline-concern-from-idt-plan',
  },
  {
    ruleId: 'MED-001',
    factKind: 'medication',
    surface: 'medication-profile',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'medication-profile',
    severity: 'high',
    summary: 'Medication documented in the RN note is absent from the active medication profile.',
    causeType: 'documentation-omission',
    mutation: 'omit-active-medication-from-profile',
  },
  {
    ruleId: 'ORD-001',
    factKind: 'order',
    triggerFactKind: 'intervention',
    surface: 'active-orders',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'active-orders',
    severity: 'high',
    summary: 'Treatment documented in the RN note lacks a corresponding active order.',
    causeType: 'workflow-omission',
    mutation: 'document-treatment-without-active-order',
  },
  {
    ruleId: 'POC-001',
    factKind: 'care-plan-problem',
    triggerFactKind: 'symptom',
    surface: 'care-plan',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'plan-of-care',
    severity: 'medium',
    summary: 'Worsening dyspnea documented in the RN note is absent from the active plan of care.',
    causeType: 'documentation-omission',
    mutation: 'omit-new-symptom-from-care-plan',
  },
  {
    ruleId: 'SIG-001',
    factKind: 'quality-obligation',
    qualityRuleId: 'SIG-001',
    surface: 'visit-signature-log',
    triggerDocumentType: 'rn-visit-note',
    comparisonDocumentType: 'visit-signature-log',
    severity: 'high',
    summary: 'A completed visit lacks the required authentication record.',
    causeType: 'workflow-omission',
    mutation: 'omit-visit-authentication',
  },
  {
    ruleId: 'TMP-001',
    factKind: 'quality-obligation',
    qualityRuleId: 'TMP-001',
    surface: 'recertification',
    triggerDocumentType: 'start-of-care-assessment',
    comparisonDocumentType: 'recertification',
    severity: 'high',
    summary: 'Continued eligibility is documented without a timely recertification record.',
    causeType: 'workflow-omission',
    mutation: 'omit-timely-recertification',
  },
];

function documentId(
  scenarioId: string,
  variant: ScenarioVariant,
  documentType: string,
  occurrenceId = 'default',
): string {
  return syntheticId('document', {
    scenarioId,
    variant,
    documentType,
    ...(occurrenceId === 'default' ? {} : { occurrenceId }),
  });
}

function obligationAt(
  documentType: InitialDocumentType,
  cutoff: string,
  obligations: readonly DocumentObligation[],
): DocumentObligation | undefined {
  const candidates = obligations
    .filter((obligation) => obligation.documentType === documentType)
    .sort(
      (left, right) =>
        Date.parse(left.dueAt) - Date.parse(right.dueAt) ||
        left.occurrenceId.localeCompare(right.occurrenceId),
    );
  return (
    candidates.filter((obligation) => Date.parse(obligation.dueAt) <= Date.parse(cutoff)).at(-1) ??
    candidates[0]
  );
}

function anchor(documentType: string, role: 'comparison' | 'trigger'): string {
  return `anchor-${documentType}-${role}`;
}

function cloneState(state: RecordState): RecordState {
  return {
    ...state,
    surfaces: state.surfaces.map((surface) => ({ ...surface, facts: [...surface.facts] })),
  };
}

function targetFact(ledger: CaseLedger, control: RuleControl): RecordFact {
  const fact = ledger.clinicalReality.find(
    (candidate) =>
      candidate.value.kind === control.factKind &&
      (candidate.value.kind !== 'quality-obligation' ||
        candidate.value.ruleId === control.qualityRuleId),
  );
  if (!fact) throw new Error(`Controlled fact is missing for ${control.ruleId}.`);
  return fact;
}

function triggerFact(ledger: CaseLedger, control: RuleControl): RecordFact {
  if (!control.triggerFactKind) return targetFact(ledger, control);
  const fact = ledger.clinicalReality.find(
    (candidate) => candidate.value.kind === control.triggerFactKind,
  );
  if (!fact) throw new Error(`Controlled trigger fact is missing for ${control.ruleId}.`);
  return fact;
}

function omitFromSurface(
  state: RecordState,
  control: RuleControl,
  targetFactId: string,
): RecordState {
  return {
    ...state,
    surfaces: state.surfaces.map((surface) =>
      surface.surface === control.surface
        ? {
            ...surface,
            facts: surface.facts.filter((fact) => fact.factId !== targetFactId),
          }
        : surface,
    ),
  };
}

function unavailableSources(state: RecordState): RecordState {
  return {
    ...state,
    surfaces: state.surfaces.map((surface) =>
      surface.surface === 'narrative-note'
        ? surface
        : {
            ...surface,
            availability: 'unavailable' as const,
            facts: [],
            unavailableReason:
              'Authoritative comparison source intentionally unavailable in this controlled packet.',
          },
    ),
  };
}

function conflictingAuthority(state: RecordState): RecordState {
  return {
    ...state,
    surfaces: state.surfaces.map((surface) => ({
      ...surface,
      facts: surface.facts.map((fact) => {
        if (
          !['medication', 'order', 'care-plan-problem', 'quality-obligation'].includes(
            fact.value.kind,
          )
        )
          return fact;
        return {
          ...fact,
          recordStatus: 'conflicting' as const,
          authorityType: (fact.value.kind === 'care-plan-problem'
            ? 'narrative'
            : 'patient-report') as 'narrative' | 'patient-report',
          confidence: 'medium' as const,
        };
      }),
    })),
  };
}

function addHours(instant: string, hours: number): string {
  return new Date(Date.parse(instant) + hours * 60 * 60 * 1000).toISOString();
}

function mistakeFor(
  ledger: CaseLedger,
  control: RuleControl,
  variant: ScenarioVariant,
  scenarioInput: MistakeScenarioInput,
  repaired: boolean,
  historical: boolean,
  obligations: readonly DocumentObligation[],
): MistakeInstance {
  const fact = targetFact(ledger, control);
  const scenarioMistake = ledger.scenarioId;
  if (scenarioInput.targetRule !== control.ruleId || scenarioInput.mutation !== control.mutation) {
    throw new Error(`Scenario mistake control does not match ${control.ruleId}.`);
  }
  const start = historical
    ? new Date(Date.parse(scenarioInput.introducedAt) - 4 * 24 * 60 * 60 * 1000).toISOString()
    : scenarioInput.introducedAt;
  const scheduledAt = addHours(start, scenarioInput.repairAfterHours);
  const activeEnd = repaired || historical ? scheduledAt : null;
  const rn = ledger.staff.find((actor) => actor.role === 'registered-nurse');
  if (!rn) throw new Error('Controlled RN actor is missing.');
  const comparisonOccurrence = obligationAt(
    control.comparisonDocumentType,
    scenarioInput.introducedAt,
    obligations,
  );
  const triggerOccurrence = obligationAt(
    control.triggerDocumentType,
    scenarioInput.introducedAt,
    obligations,
  );
  return {
    mistakeId: syntheticId('mistake', { scenarioMistake, variant, ruleId: control.ruleId }),
    mistakeDefinitionId: `${control.ruleId}-omit-record-fact-v1`,
    scenarioId: ledger.scenarioId,
    patientId: ledger.patient.patientId,
    episodeId: ledger.episode.episodeId,
    actorId: rn.actorId,
    causeType: control.causeType,
    introducedAt: start,
    activePeriod: { start, end: activeEnd },
    targetRuleIds: [control.ruleId],
    mutationOperator: 'OmitRecordFact',
    affectedObjectIds: [fact.factId],
    affectedDocumentIds: [
      documentId(
        ledger.scenarioId,
        variant,
        control.comparisonDocumentType,
        comparisonOccurrence?.occurrenceId,
      ),
      documentId(
        ledger.scenarioId,
        variant,
        control.triggerDocumentType,
        triggerOccurrence?.occurrenceId,
      ),
    ],
    beforeFactIds: [fact.factId],
    afterFactIds: [],
    expectedEvidence: [
      anchor(control.triggerDocumentType, 'trigger'),
      anchor(control.comparisonDocumentType, 'comparison'),
    ],
    expectedSeverity: control.severity,
    expectedQaDisposition: repaired || historical ? 'resolved' : 'finding',
    correctionPlan: {
      mode: 'profile-order-plan-update-plus-addendum',
      scheduledAt,
    },
  };
}

function correctionFor(mistake: MistakeInstance): CorrectionEvent {
  return {
    correctionId: syntheticId('correction', { mistakeId: mistake.mistakeId }),
    mistakeId: mistake.mistakeId,
    occurredAt: mistake.correctionPlan.scheduledAt,
    mode: mistake.targetRuleIds[0] === 'MED-001' ? 'profile-update' : 'addendum',
    correctedFactIds: [...mistake.beforeFactIds],
    supersedesDocumentIds: [...mistake.affectedDocumentIds],
  };
}

export function materializeVariant(
  ledger: CaseLedger,
  variant: ScenarioVariant,
  mistakeInputs: readonly MistakeScenarioInput[],
  obligations: readonly DocumentObligation[] = [],
  targetRuleIds: readonly TargetRuleId[] = [],
): VariantRecord {
  let actual = cloneState(ledger.expectedRecordState);
  const isBase = variant === 'base';
  const isNegative = isBase || variant === 'matched-negative';
  const isRepaired = variant === 'repaired';
  const isHistorical = variant === 'historical-distractor';
  const isTargeted = variant.startsWith('targeted-');
  const requestedRules = new Set(targetRuleIds);
  const selectedControls = controls.filter(
    (control) =>
      mistakeInputs.some((input) => input.targetRule === control.ruleId) &&
      (!isTargeted || requestedRules.has(control.ruleId)),
  );
  const mistakes = isNegative
    ? []
    : selectedControls.map((control) => {
        const scenarioInput = mistakeInputs.find((input) => input.targetRule === control.ruleId);
        if (!scenarioInput) throw new Error(`Scenario input is missing for ${control.ruleId}.`);
        return mistakeFor(
          ledger,
          control,
          variant,
          scenarioInput,
          isRepaired,
          isHistorical,
          obligations,
        );
      });

  if (variant === 'positive' || isTargeted) {
    for (const control of selectedControls) {
      actual = omitFromSurface(actual, control, targetFact(ledger, control).factId);
    }
  } else if (variant === 'incomplete-packet') {
    actual = unavailableSources(actual);
  } else if (variant === 'source-authority') {
    actual = conflictingAuthority(actual);
  }

  return {
    variantId: syntheticId('variant', { scenarioId: ledger.scenarioId, variant }),
    actualRecordState: {
      ...actual,
      stateId: syntheticId('record-state', { scenarioId: ledger.scenarioId, variant }),
      effectiveAt:
        isRepaired && mistakes.length > 0
          ? (mistakes
              .map((mistake) => mistake.correctionPlan.scheduledAt)
              .sort()
              .at(-1) ?? actual.effectiveAt)
          : actual.effectiveAt,
    },
    mistakes,
    corrections:
      isRepaired || isHistorical ? mistakes.map((mistake) => correctionFor(mistake)) : [],
  };
}

function dispositionFor(variant: ScenarioVariant): QaDisposition {
  switch (variant) {
    case 'base':
      return 'no-finding';
    case 'positive':
      return 'finding';
    case 'matched-negative':
      return 'no-finding';
    case 'repaired':
      return 'resolved';
    case 'incomplete-packet':
      return 'insufficient-evidence';
    case 'historical-distractor':
      return 'no-finding';
    case 'source-authority':
      return 'needs-review';
    default:
      return 'finding';
  }
}

function evidenceFor(
  ledger: CaseLedger,
  variant: ScenarioVariant,
  control: RuleControl,
  cutoff: string,
  obligations: readonly DocumentObligation[],
  disposition: QaDisposition,
): QaEvidenceReference[] {
  const fact = targetFact(ledger, control);
  const sourceFact = triggerFact(ledger, control);
  const triggerOccurrence = obligationAt(control.triggerDocumentType, cutoff, obligations);
  const comparisonOccurrence = obligationAt(control.comparisonDocumentType, cutoff, obligations);
  return [
    {
      documentId: documentId(
        ledger.scenarioId,
        variant,
        control.triggerDocumentType,
        triggerOccurrence?.occurrenceId,
      ),
      evidenceAnchorId: anchor(control.triggerDocumentType, 'trigger'),
      factIds: [sourceFact.factId],
      role: 'trigger',
    },
    {
      documentId: documentId(
        ledger.scenarioId,
        variant,
        control.comparisonDocumentType,
        comparisonOccurrence?.occurrenceId,
      ),
      evidenceAnchorId: anchor(control.comparisonDocumentType, 'comparison'),
      factIds: disposition === 'finding' || variant === 'incomplete-packet' ? [] : [fact.factId],
      role: 'comparison',
    },
  ];
}

export function composeExpectedQa(
  ledger: CaseLedger,
  record: VariantRecord,
  variant: ScenarioVariant,
  obligations: readonly DocumentObligation[] = [],
  mistakeInputs: readonly MistakeScenarioInput[] = [],
  targetRuleIds: readonly TargetRuleId[] = [],
): ExpectedQaLedger {
  const defaultDisposition = dispositionFor(variant);
  const requestedRules = new Set(targetRuleIds);
  const isTargeted = variant.startsWith('targeted-');
  const selectedControls = controls.filter(
    (control) =>
      ledger.clinicalReality.some(
        (fact) =>
          (fact.value.kind === control.factKind && control.factKind !== 'quality-obligation') ||
          (fact.value.kind === 'quality-obligation' && fact.value.ruleId === control.qualityRuleId),
      ) &&
      (!control.triggerFactKind ||
        ledger.clinicalReality.some((fact) => fact.value.kind === control.triggerFactKind)),
  );
  const findings: ExpectedQaFinding[] = selectedControls.map((control) => {
    const disposition = isTargeted
      ? requestedRules.has(control.ruleId)
        ? 'finding'
        : 'no-finding'
      : defaultDisposition;
    return {
      findingId: syntheticId('qa-finding', {
        scenarioId: ledger.scenarioId,
        variant,
        rule: control.ruleId,
      }),
      ruleId: control.ruleId,
      disposition,
      severity: disposition === 'finding' ? control.severity : 'none',
      summary:
        disposition === 'finding'
          ? control.summary
          : `${control.ruleId} controlled outcome: ${disposition}.`,
      activeAt: record.actualRecordState.effectiveAt,
      mistakeIds: record.mistakes
        .filter((mistake) => mistake.targetRuleIds.includes(control.ruleId))
        .map((mistake) => mistake.mistakeId),
      evidence: evidenceFor(
        ledger,
        variant,
        control,
        mistakeInputs.find((input) => input.targetRule === control.ruleId)?.introducedAt ??
          record.mistakes.find((mistake) => mistake.targetRuleIds.includes(control.ruleId))
            ?.introducedAt ??
          record.actualRecordState.effectiveAt,
        obligations,
        disposition,
      ),
      sourceCompleteness:
        variant === 'incomplete-packet'
          ? 'insufficient'
          : variant === 'source-authority'
            ? 'conflicting-authority'
            : 'complete',
    };
  });

  return {
    ledgerId: syntheticId('expected-qa-ledger', { scenarioId: ledger.scenarioId, variant }),
    scenarioId: ledger.scenarioId,
    variantId: record.variantId,
    evaluatedAt: record.actualRecordState.effectiveAt,
    findings,
  };
}
