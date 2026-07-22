import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { DocumentsPanel } from './documents-panel.js';
import { GeneratePanel } from './generate-panel.js';
import type { GenerationStudioBootstrap } from './index.js';
import type {
  ArtifactEnvelope,
  BrowserBundle,
  BundleManifest,
  Campaign,
  ClinicalArchetypeDraft,
  DocumentCatalogResponse,
  DocumentIndex,
  DocumentTypeDefinition,
  ExpectedQaLedger,
  GenerationRun,
  JsonSchema,
  LibraryEntry,
  LoadedBundleRecord,
  ScenarioSpecification,
  StatusMessage,
  VendorProfile,
} from './model.js';
import { buildDocumentLibrary, dateTime, friendlyRunError, label } from './model.js';
import { ProfilesPanel } from './profiles-panel.js';
import {
  createStudioApiClient,
  rememberCredentials,
  storedCredentials,
  type ConnectionCredentials,
} from './studio-api.js';

type PanelName = 'archetypes' | 'documents' | 'generate' | 'runs';

interface AppProps {
  readonly bootstrap: GenerationStudioBootstrap;
}

function scenarioFor(
  run: GenerationRun,
  campaigns: readonly Campaign[],
): ScenarioSpecification | undefined {
  const campaign = campaigns.find((item) => item.campaignId === run.campaignId);
  return campaign?.scenarios.find((item) => item.scenarioId === run.scenarioId)?.scenario;
}

