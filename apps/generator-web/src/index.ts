export interface GenerationStudioHtmlOptions {
  readonly automaticLocalSession?: boolean;
  readonly canOpenBundleFolders?: boolean;
  readonly authoringAssistantProvider?: 'codex-cli' | 'recorded';
}

export interface GenerationStudioBootstrap {
  readonly automaticLocalSession: boolean;
  readonly canOpenBundleFolders: boolean;
  readonly authoringAssistantProvider: 'codex-cli' | 'recorded';
}

function bootstrapJson(options: GenerationStudioHtmlOptions): string {
  const bootstrap: GenerationStudioBootstrap = {
    automaticLocalSession: options.automaticLocalSession === true,
    canOpenBundleFolders: options.canOpenBundleFolders === true,
    authoringAssistantProvider: options.authoringAssistantProvider ?? 'recorded',
  };
  return JSON.stringify(bootstrap).replaceAll('<', '\\u003c');
}

export function generationStudioHtml(options: GenerationStudioHtmlOptions = {}): string {
  const automaticLocalSession = options.automaticLocalSession === true;
  const initialState = automaticLocalSession ? 'Connected automatically' : 'Connect to load';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Generation Studio</title>
  <link rel="stylesheet" href="/assets/studio/style.css">
  <script src="/assets/monaco/vs/loader.js"></script>
</head>
<body>
  <div id="root"><main class="shell"><header class="topbar"><div class="brand">Generation Studio</div><div class="topbar-meta"><span class="safety-mark">SYNTHETIC - NOT FOR CLINICAL USE</span><span class="workspace-state">${initialState}</span></div></header><div class="empty">Loading Generation Studio…</div></main></div>
  <script id="generation-studio-bootstrap" type="application/json">${bootstrapJson(options)}</script>
  <script type="module" src="/assets/studio/app.js"></script>
</body>
</html>`;
}
