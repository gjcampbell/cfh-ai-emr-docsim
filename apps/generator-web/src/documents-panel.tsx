import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MonacoEditor } from './monaco-editor.js';
import type {
  BrowserBundle,
  BrowserDocument,
  DocumentFormat,
  LibraryEntry,
  StatusMessage,
  TargetedVariantRequest,
} from './model.js';
import {
  dateOnly,
  dateTime,
  expectedIssues,
  formatLabel,
  label,
  orderedDocuments,
  orderedVariants,
  preferredDocumentFormat,
  ruleDefinitions,
  targetedVariantDocumentPairs,
  variantExplanation,
  variantName,
} from './model.js';
import type { StudioApiClient } from './studio-api.js';

interface PreviewState {
  readonly kind: 'empty' | 'image' | 'json' | 'object' | 'xml';
  readonly text?: string;
  readonly url?: string;
}

interface Selection {
  readonly caseKey: string;
  readonly documentId: string | null;
  readonly variant: string;
}

interface DocumentsPanelProps {
  readonly apiClient: StudioApiClient;
  readonly library: readonly LibraryEntry[];
  readonly loading: boolean;
  readonly onCreateCompleteBase: (profileId: string | undefined) => void;
  readonly onQueuedVariant: () => Promise<void>;
  readonly onRefresh: () => Promise<void>;
  readonly setStatus: (message: StatusMessage) => void;
  readonly status: StatusMessage;
}

function Status({ message }: { readonly message: StatusMessage }): React.JSX.Element {
  return <div className={`status ${message.kind ?? ''}`}>{message.text}</div>;
}

function initialSelection(library: readonly LibraryEntry[]): Selection | null {
  const first = library[0];
  const firstVariant = first ? orderedVariants(first)[0] : undefined;
  const firstBundle = firstVariant ? first?.variants[firstVariant] : undefined;
  const firstDocument = firstBundle ? orderedDocuments(firstBundle)[0] : undefined;
  return first && firstVariant
    ? { caseKey: first.key, variant: firstVariant, documentId: firstDocument?.documentId ?? null }
    : null;
}