export function App({ bootstrap }: AppProps): React.JSX.Element {
  const [activePanel, setActivePanel] = useState<PanelName>('documents');
  const [credentials, setCredentials] = useState<ConnectionCredentials>(() =>
    bootstrap.automaticLocalSession
      ? { token: '', tenant: 'syn-tenant-local', workspace: 'syn-workspace-default' }
      : storedCredentials(),
  );
  const credentialsRef = useRef(credentials);
  credentialsRef.current = credentials;
  const apiClient = useMemo(
    () => createStudioApiClient(bootstrap, () => credentialsRef.current),
    [bootstrap],
  );

  const [connected, setConnected] = useState(bootstrap.automaticLocalSession);
  const [runs, setRuns] = useState<readonly GenerationRun[]>([]);
  const [campaigns, setCampaigns] = useState<readonly Campaign[]>([]);
  const [library, setLibrary] = useState<readonly LibraryEntry[]>([]);
  const [templates, setTemplates] = useState<readonly ScenarioSpecification[]>([]);
  const [drafts, setDrafts] = useState<readonly ClinicalArchetypeDraft[]>([]);
  const [vendorProfiles, setVendorProfiles] = useState<readonly VendorProfile[]>([]);
  const [documentTypes, setDocumentTypes] = useState<readonly DocumentTypeDefinition[]>([]);
  const [scenarioSchema, setScenarioSchema] = useState<JsonSchema | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(bootstrap.automaticLocalSession);
  const [draftsLoading, setDraftsLoading] = useState(bootstrap.automaticLocalSession);
  const [libraryStatus, setLibraryStatus] = useState<StatusMessage>({
    text: bootstrap.automaticLocalSession ? 'Loading document library…' : 'Connect to load',
  });
  const [runsStatus, setRunsStatus] = useState<StatusMessage>({
    text: bootstrap.automaticLocalSession ? 'Loading…' : 'Connect to load',
  });
  const [requestedDraftId, setRequestedDraftId] = useState('');

  const loadDocumentLibrary = useCallback(
    async (loadedRuns: readonly GenerationRun[], loadedCampaigns: readonly Campaign[]) => {
      const completed = [...loadedRuns]
        .filter((run) => run.status === 'completed' && run.publishedBundles.length > 0)
        .sort((left, right) =>
          String(right.completedAt ?? right.requestedAt).localeCompare(
            String(left.completedAt ?? left.requestedAt),
          ),
        );
      const seenBundleRunIds = new Set<string>();
      const loaded: LoadedBundleRecord[] = [];
      for (const run of completed) {
        const scenario = scenarioFor(run, loadedCampaigns);
        const locators = run.publishedBundles.filter(
          (locator) => !seenBundleRunIds.has(locator.runId),
        );
        for (const locator of locators) seenBundleRunIds.add(locator.runId);
        const bundles = await Promise.all(
          locators.map(async (locator): Promise<BrowserBundle> => {
            const base = `/v1/generation-runs/${encodeURIComponent(run.generationRunRecordId)}/bundles/${encodeURIComponent(locator.runId)}`;
            const envelope = await apiClient.api<ArtifactEnvelope<BundleManifest>>(
              `${base}/manifest`,
            );
            const expectedQaArtifact = envelope.data.artifacts.find(
              (item) => item.artifactType === 'expected-qa-ledger',
            );
            const [expectedQaEnvelope, documentIndex] = await Promise.all([
              expectedQaArtifact
                ? apiClient.api<ArtifactEnvelope<ExpectedQaLedger>>(
                    `${base}/artifacts/${encodeURIComponent(expectedQaArtifact.artifactId)}`,
                  )
                : Promise.resolve(null),
              apiClient.api<DocumentIndex>(`${base}/documents`),
            ]);
            return {
              base,
              generationRunRecordId: run.generationRunRecordId,
              manifest: envelope.data,
              producerVersion: envelope.producerVersion,
              configurationHash: envelope.configurationHash,
              expectedQa: expectedQaEnvelope?.data ?? null,
              documents: Object.fromEntries(
                documentIndex.documents.map((document) => [document.documentId, document]),
              ),
            };
          }),
        );
        for (const bundle of bundles) loaded.push({ run, scenario, bundle });
      }
      const entries = buildDocumentLibrary(loaded);
      setLibrary(entries);
      const documentTotal = entries.reduce(
        (total, entry) =>
          total +
          Object.values(entry.variants).reduce(
            (sum, bundle) => sum + Object.keys(bundle.documents).length,
            0,
          ),
        0,
      );
      const variantTotal = entries.reduce(
        (total, entry) => total + Object.keys(entry.variants).length,
        0,
      );
      const profileCount = new Set(entries.map((entry) => entry.profileName)).size;
      setLibraryStatus(
        entries.length
          ? {
              text: `${documentTotal} document${documentTotal === 1 ? '' : 's'} across ${variantTotal} variant${variantTotal === 1 ? '' : 's'} and ${profileCount} patient profile${profileCount === 1 ? '' : 's'}.`,
              kind: 'success',
            }
          : { text: 'No browsable documents loaded.' },
      );
    },
    [apiClient],
  );

  const loadWorkspace = useCallback(async (): Promise<void> => {
    setLibraryLoading(true);
    setLibraryStatus({ text: 'Loading document library…' });
    setRunsStatus({ text: 'Loading…' });
    try {
      const [loadedRuns, loadedCampaigns] = await Promise.all([
        apiClient.api<readonly GenerationRun[]>('/v1/generation-runs'),
        apiClient.api<readonly Campaign[]>('/v1/campaigns'),
      ]);
      setRuns(loadedRuns);
      setCampaigns(loadedCampaigns);
      setRunsStatus({
        text: `${loadedRuns.length} run${loadedRuns.length === 1 ? '' : 's'} loaded.`,
        kind: 'success',
      });
      await loadDocumentLibrary(loadedRuns, loadedCampaigns);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLibraryStatus({ text: message, kind: 'error' });
      setRunsStatus({ text: message, kind: 'error' });
      throw error;
    } finally {
      setLibraryLoading(false);
    }
  }, [apiClient, loadDocumentLibrary]);

  const loadDrafts = useCallback(async (): Promise<void> => {
    setDraftsLoading(true);
    try {
      setDrafts(
        await apiClient.api<readonly ClinicalArchetypeDraft[]>('/v1/clinical-archetype-drafts'),
      );
    } finally {
      setDraftsLoading(false);
    }
  }, [apiClient]);

  const loadApplicationOptions = useCallback(async (): Promise<void> => {
    setDraftsLoading(true);
    try {
      const [loadedTemplates, loadedDrafts, loadedProfiles, catalogs, schema] = await Promise.all([
        apiClient.api<readonly ScenarioSpecification[]>('/v1/scenario-templates'),
        apiClient.api<readonly ClinicalArchetypeDraft[]>('/v1/clinical-archetype-drafts'),
        apiClient.api<readonly VendorProfile[]>('/v1/vendor-profiles'),
        apiClient.api<readonly DocumentCatalogResponse[]>('/v1/catalog/document-types'),
        apiClient.api<JsonSchema>('/v1/schemas/scenario'),
      ]);
      setTemplates(loadedTemplates);
      setDrafts(loadedDrafts);
      setVendorProfiles(loadedProfiles);
      setScenarioSchema(schema);
      const definitions = catalogs
        .flatMap((item) =>
          Array.isArray(item.definitions)
            ? item.definitions
            : item.documentType
              ? [{ documentType: item.documentType, ...(item.title ? { title: item.title } : {}) }]
              : [],
        )
        .filter((item): item is DocumentTypeDefinition => typeof item.documentType === 'string')
        .sort((left, right) => left.documentType.localeCompare(right.documentType));
      setDocumentTypes([...new Map(definitions.map((item) => [item.documentType, item])).values()]);
    } finally {
      setDraftsLoading(false);
    }
  }, [apiClient]);

  const connect = useCallback(async (): Promise<void> => {
    if (!bootstrap.automaticLocalSession) rememberCredentials(credentialsRef.current);
    await Promise.all([loadWorkspace(), loadApplicationOptions()]);
    setConnected(true);
  }, [bootstrap.automaticLocalSession, loadApplicationOptions, loadWorkspace]);

  useEffect(() => {
    if (!bootstrap.automaticLocalSession) return;
    void connect().catch(() => {
      setConnected(false);
    });
  }, [bootstrap.automaticLocalSession, connect]);

  const moveToRuns = async (): Promise<void> => {
    await loadWorkspace();
    setActivePanel('runs');
  };

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">Generation Studio</div>
        <nav className="tabs" aria-label="Generation Studio workflows">
          <Tab name="documents" active={activePanel} onSelect={setActivePanel}>
            Documents
          </Tab>
          <Tab name="runs" active={activePanel} onSelect={setActivePanel}>
            Generation runs
          </Tab>
          <Tab name="generate" active={activePanel} onSelect={setActivePanel}>
            New bundle
          </Tab>
          <Tab name="archetypes" active={activePanel} onSelect={setActivePanel}>
            Patient profiles
          </Tab>
        </nav>
        <div className="topbar-meta">
          <span className="safety-mark">SYNTHETIC - NOT FOR CLINICAL USE</span>
          <span className={`workspace-state${connected ? '' : ' disconnected'}`}>
            {connected ? <span className="status-dot" /> : null}
            {bootstrap.automaticLocalSession
              ? connected
                ? 'Connected automatically'
                : 'Automatic session unavailable'
              : connected
                ? 'Connected'
                : 'Not connected'}
          </span>
        </div>
      </header>

      {!bootstrap.automaticLocalSession ? (
        <section className="connection" aria-label="Local service connection">
          <div className="field">
            <label htmlFor="token">Local bearer token</label>
            <input
              id="token"
              type="password"
              autoComplete="off"
              value={credentials.token}
              onChange={(event) =>
                setCredentials({ ...credentials, token: event.currentTarget.value })
              }
              placeholder="Bearer token from deployments/local/secrets"
            />
          </div>
          <div className="field">
            <label htmlFor="tenant">Tenant</label>
            <input
              id="tenant"
              value={credentials.tenant}
              onChange={(event) =>
                setCredentials({ ...credentials, tenant: event.currentTarget.value })
              }
            />
          </div>
          <div className="field">
            <label htmlFor="workspace">Workspace</label>
            <input
              id="workspace"
              value={credentials.workspace}
              onChange={(event) =>
                setCredentials({ ...credentials, workspace: event.currentTarget.value })
              }
            />
          </div>
          <button className="button" type="button" onClick={() => void connect()}>
            Connect
          </button>
        </section>
      ) : null}

      <div className={activePanel === 'documents' ? '' : 'hidden'}>
        <DocumentsPanel
          apiClient={apiClient}
          canOpenBundleFolders={bootstrap.canOpenBundleFolders}
          library={library}
          loading={libraryLoading}
          onQueuedVariant={moveToRuns}
          onRefresh={loadWorkspace}
          setStatus={setLibraryStatus}
          status={libraryStatus}
        />
      </div>
      <div className={activePanel === 'runs' ? '' : 'hidden'}>
        <RunsPanel
          campaigns={campaigns}
          onRefresh={loadWorkspace}
          runs={runs}
          status={runsStatus}
        />
      </div>
      <div className={activePanel === 'generate' ? '' : 'hidden'}>
        <GeneratePanel
          apiClient={apiClient}
          assistantProvider={bootstrap.authoringAssistantProvider}
          drafts={drafts}
          onGenerated={moveToRuns}
          requestedDraftId={requestedDraftId}
          schema={scenarioSchema}
          templates={templates}
          vendorProfiles={vendorProfiles}
        />
      </div>
      <div className={activePanel === 'archetypes' ? '' : 'hidden'}>
        <ProfilesPanel
          apiClient={apiClient}
          documentTypes={documentTypes}
          drafts={drafts}
          loading={draftsLoading}
          onRefresh={loadDrafts}
          onUseProfile={(draftId) => {
            setRequestedDraftId(draftId);
            setActivePanel('generate');
          }}
        />
      </div>
    </main>
  );
}

