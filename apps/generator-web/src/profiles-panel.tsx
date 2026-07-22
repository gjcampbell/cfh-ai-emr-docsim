import { useState } from 'react';

import type { ClinicalArchetypeDraft, DocumentTypeDefinition, StatusMessage } from './model.js';
import { label } from './model.js';
import type { StudioApiClient } from './studio-api.js';

interface ProfilesPanelProps {
  readonly apiClient: StudioApiClient;
  readonly documentTypes: readonly DocumentTypeDefinition[];
  readonly drafts: readonly ClinicalArchetypeDraft[];
  readonly loading: boolean;
  readonly onRefresh: () => Promise<void>;
  readonly onUseProfile: (draftId: string) => void;
}

const assessmentDomains = [
  ['cardiopulmonary', 'Cardiopulmonary'],
  ['functional', 'Functional status'],
  ['medication-management', 'Medication management'],
  ['caregiver-support', 'Caregiver support'],
  ['goals-of-care', 'Goals of care'],
  ['integumentary', 'Integumentary and wounds'],
  ['neurocognitive', 'Neurocognitive'],
  ['nutrition-hydration', 'Nutrition and hydration'],
  ['pain', 'Pain'],
  ['psychosocial', 'Psychosocial'],
  ['respiratory', 'Respiratory'],
  ['safety', 'Safety and fall risk'],
] as const;

function selectedValues(formData: FormData, name: string): string[] {
  return formData.getAll(name).map(String);
}

