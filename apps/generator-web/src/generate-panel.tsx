import { useEffect, useMemo, useState } from 'react';

import { MonacoEditor } from './monaco-editor.js';
import type {
  ClinicalArchetypeDraft,
  JsonSchema,
  JsonValue,
  ScenarioSpecification,
  StatusMessage,
  VendorProfile,
} from './model.js';
import { label, polytraumaProfile, ruleTargetDocuments, vendorProfileAvailable } from './model.js';
import { ScenarioForm } from './scenario-form.js';
import type { StudioApiClient } from './studio-api.js';

interface GeneratePanelProps {
  readonly apiClient: StudioApiClient;
  readonly assistantProvider: 'codex-cli' | 'recorded';
  readonly drafts: readonly ClinicalArchetypeDraft[];
  readonly onGenerated: () => Promise<void>;
  readonly requestedDraftId: string;
  readonly schema: JsonSchema | null;
  readonly templates: readonly ScenarioSpecification[];
  readonly vendorProfiles: readonly VendorProfile[];
}

function copyScenario(value: ScenarioSpecification): ScenarioSpecification {
  return structuredClone(value);
}

function automaticScenarioIdentity(
  template: ScenarioSpecification,
  draft: ClinicalArchetypeDraft | undefined,
): { readonly scenarioId: string; readonly seed: number } {
  const prefix = template.episode.program === 'hospice' ? 'HSP' : 'HH';
  const source = (draft?.candidate.archetypeId ?? template.scenarioId)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const normalized =
    (source.startsWith(`${prefix}-`) ? source.slice(prefix.length + 1) : source).slice(0, 36) ||
    'SCENARIO';
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  return { scenarioId: `${prefix}-${normalized}-${suffix}`, seed };
}

function compatibleScenarioTemplates(
  templates: readonly ScenarioSpecification[],
  draft: ClinicalArchetypeDraft,
): ScenarioSpecification[] {
  const overlap = (template: ScenarioSpecification): number =>
    template.documents.include.filter((documentType) =>
      draft.candidate.documentObligations.includes(documentType),
    ).length;
  const extra = (template: ScenarioSpecification): number =>
    template.documents.include.length - overlap(template);
  return templates
    .filter((template) => draft.candidate.programs.includes(template.episode.program))
    .sort(
      (left, right) =>
        overlap(right) - overlap(left) ||
        extra(left) - extra(right) ||
        left.scenarioId.localeCompare(right.scenarioId),
    );
}

function scenarioFromTemplate(
  template: ScenarioSpecification,
  draft: ClinicalArchetypeDraft | undefined,
  vendorProfileId: string,
): ScenarioSpecification {
  const identity = automaticScenarioIdentity(template, draft);
  const copy = copyScenario(template);
  copy.scenarioId = identity.scenarioId;
  copy.seed = identity.seed;
  if (draft && polytraumaProfile(draft)) {
    copy.patient.archetype = 'working-age-mvc-polytrauma-recovery';
    copy.patient.ageRange = [...draft.candidate.ageRange];
    copy.patient.complexity = draft.candidate.complexity;
    copy.documents.include = [...draft.candidate.documentObligations];
    delete copy.documents.occurrences;
    copy.mistakes = copy.mistakes.filter((mistake) =>
      (ruleTargetDocuments[mistake.targetRule] ?? []).every((documentType) =>
        copy.documents.include.includes(documentType),
      ),
    );
  }
  if (vendorProfileId) copy.documents.vendorProfile = vendorProfileId;
  return copy;
}

function parseScenario(value: string): ScenarioSpecification | null {
  try {
    return JSON.parse(value) as ScenarioSpecification;
  } catch {
    return null;
  }
}

