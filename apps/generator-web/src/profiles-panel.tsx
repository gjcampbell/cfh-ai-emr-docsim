import { useState } from 'react';

import type { PatientProfile, StatusMessage } from './model.js';
import type { StudioApiClient } from './studio-api.js';

interface ProfilesPanelProps {
  readonly apiClient: StudioApiClient;
  readonly assistantProvider: 'codex-cli' | 'recorded';
  readonly profiles: readonly PatientProfile[];
  readonly loading: boolean;
  readonly onRefresh: () => Promise<void>;
  readonly onUseProfile: (profileId: string) => void;
}

export function ProfilesPanel({
  apiClient,
  assistantProvider,
  profiles,
  loading,
  onRefresh,
  onUseProfile,
}: ProfilesPanelProps): React.JSX.Element {
  const [status, setStatus] = useState<StatusMessage>({ text: '' });
  const [busy, setBusy] = useState(false);

  const createProfile = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '').trim();
    const description = String(form.get('description') ?? '').trim();
    setBusy(true);
    try {
      const profile = await apiClient.api<PatientProfile>('/v1/patient-profiles', {
        method: 'POST',
        body: JSON.stringify({ schemaVersion: '1.0', name, description }),
      });
      setStatus({
        text: `${profile.name} is ready to use in a scenario.`,
        kind: 'success',
      });
      formElement.reset();
      await onRefresh();
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel active" id="panel-profiles">
      <div className="layout">
        <div className="card">
          <h2>Create a patient profile</h2>
          <form className="grid" onSubmit={(event) => void createProfile(event)}>
            <div className="explainer wide">
              <h3>Describe the patient in your own words</h3>
              <p>
                Give the patient a memorable name and, if you like, a short everyday description.
                {assistantProvider === 'codex-cli'
                  ? ' The configured LLM builds an original, realistic clinical setup at maximum reasoning effort.'
                  : ' The offline fixture builds a deterministic clinical setup for testing.'}{' '}
                The saved profile is ready to use immediately.
              </p>
            </div>
            <div className="field wide">
              <label htmlFor="profile-name">Patient profile name</label>
              <input
                id="profile-name"
                name="name"
                required
                minLength={3}
                maxLength={120}
                placeholder="For example: Maria's stroke recovery"
              />
            </div>
            <div className="field wide">
              <label htmlFor="profile-description">
                What should this patient be like? (optional)
              </label>
              <textarea
                id="profile-description"
                name="description"
                maxLength={2000}
                placeholder="For example: An older adult returning home after a stroke who needs nursing and rehabilitation visits."
              />
              <div className="selection-help">
                A short phrase is enough. Leave this blank if you want the assistant to propose a
                realistic patient from the name alone.
              </div>
            </div>
            <div className="wide">
              <button className="button" type="submit" disabled={busy}>
                {busy
                  ? 'Building clinical profile…'
                  : assistantProvider === 'codex-cli'
                    ? 'Create patient profile with LLM'
                    : 'Create patient profile'}
              </button>
            </div>
          </form>
          <div className={`status ${status.kind ?? ''}`}>{status.text}</div>
        </div>
        <div className="card">
          <div className="toolbar">
            <div>
              <h2>Patient profiles</h2>
              <div className="meta">Ready-to-use synthetic patients</div>
            </div>
            <button className="button secondary" type="button" onClick={() => void onRefresh()}>
              Refresh
            </button>
          </div>
          <div className="stack">
            {loading ? <div className="empty">Loading patient profiles.</div> : null}
            {!loading && profiles.length === 0 ? (
              <div className="empty">No patient profiles in this workspace.</div>
            ) : null}
            {profiles.map((profile) => (
              <article className="run profile-record" key={profile.profileId}>
                <h3>{profile.name}</h3>
                <p>{profile.description}</p>
                <div className="draft-actions">
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() => onUseProfile(profile.profileId)}
                  >
                    Use to create scenario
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