interface TabProps {
  readonly active: PanelName;
  readonly children: React.ReactNode;
  readonly name: PanelName;
  readonly onSelect: (name: PanelName) => void;
}

function Tab({ active, children, name, onSelect }: TabProps): React.JSX.Element {
  return (
    <button
      className="tab"
      aria-selected={active === name}
      data-panel={name}
      type="button"
      onClick={() => onSelect(name)}
    >
      {children}
    </button>
  );
}

interface RunsPanelProps {
  readonly campaigns: readonly Campaign[];
  readonly onRefresh: () => Promise<void>;
  readonly runs: readonly GenerationRun[];
  readonly status: StatusMessage;
}

function RunsPanel({ campaigns, onRefresh, runs, status }: RunsPanelProps): React.JSX.Element {
  return (
    <section className="panel active" id="panel-runs">
      <div className="card history">
        <div className="toolbar">
          <div>
            <h2>Generation runs</h2>
            <div className="meta">Operational history for the current workspace</div>
          </div>
          <button className="button secondary" type="button" onClick={() => void onRefresh()}>
            Refresh
          </button>
        </div>
        <div className={`status ${status.kind ?? ''}`}>{status.text}</div>
        <div className="stack">
          {runs.length === 0 ? (
            <div className="empty">No generation runs in this workspace.</div>
          ) : null}
          {runs.map((run) => {
            const scenario = scenarioFor(run, campaigns);
            return (
              <article className="run" key={run.generationRunRecordId}>
                <div className="run-head">
                  <strong>{run.scenarioId}</strong>
                  <span className={`badge ${run.status}`}>{run.status}</span>
                </div>
                <div className="meta">
                  {scenario ? `${label(scenario.patient.archetype)} · ` : ''}
                  {dateTime(run.completedAt ?? run.requestedAt)}
                </div>
                <div className="meta">
                  {run.generationRunRecordId} · {run.publishedBundles.length} published variant
                  {run.publishedBundles.length === 1 ? '' : 's'}
                </div>
                {run.lastError ? (
                  <div className="history-error">{friendlyRunError(run.lastError)}</div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