export function GeneratePanel({
  apiClient,
  assistantProvider,
  drafts,
  onGenerated,
  requestedDraftId,
  schema,
  templates,
  vendorProfiles,
}: GeneratePanelProps): React.JSX.Element {
  const [draftId, setDraftId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [vendorProfileId, setVendorProfileId] = useState('');
  const [scenarioText, setScenarioText] = useState('{}');
  const [editorMode, setEditorMode] = useState<'form' | 'json'>('form');
  const [scenarioIntent, setScenarioIntent] = useState('');
  const [assistantStatus, setAssistantStatus] = useState<StatusMessage>({ text: '' });
  const [generateStatus, setGenerateStatus] = useState<StatusMessage>({ text: '' });
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [generateBusy, setGenerateBusy] = useState(false);

  const selectedDraft = drafts.find((draft) => draft.draftId === draftId);
  const selectedVendorProfile = vendorProfiles.find((profile) => profile.id === vendorProfileId);
  const scenario = useMemo(() => parseScenario(scenarioText), [scenarioText]);

  const setScenario = (value: ScenarioSpecification): void => {
    setScenarioText(JSON.stringify(value, null, 2));
  };

  useEffect(() => {
    if (templates.length === 0 || scenarioText !== '{}') return;
    const availableProfiles = vendorProfiles.filter(vendorProfileAvailable);
    const preferredProfile =
      availableProfiles.find((profile) => profile.id === 'generic-post-acute-v1') ??
      availableProfiles[0];
    const firstTemplate = templates[0];
    if (!firstTemplate) return;
    const profileId = preferredProfile?.id ?? '';
    setVendorProfileId(profileId);
    setTemplateId(firstTemplate.scenarioId);
    setScenario(scenarioFromTemplate(firstTemplate, undefined, profileId));
  }, [scenarioText, templates, vendorProfiles]);

  const chooseTemplate = (
    nextTemplateId: string,
    draft: ClinicalArchetypeDraft | undefined = selectedDraft,
  ): void => {
    const template = templates.find((candidate) => candidate.scenarioId === nextTemplateId);
    if (!template) return;
    setTemplateId(nextTemplateId);
    setScenario(scenarioFromTemplate(template, draft, vendorProfileId));
  };

  const chooseDraft = (nextDraftId: string): void => {
    setDraftId(nextDraftId);
    const draft = drafts.find((candidate) => candidate.draftId === nextDraftId);
    if (!draft) {
      const template =
        templates.find((candidate) => candidate.scenarioId === templateId) ?? templates[0];
      if (template) chooseTemplate(template.scenarioId, undefined);
      return;
    }
    const compatible = compatibleScenarioTemplates(templates, draft);
    const template = compatible[0];
    if (template) {
      chooseTemplate(template.scenarioId, draft);
      setAssistantStatus({ text: '' });
    } else {
      setAssistantStatus({
        text: 'The current generator has no maintained implementation for a program selected by this profile.',
        kind: 'error',
      });
    }
  };

  useEffect(() => {
    if (requestedDraftId && requestedDraftId !== draftId) chooseDraft(requestedDraftId);
  }, [drafts, requestedDraftId]);

  const chooseVendorProfile = (nextProfileId: string): void => {
    setVendorProfileId(nextProfileId);
    if (scenario) {
      const copy = copyScenario(scenario);
      copy.documents.vendorProfile = nextProfileId;
      setScenario(copy);
      setGenerateStatus({
        text: 'Document presentation updated. Patient and clinical facts are unchanged.',
        kind: 'success',
      });
    }
  };

  const suggestScenario = async (): Promise<void> => {
    if (!scenario) {
      setAssistantStatus({ text: 'The scenario JSON is not valid.', kind: 'error' });
      return;
    }
    if (!selectedDraft && scenarioIntent.trim().length < 10) {
      setAssistantStatus({
        text: 'Describe the scenario change, or select a saved patient profile.',
        kind: 'error',
      });
      return;
    }
    setAssistantBusy(true);
    try {
      const endpoint = selectedDraft
        ? `/v1/clinical-archetype-drafts/${encodeURIComponent(selectedDraft.draftId)}/scenario-suggestion`
        : '/v1/authoring/scenario-suggestion';
      const suggestion = await apiClient.api<ScenarioSpecification>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          schemaVersion: '1.0',
          instruction: scenarioIntent.trim(),
          scenario,
        }),
      });
      setScenario(suggestion);
      const deferred = suggestion.sourceProfile?.deferredDocumentObligations.length ?? 0;
      setAssistantStatus({
        text: `Compiler-valid draft ready. ${deferred ? `${deferred} requested document type${deferred === 1 ? ' remains' : 's remain'} deferred. ` : ''}Review the JSON before generating.`,
        kind: 'success',
      });
    } catch (error) {
      setAssistantStatus({
        text: error instanceof Error ? error.message : String(error),
        kind: 'error',
      });
    } finally {
      setAssistantBusy(false);
    }
  };

  const validateScenario = async (): Promise<void> => {
    if (!scenario) {
      setGenerateStatus({ text: 'The scenario JSON is not valid.', kind: 'error' });
      return;
    }
    try {
      const result = await apiClient.api<{ readonly valid: boolean }>('/v1/scenarios/validate', {
        method: 'POST',
        body: JSON.stringify(scenario),
      });
      setGenerateStatus({
        text: result.valid
          ? 'Schema and controlled compiler validation passed.'
          : 'Validation failed.',
        kind: 'success',
      });
    } catch (error) {
      setGenerateStatus({
        text: error instanceof Error ? error.message : String(error),
        kind: 'error',
      });
    }
  };

  const generateScenario = async (): Promise<void> => {
    if (!scenario) {
      setGenerateStatus({ text: 'The scenario JSON is not valid.', kind: 'error' });
      return;
    }
    setGenerateBusy(true);
    try {
      const key = `studio-${scenario.scenarioId.toLowerCase()}-${scenario.seed}-${crypto.randomUUID()}`;
      const result = await apiClient.api<{ readonly generationRunRecordId: string }>(
        '/v1/generation-runs',
        {
          method: 'POST',
          headers: { 'idempotency-key': key },
          body: JSON.stringify({ scenario, createdBy: 'syn-user-generation-studio' }),
        },
      );
      setGenerateStatus({
        text: `Queued ${result.generationRunRecordId}.`,
        kind: 'success',
      });
      await onGenerated();
    } catch (error) {
      setGenerateStatus({
        text: error instanceof Error ? error.message : String(error),
        kind: 'error',
      });
    } finally {
      setGenerateBusy(false);
    }
  };

  const profileStatus = !selectedDraft
    ? 'No patient profile is selected. Choose a maintained starting template below.'
    : polytraumaProfile(selectedDraft)
      ? `A dedicated typed polytrauma implementation is available. All ${selectedDraft.candidate.documentObligations.length} selected document types will be generated; no IDT care plan or unrelated heart-failure facts will be added.`
      : 'This profile does not yet have a typed clinical implementation. The Studio will not substitute an unrelated patient. You can edit the profile, but generation remains unavailable until an implementation is added.';
  const vendorStatus = selectedVendorProfile
    ? `${selectedVendorProfile.product} · ${label(selectedVendorProfile.fidelityLevel)} · ${label(selectedVendorProfile.publicationStatus)}. Preview theme: ${label(selectedVendorProfile.syntheticPreviewTheme)}.${selectedVendorProfile.publicationStatus === 'candidate-public-evidence' ? ' Synthetic preview only; this is not a vendor-compatible claim.' : ''} ${selectedVendorProfile.restrictions.join(' ')}`
    : 'No presentation profile is available.';
  const ready =
    Boolean(scenario) &&
    (!selectedDraft || scenario?.sourceProfile?.draftId === selectedDraft.draftId);
  const assistantDescription =
    assistantProvider === 'codex-cli'
      ? 'The configured Codex assistant can revise this draft from your plain-language request. You review the result before anything is generated.'
      : 'The offline recorded assistant preserves valid scenario drafts and matches variant requests to known failure rules. Configure the Codex CLI provider for instruction-aware scenario changes.';

  return (
    <section className="panel active" id="panel-generate">
      <div className="layout">
        <div className="card">
          <h2>Create a scenario</h2>
          <p className="meta">
            Choose the patient definition you want. A saved profile is used only when it has its own
            typed clinical implementation; the Studio never substitutes an unrelated patient.
          </p>
          <div className="field">
            <label htmlFor="scenario-profile">Saved patient profile</label>
            <select
              id="scenario-profile"
              value={draftId}
              onChange={(event) => chooseDraft(event.currentTarget.value)}
            >
              <option value="">No saved profile — start from a maintained template</option>
              {drafts.map((draft) => (
                <option key={draft.draftId} value={draft.draftId}>
                  {draft.candidate.displayName} · revision {draft.revision}
                </option>
              ))}
            </select>
          </div>
          <div className="explainer spaced">{profileStatus}</div>
          {!selectedDraft ? (
            <div className="field spaced">
              <label htmlFor="template">Starting template</label>
              <select
                id="template"
                value={templateId}
                onChange={(event) => chooseTemplate(event.currentTarget.value)}
              >
                {templates.map((template) => (
                  <option key={template.scenarioId} value={template.scenarioId}>
                    {template.scenarioId} · {label(template.patient.archetype)}
                  </option>
                ))}
              </select>
              <div className="selection-help">
                This is only a starting point when you are not using a saved patient profile.
              </div>
            </div>
          ) : null}
          <div className="field spaced">
            <label htmlFor="vendor-profile">Document presentation profile</label>
            <select
              id="vendor-profile"
              value={vendorProfileId}
              onChange={(event) => chooseVendorProfile(event.currentTarget.value)}
            >
              {vendorProfiles.map((profile) => {
                const available = vendorProfileAvailable(profile);
                const preview =
                  profile.publicationStatus === 'candidate-public-evidence'
                    ? ' · synthetic preview'
                    : '';
                return (
                  <option key={profile.id} value={profile.id} disabled={!available}>
                    {profile.product} · {label(profile.fidelityLevel)}
                    {preview}
                    {available ? '' : ' · unavailable'}
                  </option>
                );
              })}
            </select>
            <div className="selection-help">
              Controls document layout and presentation only. It never changes the patient or
              clinical facts. Evidence-backed properties are applied; when public evidence does not
              establish printed styling, candidate profiles use visibly distinct, labeled synthetic
              comparison themes rather than claims of vendor appearance.
            </div>
          </div>
          <div className="selection-help">{vendorStatus}</div>
          <details className="advanced spaced">
            <summary>Where presentation profiles come from</summary>
            <p className="fineprint">
              Creating and editing presentation profiles is repository-managed under{' '}
              <code>catalogs/vendor-profiles</code> with supporting evidence under{' '}
              <code>vendor-evidence/evidence-sets</code>. Generic and evidence-backed
              vendor-inspired profiles can be previewed here; vendor-compatible or pixel-accurate
              claims still require approval.
            </p>
          </details>
          <p className="fineprint">
            {scenario
              ? `Scenario ID and reproducibility seed were assigned automatically: ${scenario.scenarioId} · seed ${scenario.seed}. Expert users can still change them in the JSON.`
              : 'Scenario ID and reproducibility seed are assigned automatically. Expert users can still change them in the JSON.'}
          </p>
          <div className="assistant-box">
            <h3>Describe scheduling or emphasis in plain language</h3>
            <p className="meta">
              {assistantDescription} The assistant can adjust schema-valid timing and occurrences,
              but it cannot override typed clinical facts.
            </p>
            <div className="field">
              <label htmlFor="scenario-intent">
                Anything else the assistant should emphasize? (optional with a saved profile)
              </label>
              <textarea
                id="scenario-intent"
                maxLength={2000}
                value={scenarioIntent}
                onChange={(event) => setScenarioIntent(event.currentTarget.value)}
                placeholder="For example: Use a longer episode and emphasize medication reconciliation during recovery."
              />
            </div>
            <div>
              <button
                className="button secondary"
                type="button"
                disabled={assistantBusy}
                onClick={() => void suggestScenario()}
              >
                Draft with assistant
              </button>
            </div>
            <div className={`status ${assistantStatus.kind ?? ''}`}>{assistantStatus.text}</div>
          </div>
          <div className="draft-actions">
            <button
              className="button secondary"
              type="button"
              disabled={!ready}
              onClick={() => void validateScenario()}
            >
              Validate
            </button>
            <button
              className="button"
              type="button"
              disabled={!ready || generateBusy}
              onClick={() => void generateScenario()}
            >
              Generate bundle
            </button>
          </div>
          <p className="fineprint">
            The assistant only edits the draft. The strict schema and controlled compiler must
            accept it, and no bundle is created until you click Generate.
          </p>
          <div className={`status ${generateStatus.kind ?? ''}`}>{generateStatus.text}</div>
        </div>
        <div className="card">
          <h2>Scenario editor</h2>
          <p className="meta">
            The form is generated from the same JSON Schema used by validation. JSON remains
            available for precise editing.
          </p>
          <div className="editor-tabs" role="tablist" aria-label="Scenario editor mode">
            <button
              className="editor-tab"
              aria-selected={editorMode === 'form'}
              type="button"
              onClick={() => setEditorMode('form')}
            >
              Form
            </button>
            <button
              className="editor-tab"
              aria-selected={editorMode === 'json'}
              type="button"
              onClick={() => setEditorMode('json')}
            >
              JSON
            </button>
          </div>
          {editorMode === 'form' && schema && scenario ? (
            <ScenarioForm
              schema={schema}
              value={scenario as unknown as JsonValue}
              onChange={(value) => setScenario(value as unknown as ScenarioSpecification)}
            />
          ) : null}
          {editorMode === 'form' && (!schema || !scenario) ? (
            <div className="empty">
              {schema
                ? 'The scenario JSON must be valid to use the form.'
                : 'Loading scenario schema.'}
            </div>
          ) : null}
          {editorMode === 'json' ? (
            <MonacoEditor
              ariaLabel="Scenario JSON editor"
              className="scenario-editor"
              {...(schema ? { schema } : {})}
              value={scenarioText}
              onChange={setScenarioText}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