export function DocumentsPanel({
  apiClient,
  library,
  loading,
  onCreateCompleteBase,
  onQueuedVariant,
  onRefresh,
  setStatus,
  status,
}: DocumentsPanelProps): React.JSX.Element {
  const [selection, setSelection] = useState<Selection | null>(() => initialSelection(library));
  const [expandedVariants, setExpandedVariants] = useState<ReadonlySet<string>>(new Set());
  const [selectedFormatId, setSelectedFormatId] = useState('');
  const [selectedArtifactType, setSelectedArtifactType] = useState('pdf');
  const selectedArtifactTypeRef = useRef('pdf');
  const [preview, setPreview] = useState<PreviewState>({ kind: 'empty' });
  const previewUrlRef = useRef<string | null>(null);
  const previewAnchorRef = useRef<HTMLDivElement | null>(null);
  const [bundleDownloading, setBundleDownloading] = useState<string | null>(null);
  const [targetIntent, setTargetIntent] = useState('');
  const [targetName, setTargetName] = useState('');
  const [targetExplanation, setTargetExplanation] = useState('');
  const [relatedDocumentId, setRelatedDocumentId] = useState('');
  const [targetStatus, setTargetStatus] = useState<StatusMessage>({
    text: 'Choose a comparison document, then name the controlled variant.',
  });
  const [targetBusy, setTargetBusy] = useState(false);

  const selectedEntry = useMemo(
    () => library.find((entry) => entry.key === selection?.caseKey),
    [library, selection?.caseKey],
  );
  const selectedBundle = selectedEntry?.variants[selection?.variant ?? ''];
  const selectedDocument = selectedBundle?.documents[selection?.documentId ?? ''];
  const documentPairOptions = useMemo(
    () =>
      selectedBundle && selectedDocument
        ? targetedVariantDocumentPairs(selectedDocument, orderedDocuments(selectedBundle))
        : [],
    [selectedBundle, selectedDocument],
  );
  const selectedDocumentPair =
    documentPairOptions.find((option) => option.relatedDocument.documentId === relatedDocumentId) ??
    documentPairOptions[0];

  const clearPreviewUrl = useCallback(() => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
  }, []);

  const previewFormat = useCallback(
    async (
      bundle: BrowserBundle,
      document: BrowserDocument,
      format: DocumentFormat,
      rememberArtifactType = false,
    ) => {
      clearPreviewUrl();
      const target = `${bundle.base}/artifacts/${encodeURIComponent(format.artifactId)}`;
      if (format.contentType.startsWith('application/json')) {
        const value = await apiClient.api<unknown>(target);
        setPreview({ kind: 'json', text: JSON.stringify(value, null, 2) });
      } else if (format.contentType.startsWith('application/xml')) {
        const blob = await apiClient.blob(target);
        setPreview({ kind: 'xml', text: await blob.text() });
      } else {
        const blob = await apiClient.blob(target);
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        setPreview({
          kind: format.contentType.startsWith('image/') ? 'image' : 'object',
          url,
        });
      }
      setSelectedFormatId(format.artifactId);
      if (rememberArtifactType) {
        selectedArtifactTypeRef.current = format.artifactType;
        setSelectedArtifactType(format.artifactType);
      }
    },
    [apiClient, clearPreviewUrl],
  );

  const selectDocument = useCallback(
    async (entry: LibraryEntry, variant: string, document: BrowserDocument) => {
      const bundle = entry.variants[variant];
      if (!bundle) throw new Error('That variant is not available.');
      const preferred = preferredDocumentFormat(document, selectedArtifactTypeRef.current);
      if (!preferred) throw new Error('That document has no previewable formats.');
      setSelection({ caseKey: entry.key, variant, documentId: document.documentId });
      setRelatedDocumentId('');
      await previewFormat(bundle, document, preferred);
    },
    [previewFormat],
  );

  useEffect(() => {
    const first = library[0];
    const firstVariant = first ? orderedVariants(first)[0] : undefined;
    const firstBundle = firstVariant ? first?.variants[firstVariant] : undefined;
    const firstDocument = firstBundle ? orderedDocuments(firstBundle)[0] : undefined;
    if (!first || !firstVariant || !firstBundle) {
      setSelection(null);
      clearPreviewUrl();
      setPreview({ kind: 'empty' });
      return;
    }
    setExpandedVariants(new Set([`${first.key}|${firstVariant}`]));
    setSelection({ caseKey: first.key, variant: firstVariant, documentId: null });
    if (firstDocument) {
      void selectDocument(first, firstVariant, firstDocument).catch((error: unknown) =>
        setStatus({ text: error instanceof Error ? error.message : String(error), kind: 'error' }),
      );
    }
  }, [clearPreviewUrl, library, selectDocument, setStatus]);

  useEffect(() => clearPreviewUrl, [clearPreviewUrl]);

  const selectVariant = (entry: LibraryEntry, variant: string): void => {
    setSelection({ caseKey: entry.key, variant, documentId: null });
    clearPreviewUrl();
    setPreview({ kind: 'empty' });
    setSelectedFormatId('');
    setTargetIntent('');
    setTargetName('');
    setTargetExplanation('');
    setRelatedDocumentId('');
    setTargetStatus({ text: 'Choose a comparison document, then name the controlled variant.' });
  };

  const toggleVariant = (entry: LibraryEntry, variant: string): void => {
    const key = `${entry.key}|${variant}`;
    setExpandedVariants((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    if (!expandedVariants.has(key)) selectVariant(entry, variant);
  };

  const downloadVariantDocuments = async (bundle: BrowserBundle): Promise<void> => {
    setBundleDownloading(bundle.manifest.runId);
    try {
      const blob = await apiClient.blob(
        `${bundle.base}/documents.zip?artifactType=${encodeURIComponent(selectedArtifactType)}`,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `synthetic-${bundle.manifest.runId}-${selectedArtifactType}.zip`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setStatus({
        text: `Downloaded all ${formatLabel({
          artifactId: '',
          artifactType: selectedArtifactType,
          contentType: '',
        }).toLowerCase()} documents in this variant.`,
        kind: 'success',
      });
    } finally {
      setBundleDownloading(null);
    }
  };

  const suggestTargetedVariant = async (): Promise<void> => {
    if (!selectedEntry || !selectedBundle || selection?.variant !== 'base') {
      setTargetStatus({ text: 'Select an immutable base bundle first.', kind: 'error' });
      return;
    }
    if (!selectedDocumentPair) {
      setTargetStatus({ text: 'Choose a compatible comparison document first.', kind: 'error' });
      return;
    }
    setTargetBusy(true);
    try {
      const suggestion = await apiClient.api<{
        readonly explanation: string;
        readonly name: string;
        readonly targetRuleIds: readonly string[];
      }>(
        `/v1/generation-runs/${encodeURIComponent(selectedBundle.generationRunRecordId)}/targeted-variant-suggestion`,
        {
          method: 'POST',
          body: JSON.stringify({
            schemaVersion: '1.0',
            instruction: targetIntent.trim(),
            triggerDocumentId: selectedDocumentPair.triggerDocumentId,
            comparisonDocumentId: selectedDocumentPair.comparisonDocumentId,
          }),
        },
      );
      setTargetName(suggestion.name);
      setTargetExplanation(suggestion.explanation);
      setTargetStatus({
        text: 'Suggestion ready. Review it, then explicitly create the immutable variant.',
        kind: 'success',
      });
    } catch (error) {
      setTargetStatus({
        text: error instanceof Error ? error.message : String(error),
        kind: 'error',
      });
    } finally {
      setTargetBusy(false);
    }
  };

  const createTargetedVariant = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!selectedEntry || !selectedBundle || selection?.variant !== 'base') {
      setTargetStatus({ text: 'Select an immutable base bundle first.', kind: 'error' });
      return;
    }
    if (!selectedDocumentPair) {
      setTargetStatus({ text: 'Choose a compatible comparison document first.', kind: 'error' });
      return;
    }
    setTargetBusy(true);
    try {
      const key = `targeted-${selectedBundle.manifest.runId}-${crypto.randomUUID()}`;
      const result = await apiClient.api<{
        readonly targetedVariantRequest: TargetedVariantRequest;
      }>(
        `/v1/generation-runs/${encodeURIComponent(selectedBundle.generationRunRecordId)}/targeted-variants`,
        {
          method: 'POST',
          headers: { 'idempotency-key': key },
          body: JSON.stringify({
            name: targetName.trim(),
            explanation: targetExplanation.trim(),
            targetRuleIds: [selectedDocumentPair.ruleId],
            triggerDocumentId: selectedDocumentPair.triggerDocumentId,
            comparisonDocumentId: selectedDocumentPair.comparisonDocumentId,
            requestedBy: 'syn-user-generation-studio',
          }),
        },
      );
      setTargetStatus({
        text: `Queued immutable variant ${result.targetedVariantRequest.variantId}.`,
        kind: 'success',
      });
      await onQueuedVariant();
    } catch (error) {
      setTargetStatus({
        text: error instanceof Error ? error.message : String(error),
        kind: 'error',
      });
    } finally {
      setTargetBusy(false);
    }
  };

  const documentTotal = library.reduce(
    (total, entry) =>
      total +
      Object.values(entry.variants).reduce(
        (sum, bundle) => sum + orderedDocuments(bundle).length,
        0,
      ),
    0,
  );
  const variantTotal = library.reduce(
    (total, entry) => total + Object.keys(entry.variants).length,
    0,
  );
  const profileCount = new Set(library.map((entry) => entry.profileName)).size;
  const computedStatus =
    status.text || loading
      ? status
      : library.length
        ? {
            text: `${documentTotal} document${documentTotal === 1 ? '' : 's'} across ${variantTotal} variant${variantTotal === 1 ? '' : 's'} and ${profileCount} patient profile${profileCount === 1 ? '' : 's'}.`,
            kind: 'success' as const,
          }
        : { text: 'No browsable documents loaded.' };

  const availableRules = selectedDocumentPair ? [selectedDocumentPair.ruleId] : [];
  const issues = selectedBundle ? expectedIssues(selectedBundle) : [];

  return (
    <section className="panel active" id="panel-documents">
      <div className="layout documents-layout">
        <div className="card library-card">
          <div className="toolbar">
            <div>
              <h2>Document library</h2>
              <div className="meta">Patient profile → scenario → variant → document</div>
            </div>
            <button className="button secondary" type="button" onClick={() => void onRefresh()}>
              Refresh
            </button>
          </div>
          <Status message={computedStatus} />
          <div id="document-tree">
            {loading ? <div className="empty">Loading browsable documents.</div> : null}
            {!loading && library.length === 0 ? (
              <div className="empty">No completed, published documents in this workspace.</div>
            ) : null}
            {library.map((entry) => {
              const producerVersions = [
                ...new Set(Object.values(entry.variants).map((bundle) => bundle.producerVersion)),
              ].sort();
              return (
                <details className="case-tree" key={entry.key}>
                  <summary>
                    <span className="bundle-summary">
                      <span className="bundle-scenario" title={entry.run.scenarioId}>
                        {entry.run.scenarioId}
                      </span>
                      <span className="bundle-document-count">
                        · {entry.documentTypes.length} doc types
                      </span>
                      <time className="bundle-created-at" dateTime={entry.run.requestedAt}>
                        · {dateTime(entry.run.requestedAt)}
                      </time>
                    </span>
                  </summary>
                  <div className="case-facts">
                    <Fact name="Patient profile" value={entry.profileName} />
                    <Fact name="Pipeline" value={producerVersions.join(', ')} />
                    <Fact
                      name="Variants"
                      value={`${Object.keys(entry.variants).length} available`}
                    />
                  </div>
                  <div className="variant-list">
                    {orderedVariants(entry).map((variant) => {
                      const bundle = entry.variants[variant];
                      if (!bundle) return null;
                      const documents = orderedDocuments(bundle);
                      const expansionKey = `${entry.key}|${variant}`;
                      const expanded = expandedVariants.has(expansionKey);
                      const selected =
                        selection?.caseKey === entry.key && selection.variant === variant;
                      return (
                        <section
                          className={`variant-item${selected ? ' selected' : ''}`}
                          data-case-key={entry.key}
                          data-variant={variant}
                          key={variant}
                        >
                          <div className="variant-row">
                            <button
                              className="variant-toggle"
                              type="button"
                              data-testid="variant-list-item"
                              aria-expanded={expanded}
                              onClick={() => toggleVariant(entry, variant)}
                            >
                              <span className="variant-name">
                                {variantName(bundle, variant)} · {documents.length} document
                                {documents.length === 1 ? '' : 's'}
                              </span>
                              <span className="variant-explanation">
                                {variantExplanation(bundle, variant)}
                              </span>
                              <span className="variant-bundle">{bundle.manifest.runId}</span>
                            </button>
                            <button
                              className="variant-download"
                              type="button"
                              data-testid="download-variant-documents"
                              aria-label={`Download all ${formatLabel({
                                artifactId: '',
                                artifactType: selectedArtifactType,
                                contentType: '',
                              })} documents in this variant as a ZIP`}
                              title={`Download all ${formatLabel({
                                artifactId: '',
                                artifactType: selectedArtifactType,
                                contentType: '',
                              })} documents in this variant as a ZIP`}
                              disabled={
                                bundleDownloading === bundle.manifest.runId ||
                                !documents.some((document) =>
                                  document.formats.some(
                                    (format) => format.artifactType === selectedArtifactType,
                                  ),
                                )
                              }
                              onClick={() =>
                                void downloadVariantDocuments(bundle).catch((error: unknown) =>
                                  setStatus({
                                    text: error instanceof Error ? error.message : String(error),
                                    kind: 'error',
                                  }),
                                )
                              }
                            >
                              <svg
                                aria-hidden="true"
                                className="variant-download-icon"
                                focusable="false"
                                viewBox="0 0 24 24"
                              >
                                <path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3" />
                              </svg>
                            </button>
                          </div>
                          {expanded ? (
                            <div className="tree-files">
                              {documents.map((document) => {
                                const occurrence = [
                                  dateOnly(document.canonicalOccurrenceAt),
                                  document.occurrenceId && document.occurrenceId !== 'default'
                                    ? label(document.occurrenceId)
                                    : '',
                                  document.eventType ? label(document.eventType) : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ');
                                return (
                                  <button
                                    className={`tree-file${selection?.documentId === document.documentId && selected ? ' selected' : ''}`}
                                    data-testid="document-file"
                                    type="button"
                                    key={document.documentId}
                                    onClick={() =>
                                      void selectDocument(entry, variant, document).catch(
                                        (error: unknown) =>
                                          setStatus({
                                            text:
                                              error instanceof Error
                                                ? error.message
                                                : String(error),
                                            kind: 'error',
                                          }),
                                      )
                                    }
                                  >
                                    <span className="tree-file-title">{document.title}</span>
                                    <span className="tree-file-date">{occurrence}</span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </section>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </div>
        </div>

        <div className="card viewer-card">
          <h2 className="document-heading">
            {selectedDocument?.title ??
              (selectedBundle && selection
                ? variantName(selectedBundle, selection.variant)
                : 'Select a variant or document')}
          </h2>
          <div className="meta">
            {selectedDocument && selectedEntry && selection
              ? `${dateTime(selectedDocument.canonicalOccurrenceAt)} · ${variantName(selectedBundle!, selection.variant)} · ${selectedEntry.profileName} · ${selectedEntry.run.scenarioId}`
              : selectedEntry && selection
                ? `Patient profile: ${selectedEntry.profileName} · Scenario: ${selectedEntry.run.scenarioId} · Created: ${dateTime(selectedEntry.run.completedAt ?? selectedEntry.run.requestedAt)}`
                : 'Expand a variant to see its documents and expected QA outcomes.'}
          </div>
          {selectedDocument && selectedBundle ? (
            <div className="document-preview-controls">
              <div className="document-format-control">
                <label htmlFor="document-format">Preview format</label>
                <select
                  id="document-format"
                  aria-label="Document preview format"
                  value={selectedFormatId}
                  onChange={(event) => {
                    const format = selectedDocument.formats.find(
                      (candidate) => candidate.artifactId === event.currentTarget.value,
                    );
                    if (format) {
                      void previewFormat(selectedBundle, selectedDocument, format, true).catch(
                        (error: unknown) =>
                          setStatus({
                            text: error instanceof Error ? error.message : String(error),
                            kind: 'error',
                          }),
                      );
                    }
                  }}
                >
                  {selectedDocument.formats.map((format) => (
                    <option key={format.artifactId} value={format.artifactId}>
                      {formatLabel(format)}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="button secondary preview-jump"
                type="button"
                onClick={() => {
                  previewAnchorRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                  });
                  previewAnchorRef.current?.focus({ preventScroll: true });
                }}
              >
                Jump to document preview
              </button>
            </div>
          ) : null}
          {selectedBundle && selectedEntry && selection ? (
            <section className="variant-details" aria-live="polite">
              <h3>{variantName(selectedBundle, selection.variant)}</h3>
              <p className="variant-details-copy">
                {variantExplanation(selectedBundle, selection.variant)}
              </p>
              <div className="meta">
                {Object.keys(selectedBundle.documents).length} documents ·{' '}
                {selectedEntry.profileName} · {selectedEntry.run.scenarioId}
              </div>
              <details className="issues-disclosure" key={`issues-${selection.variant}`}>
                <summary>Expected issues ({issues.length})</summary>
                <div className="issue-list">
                  {issues.length === 0 ? (
                    <div className="no-issues">No expected issues are active in this variant.</div>
                  ) : null}
                  {issues.map((finding) => (
                    <article className="issue" key={`${finding.ruleId}-${finding.summary}`}>
                      <div className="issue-head">
                        <strong>{finding.ruleId}</strong>
                        <span
                          className={`badge ${finding.disposition === 'finding' ? 'warning' : ''}`}
                        >
                          {label(finding.disposition)}
                        </span>
                        <span className="meta">{label(finding.severity)} severity</span>
                      </div>
                      <div className="issue-summary">{finding.summary}</div>
                    </article>
                  ))}
                </div>
              </details>
              {selection.variant === 'base' ? (
                availableRules.length ? (
                  <details
                    className="targeted-variant-authoring"
                    key={selectedBundle.manifest.runId}
                  >
                    <summary>Create a targeted failure variant</summary>
                    <form
                      className="targeted-form"
                      onSubmit={(event) => void createTargetedVariant(event)}
                    >
                      <div className="field">
                        <label htmlFor="targeted-variant-related-document">
                          Compare with another document
                        </label>
                        <select
                          id="targeted-variant-related-document"
                          value={selectedDocumentPair?.relatedDocument.documentId ?? ''}
                          onChange={(event) => {
                            setRelatedDocumentId(event.currentTarget.value);
                            setTargetStatus({
                              text: 'Review the controlled failure for this document pair.',
                            });
                          }}
                        >
                          {documentPairOptions.map((option) => (
                            <option
                              key={`${option.ruleId}-${option.relatedDocument.documentId}`}
                              value={option.relatedDocument.documentId}
                            >
                              {option.relatedDocument.title} ·{' '}
                              {dateOnly(option.relatedDocument.canonicalOccurrenceAt)} ·{' '}
                              {option.ruleId}
                            </option>
                          ))}
                        </select>
                        <p className="meta">
                          The selected {selectedDocument?.title} remains the starting document. The
                          pair determines which controlled failure can be generated.
                        </p>
                      </div>
                      <div className="assistant-box">
                        <h3>Ask the assistant</h3>
                        <p className="meta">
                          Describe the exact QA case you want. The assistant will suggest a name,
                          explanation, and available failure rules; it will not create anything.
                        </p>
                        <div className="field">
                          <label htmlFor="targeted-variant-intent">
                            What should this variant test?
                          </label>
                          <textarea
                            id="targeted-variant-intent"
                            minLength={10}
                            maxLength={2000}
                            value={targetIntent}
                            onChange={(event) => setTargetIntent(event.currentTarget.value)}
                            placeholder="For example: Make the medication profile omit one active medication so I can test reconciliation detection."
                          />
                        </div>
                        <div>
                          <button
                            className="button secondary"
                            type="button"
                            disabled={targetBusy}
                            onClick={() => void suggestTargetedVariant()}
                          >
                            Suggest variant
                          </button>
                        </div>
                      </div>
                      <div className="field">
                        <label htmlFor="targeted-variant-name">Variant name</label>
                        <input
                          id="targeted-variant-name"
                          required
                          minLength={3}
                          maxLength={80}
                          value={targetName}
                          onChange={(event) => setTargetName(event.currentTarget.value)}
                          placeholder="Medication reconciliation gap"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="targeted-variant-explanation">
                          Why this variant exists
                        </label>
                        <textarea
                          id="targeted-variant-explanation"
                          required
                          minLength={10}
                          maxLength={500}
                          value={targetExplanation}
                          onChange={(event) => setTargetExplanation(event.currentTarget.value)}
                          placeholder="Describe the precise QA behavior this immutable variant should exercise."
                        />
                      </div>
                      <div>
                        <div className="fact-label">Targeted failures</div>
                        <div className="rule-options">
                          {availableRules.map((ruleId) => (
                            <div className="rule-option controlled-rule-option" key={ruleId}>
                              <span>
                                <strong>{ruleId}</strong> ·{' '}
                                {ruleDefinitions[ruleId] ??
                                  'Controlled targeted documentation failure.'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="targeted-actions">
                        <button className="button" type="submit" disabled={targetBusy}>
                          Create immutable variant
                        </button>
                        <button
                          className="button secondary"
                          type="button"
                          onClick={() =>
                            onCreateCompleteBase(selectedEntry.scenario?.sourceProfile?.profileId)
                          }
                        >
                          Create complete base bundle instead
                        </button>
                      </div>
                      <Status message={targetStatus} />
                    </form>
                  </details>
                ) : (
                  <div
                    className="explainer targeted-variant-unavailable"
                    key={selectedBundle.manifest.runId}
                  >
                    <h3>Create a complete base bundle</h3>
                    <p>
                      Select a document with a supported comparison document to create a controlled
                      failure variant. This base does not have a targetable document pair for the
                      current selection. Failure variants model intentional QA defects; they cannot
                      add missing routine documents.
                    </p>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() =>
                        onCreateCompleteBase(selectedEntry.scenario?.sourceProfile?.profileId)
                      }
                    >
                      Create complete base bundle
                    </button>
                  </div>
                )
              ) : null}
            </section>
          ) : null}
          <div
            aria-label="Document preview container"
            className="preview-container"
            ref={previewAnchorRef}
            tabIndex={-1}
          >
            {preview.kind === 'empty' ? (
              <div className="empty preview-empty">
                Document formats are fetched through the authenticated API and verified against
                completed bundle manifests.
              </div>
            ) : null}
            {preview.kind === 'json' ? (
              <MonacoEditor
                ariaLabel="Synthetic JSON document preview"
                className="viewer monaco-viewer"
                readOnly
                value={preview.text ?? ''}
              />
            ) : null}
            {preview.kind === 'xml' ? (
              <pre className="viewer text-viewer" aria-label="Synthetic XML document preview">
                {preview.text}
              </pre>
            ) : null}
            {preview.kind === 'image' ? (
              <img
                className="viewer image-viewer"
                src={preview.url}
                alt={`${selectedDocument?.title ?? 'Synthetic document'} — preview`}
              />
            ) : null}
            {preview.kind === 'object' ? (
              <iframe
                className="viewer"
                src={preview.url}
                title={`${selectedDocument?.title ?? 'Synthetic document'} — preview`}
              />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function Fact({
  name,
  value,
}: {
  readonly name: string;
  readonly value: string;
}): React.JSX.Element {
  return (
    <div>
      <div className="fact-label">{name}</div>
      <div className="fact-value">{value}</div>
    </div>
  );
}