export function ProfilesPanel({
  apiClient,
  documentTypes,
  drafts,
  loading,
  onRefresh,
  onUseProfile,
}: ProfilesPanelProps): React.JSX.Element {
  const [author, setAuthor] = useState('syn-user-generation-studio');
  const [status, setStatus] = useState<StatusMessage>({ text: '' });
  const [busy, setBusy] = useState(false);

  const submitDraft = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const documentObligations = selectedValues(form, 'documents');
    const domains = selectedValues(form, 'domains');
    if (documentObligations.length < 4) {
      setStatus({ text: 'Choose at least four document types.', kind: 'error' });
      return;
    }
    if (domains.length < 3) {
      setStatus({ text: 'Choose at least three clinical areas.', kind: 'error' });
      return;
    }
    const candidate = {
      archetypeId: String(form.get('archetypeId') ?? '').trim(),
      displayName: String(form.get('displayName') ?? '').trim(),
      summary: String(form.get('summary') ?? '').trim(),
      programs: [String(form.get('program') ?? '')],
      careSettings: ['home'],
      ageRange: [Number(form.get('ageMinimum')), Number(form.get('ageMaximum'))],
      complexity: String(form.get('complexity') ?? ''),
      documentObligations,
      contentTargets: {
        assessmentDomains: domains,
        minimumAssessmentFindings: Number(form.get('minimumAssessmentFindings')),
        minimumMedications: Number(form.get('minimumMedications')),
        minimumOrders: Number(form.get('minimumOrders')),
        minimumCarePlanProblems: Number(form.get('minimumCarePlanProblems')),
        narrativeDensity: String(form.get('narrativeDensity') ?? ''),
      },
      sourceProvenance: [
        {
          sourceId: 'generation-studio-authoring-input',
          sourceType: 'synthetic-authoring-input',
          location: String(form.get('sourceLocation') ?? '').trim(),
          retrievedAt: new Date().toISOString().slice(0, 10),
          licenseNote: 'User-authored controlled synthetic specification.',
        },
      ],
    };
    setBusy(true);
    try {
      const record = await apiClient.api<{ readonly draftId: string; readonly revision: number }>(
        '/v1/clinical-archetype-drafts',
        {
          method: 'POST',
          body: JSON.stringify({ candidate, authoredBy: author.trim() }),
        },
      );
      setStatus({
        text: `Saved profile proposal revision ${record.revision} as ${record.draftId}.`,
        kind: 'success',
      });
      await onRefresh();
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async (draft: ClinicalArchetypeDraft): Promise<void> => {
    try {
      const review = await apiClient.api<{ readonly reviewId: string }>('/v1/reviews', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'clinical-archetype',
          targetId: draft.draftId,
          targetContentHash: draft.candidateContentHash,
          submittedBy: author.trim(),
        }),
      });
      setStatus({
        text: `Submitted ${review.reviewId} for clinical and visual review.`,
        kind: 'success',
      });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    }
  };

  const defaultDocuments = [
    'start-of-care-assessment',
    'rn-visit-note',
    'medication-profile',
    'plan-of-care',
  ];

  return (
    <section className="panel active" id="panel-archetypes">
      <div className="layout">
        <div className="card">
          <h2>Propose a reusable patient profile</h2>
          <form className="grid" onSubmit={(event) => void submitDraft(event)}>
            <div className="explainer wide">
              <h3>What you are creating</h3>
              <p>
                A patient profile is a reusable recipe for future synthetic scenarios: the kind of
                patient and care episode, the documents that should exist, and the clinical areas
                those documents should cover. It is not a patient record and does not generate
                documents. Saving creates an immutable proposal for later clinical and visual
                review.
              </p>
            </div>
            <div className="field">
              <label htmlFor="draft-id">Profile ID</label>
              <input
                id="draft-id"
                name="archetypeId"
                required
                placeholder="synthetic-cardiopulmonary-recovery"
              />
            </div>
            <div className="field">
              <label htmlFor="draft-name">Name shown to authors</label>
              <input
                id="draft-name"
                name="displayName"
                required
                placeholder="Synthetic cardiopulmonary recovery"
              />
            </div>
            <div className="field wide">
              <label htmlFor="draft-summary">
                Who is this patient and why are they receiving care?
              </label>
              <textarea
                id="draft-summary"
                name="summary"
                required
                placeholder="For example: An older synthetic home-health patient recovering after a heart-failure hospitalization who needs medication reconciliation, cardiopulmonary monitoring, and functional support."
              />
            </div>
            <div className="field">
              <label htmlFor="draft-program">Program</label>
              <select id="draft-program" name="program" defaultValue="home-health">
                <option value="home-health">Home health</option>
                <option value="hospice">Hospice</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="draft-complexity">Complexity</label>
              <select id="draft-complexity" name="complexity" defaultValue="high">
                <option value="high">High</option>
                <option value="moderate">Moderate</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="draft-age-min">Minimum age</label>
              <input
                id="draft-age-min"
                name="ageMinimum"
                type="number"
                min={0}
                max={120}
                defaultValue={65}
              />
            </div>
            <div className="field">
              <label htmlFor="draft-age-max">Maximum age</label>
              <input
                id="draft-age-max"
                name="ageMaximum"
                type="number"
                min={0}
                max={120}
                defaultValue={90}
              />
            </div>
            <div className="field wide">
              <label htmlFor="draft-documents">Documents this profile should support</label>
              <select
                id="draft-documents"
                name="documents"
                multiple
                required
                aria-describedby="draft-documents-help"
                defaultValue={defaultDocuments}
              >
                {documentTypes.map((definition) => (
                  <option key={definition.documentType} value={definition.documentType}>
                    {definition.title ?? label(definition.documentType)}
                  </option>
                ))}
              </select>
              <div className="selection-help" id="draft-documents-help">
                Choose at least four. Use Ctrl or Command to select more than one.
              </div>
            </div>
            <div className="field wide">
              <label htmlFor="draft-domains">Clinical areas the documents should cover</label>
              <select
                id="draft-domains"
                name="domains"
                multiple
                required
                aria-describedby="draft-domains-help"
                defaultValue={['cardiopulmonary', 'functional', 'medication-management']}
              >
                {assessmentDomains.map(([value, title]) => (
                  <option key={value} value={value}>
                    {title}
                  </option>
                ))}
              </select>
              <div className="selection-help" id="draft-domains-help">
                Choose at least three areas that should be represented in the synthetic record.
              </div>
            </div>
            <details className="advanced wide">
              <summary>Advanced minimum content targets</summary>
              <div className="grid">
                <NumberField
                  id="draft-findings"
                  label="Assessment findings"
                  name="minimumAssessmentFindings"
                  minimum={3}
                  maximum={100}
                  value={24}
                />
                <NumberField
                  id="draft-medications"
                  label="Medications"
                  name="minimumMedications"
                  minimum={0}
                  maximum={30}
                  value={4}
                />
                <NumberField
                  id="draft-orders"
                  label="Orders"
                  name="minimumOrders"
                  minimum={0}
                  maximum={30}
                  value={4}
                />
                <NumberField
                  id="draft-care-plan"
                  label="Care-plan problems"
                  name="minimumCarePlanProblems"
                  minimum={1}
                  maximum={30}
                  value={3}
                />
                <div className="field">
                  <label htmlFor="draft-density">Narrative detail</label>
                  <select id="draft-density" name="narrativeDensity" defaultValue="dense">
                    <option value="dense">Dense</option>
                    <option value="standard">Standard</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="draft-source">Synthetic source location</label>
                  <input
                    id="draft-source"
                    name="sourceLocation"
                    defaultValue="synthetic://generation-studio-authoring-input"
                  />
                </div>
              </div>
            </details>
            <div className="field">
              <label htmlFor="draft-author">Authored by</label>
              <input
                id="draft-author"
                value={author}
                onChange={(event) => setAuthor(event.currentTarget.value)}
              />
            </div>
            <div className="wide">
              <button className="button" type="submit" disabled={busy}>
                Save immutable profile proposal
              </button>
            </div>
          </form>
          <div className={`status ${status.kind ?? ''}`}>{status.text}</div>
        </div>
        <div className="card">
          <div className="toolbar">
            <div>
              <h2>Profile proposals</h2>
              <div className="meta">Reviewable recipes, not generation-ready scenarios</div>
            </div>
            <button className="button secondary" type="button" onClick={() => void onRefresh()}>
              Refresh
            </button>
          </div>
          <div className="stack">
            {loading ? <div className="empty">Loading profile proposals.</div> : null}
            {!loading && drafts.length === 0 ? (
              <div className="empty">No patient-profile proposals in this workspace.</div>
            ) : null}
            {drafts.map((draft) => (
              <article className="run draft" key={draft.draftId}>
                <h3>{draft.candidate.displayName}</h3>
                <div className="meta">
                  {draft.candidate.archetypeId} · revision {draft.revision}
                </div>
                <span className="badge warning" data-field="generationEligibility">
                  {draft.generationEligibility}
                </span>
                <p>{draft.candidate.summary}</p>
                <div className="meta">
                  {draft.candidate.contentTargets.minimumAssessmentFindings} findings ·{' '}
                  {draft.candidate.contentTargets.minimumMedications} medications ·{' '}
                  {draft.candidate.contentTargets.minimumOrders} orders
                </div>
                <div className="draft-actions">
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() => onUseProfile(draft.draftId)}
                  >
                    Use to create scenario
                  </button>
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() => void submitReview(draft)}
                  >
                    Submit for review
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

interface NumberFieldProps {
  readonly id: string;
  readonly label: string;
  readonly maximum: number;
  readonly minimum: number;
  readonly name: string;
  readonly value: number;
}

function NumberField({
  id,
  label: title,
  maximum,
  minimum,
  name,
  value,
}: NumberFieldProps): React.JSX.Element {
  return (
    <div className="field">
      <label htmlFor={id}>{title}</label>
      <input id={id} name={name} type="number" min={minimum} max={maximum} defaultValue={value} />
    </div>
  );
}
