export interface GenerationStudioHtmlOptions {
  readonly automaticLocalSession?: boolean;
  readonly canOpenBundleFolders?: boolean;
  readonly authoringAssistantProvider?: 'codex-cli' | 'recorded';
}

export function generationStudioHtml(options: GenerationStudioHtmlOptions = {}): string {
  const automaticLocalSession = options.automaticLocalSession === true;
  const connection = automaticLocalSession
    ? ''
    : `<section class="connection" aria-label="Local service connection">
      <div class="field"><label for="token">Local bearer token</label><input id="token" type="password" autocomplete="off" placeholder="Bearer token from deployments/local/secrets"></div>
      <div class="field"><label for="tenant">Tenant</label><input id="tenant" value="syn-tenant-local"></div>
      <div class="field"><label for="workspace">Workspace</label><input id="workspace" value="syn-workspace-default"></div>
      <button class="button" id="connect">Connect</button>
    </section>`;
  const workspaceStatus = automaticLocalSession
    ? '<span class="workspace-state"><span class="status-dot"></span>Connected automatically</span>'
    : '<span class="workspace-state disconnected">Not connected</span>';
  const credentialSetup = automaticLocalSession
    ? ''
    : `const stored=(key,fallback)=>sessionStorage.getItem(key)||fallback;
    q('#token').value=stored('syntheticBearer','').replace(/^Bearer /,'');
    q('#tenant').value=stored('syntheticTenant','syn-tenant-local');
    q('#workspace').value=stored('syntheticWorkspace','syn-workspace-default');`;
  const apiClient = automaticLocalSession
    ? `let studioSessionRefreshPromise=null;
    function authHeaders(json=true){return {'x-synthetic-studio-request':'1',...(json?{'content-type':'application/json'}:{})}}
    async function refreshStudioSession(){if(!studioSessionRefreshPromise){studioSessionRefreshPromise=(async()=>{const response=await fetch('/generation-studio',{credentials:'same-origin',cache:'no-store'});if(!response.ok)throw new Error('The local Studio session could not be renewed.');await response.text()})().finally(()=>{studioSessionRefreshPromise=null})}return studioSessionRefreshPromise}
    async function studioFetch(path,options={}){const request=()=>fetch(path,{...options,credentials:'same-origin',headers:{...authHeaders(options.body!==undefined),...(options.headers||{})}});let response=await request();if(response.status===401){await refreshStudioSession();response=await request()}return response}
    async function api(path,options={}){const response=await studioFetch(path,options);const type=response.headers.get('content-type')||'';const value=type.includes('json')?await response.json():await response.text();if(!response.ok)throw new Error(value&&value.error?value.error:typeof value==='string'?value:'Request failed with status '+response.status);return value}
    async function apiBlob(path){const response=await studioFetch(path);if(!response.ok){let message='Request failed with status '+response.status;try{const value=await response.json();message=value.error||message}catch{}throw new Error(message)}return response.blob()}`
    : `function authHeaders(json=true){const token=q('#token').value.trim();return {'authorization':token.startsWith('Bearer ')?token:'Bearer '+token,'x-synthetic-tenant-id':q('#tenant').value.trim(),'x-synthetic-workspace-id':q('#workspace').value.trim(),...(json?{'content-type':'application/json'}:{})}}
    async function api(path,options={}){const response=await fetch(path,{...options,headers:{...authHeaders(options.body!==undefined),...(options.headers||{})}});const type=response.headers.get('content-type')||'';const value=type.includes('json')?await response.json():await response.text();if(!response.ok)throw new Error(value&&value.error?value.error:typeof value==='string'?value:'Request failed with status '+response.status);return value}
    async function apiBlob(path){const response=await fetch(path,{headers:authHeaders(false)});if(!response.ok){let message='Request failed with status '+response.status;try{const value=await response.json();message=value.error||message}catch{}throw new Error(message)}return response.blob()}`;
  const connect = automaticLocalSession
    ? `async function connect(){await Promise.all([loadWorkspace(),loadTemplates(),loadDrafts(),loadVendorProfiles(),loadAuthoringOptions()])}`
    : `async function connect(){sessionStorage.setItem('syntheticBearer','Bearer '+q('#token').value.trim().replace(/^Bearer /,''));sessionStorage.setItem('syntheticTenant',q('#tenant').value.trim());sessionStorage.setItem('syntheticWorkspace',q('#workspace').value.trim());await Promise.all([loadWorkspace(),loadTemplates(),loadDrafts(),loadVendorProfiles(),loadAuthoringOptions()])}
    q('#connect').addEventListener('click',()=>connect().catch(error=>message(q('#library-status'),error.message,'error')));`;
  const startup = automaticLocalSession
    ? `void connect().catch(error=>message(q('#library-status'),error.message,'error'));`
    : '';
  const initialInstruction = automaticLocalSession
    ? 'Loading the configured local workspace…'
    : 'Connect to load';
  const templateInstruction = automaticLocalSession
    ? 'Loading controlled templates'
    : 'Connect to load templates';
  const assistantProvider = options.authoringAssistantProvider ?? 'recorded';
  const assistantDescription =
    assistantProvider === 'codex-cli'
      ? 'The configured Codex assistant can revise this draft from your plain-language request. You review the result before anything is generated.'
      : 'The offline recorded assistant preserves valid scenario drafts and matches variant requests to known failure rules. Configure the Codex CLI provider for instruction-aware scenario changes.';
  const folderButtonScript = options.canOpenBundleFolders
    ? `const folderButton=element('button','variant-folder','Open folder');
        folderButton.type='button';
        folderButton.dataset.testid='open-variant-folder';
        folderButton.title='Open this variant document folder in the operating system file browser';
        folderButton.addEventListener('click',()=>openVariantFolder(bundle,folderButton).catch(error=>message(q('#library-status'),error.message,'error')));
        row.append(folderButton);`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Generation Studio</title>
  <style>
    :root{color-scheme:light;--ink:#102a43;--muted:#587086;--line:#c8d8e2;--paper:#f6fafc;--panel:#fff;--teal:#0b6477;--teal2:#084c61;--red:#a22535;--amber:#a55d08;--shadow:0 12px 32px rgba(16,42,67,.09)}
    *{box-sizing:border-box}body{margin:0;background:#f3f7f9;color:var(--ink);font:15px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;min-height:100vh}button,input,select,textarea{font:inherit}button{cursor:pointer}.shell{max-width:1560px;margin:auto;padding:0 20px 22px}.topbar{min-height:62px;display:flex;align-items:stretch;gap:22px;border-bottom:1px solid var(--line);background:rgba(243,247,249,.96);position:sticky;top:0;z-index:10}.brand{display:flex;align-items:center;color:var(--teal2);font-size:17px;font-weight:900;white-space:nowrap}.tabs{display:flex;gap:2px;align-items:stretch;flex:1}.tab{border:0;background:transparent;color:var(--muted);font-weight:800;padding:0 14px;border-bottom:3px solid transparent}.tab[aria-selected="true"]{color:var(--teal2);border-bottom-color:var(--teal)}.topbar-meta{display:flex;align-items:center;gap:8px}.safety-mark{color:#7a4305;background:#fff0d9;border-radius:999px;padding:5px 9px;font-size:10px;font-weight:900;letter-spacing:.04em}.workspace-state{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);background:white;border-radius:999px;padding:5px 10px;color:#17613f;font-size:12px;font-weight:800;white-space:nowrap}.workspace-state.disconnected{color:var(--muted)}.status-dot{width:7px;height:7px;border-radius:50%;background:#2a9d65}.connection{display:grid;grid-template-columns:minmax(220px,1.4fr) minmax(180px,1fr) minmax(190px,1fr) auto;gap:12px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px;margin:16px 0}.panel{display:none;padding-top:18px}.panel.active{display:block}.layout{display:grid;grid-template-columns:minmax(390px,.9fr) minmax(560px,1.5fr);gap:16px;align-items:start}.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;box-shadow:var(--shadow)}.card h2,.card h3{margin-top:0;color:var(--teal2)}.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}.toolbar h2{margin-bottom:2px}.field{display:grid;gap:6px}.field label{font-size:12px;font-weight:800;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}.field input,.field select,.field textarea{width:100%;border:1px solid #abc3d1;border-radius:8px;background:white;padding:10px 11px;color:var(--ink)}.field textarea{min-height:96px;resize:vertical}.button{border:0;border-radius:8px;padding:9px 14px;background:var(--teal);color:white;font-weight:800}.button:hover{background:var(--teal2)}.button:disabled{cursor:wait;opacity:.6}.button.secondary{background:#e5f0f3;color:var(--teal2)}.stack{display:grid;gap:10px}.run{border:1px solid var(--line);border-radius:9px;padding:12px;background:var(--paper)}.run-head{display:flex;justify-content:space-between;gap:10px}.run strong{word-break:break-word}.meta{color:var(--muted);font-size:13px}.badge{display:inline-flex;align-items:center;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;background:#e4eef2;color:var(--teal2)}.badge.completed{background:#daf3e8;color:#17613f}.badge.failed{background:#f9dfe2;color:#8c2230}.badge.warning{background:#fff0d9;color:#7a4305}.status{min-height:24px;color:var(--muted);font-weight:700}.status.error{color:var(--red)}.status.success{color:#17613f}.library-card{max-height:calc(100vh - 98px);overflow:auto}.case-tree{border:1px solid var(--line);border-radius:10px;background:var(--paper);overflow:hidden}.case-tree+ .case-tree{margin-top:10px}.case-tree>summary{list-style:none;cursor:pointer;padding:13px}.case-tree>summary::-webkit-details-marker{display:none}.case-tree>summary:before{content:'›';display:inline-block;margin-right:8px;color:var(--teal);font-weight:900;transition:transform .15s}.case-tree[open]>summary:before{transform:rotate(90deg)}.profile-name{font-weight:900;color:var(--teal2)}.case-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 12px;margin:8px 0 0 20px}.fact-label{color:var(--muted);font-size:11px;font-weight:800;text-transform:uppercase}.fact-value{font-size:13px}.variant-list{border-left:1px solid #a9c1ce;margin:0 14px 14px 22px;padding-left:12px;display:grid;gap:8px}.variant-item{border:1px solid var(--line);border-radius:8px;background:white;overflow:hidden}.variant-item.selected{border-color:#74aabc;box-shadow:0 0 0 1px #b9d7df}.variant-row{display:flex;align-items:stretch}.variant-toggle{min-width:0;flex:1;border:0;background:transparent;text-align:left;padding:10px}.variant-toggle:hover{background:#eef6f8}.variant-toggle:before{content:'›';display:inline-block;margin-right:7px;color:var(--teal);font-weight:900;transition:transform .15s}.variant-toggle[aria-expanded="true"]:before{transform:rotate(90deg)}.variant-name{font-weight:900;color:var(--teal2)}.variant-explanation,.variant-bundle{display:block;margin:4px 0 0 17px;color:var(--muted);font-size:12px;line-height:1.35}.variant-bundle{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}.variant-folder{align-self:center;margin-right:8px;border:1px solid #9dbbc9;border-radius:7px;background:#e5f0f3;color:var(--teal2);padding:6px 8px;font-size:11px;font-weight:850;white-space:nowrap}.variant-folder:hover{background:#d4e8ed}.variant-folder:disabled{cursor:wait;opacity:.6}.tree-files{border-top:1px solid var(--line);padding:7px 8px 9px 25px;display:grid;gap:3px;background:#f8fbfc}.tree-file{border:0;background:transparent;text-align:left;color:var(--ink);border-radius:7px;padding:7px 9px}.tree-file-title{display:block;font-weight:800}.tree-file-date{display:block;margin-top:2px;color:var(--muted);font-size:12px}.tree-file:hover,.tree-file.selected{background:#dfeef2;color:var(--teal2)}.viewer-card{position:sticky;top:80px}.document-heading{margin-bottom:4px!important}.document-format-control{display:grid;grid-template-columns:auto minmax(190px,1fr);gap:9px;align-items:center;margin:12px 0}.document-format-control label{color:var(--muted);font-size:12px;font-weight:850;text-transform:uppercase}.document-format-control select{border:1px solid #abc3d1;border-radius:8px;background:white;padding:8px 10px;color:var(--ink)}.variant-details{margin:13px 0;padding:13px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}.variant-details h3{margin:0 0 3px}.variant-details-copy{margin:0;color:var(--muted)}.issues-disclosure,.targeted-variant-authoring{margin-top:13px;border-top:1px solid var(--line);padding-top:10px}.issues-disclosure>summary,.targeted-variant-authoring>summary{cursor:pointer;color:var(--teal2);font-weight:900}.issue-list{display:grid;gap:7px;margin-top:9px}.issue{border-left:3px solid var(--amber);padding:7px 9px;background:white;border-radius:4px}.issue-head{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:3px}.issue-summary{font-size:13px}.no-issues{color:#17613f;font-size:13px;font-weight:750}.rule-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:9px 0}.rule-option{display:flex;align-items:flex-start;gap:7px;background:white;border:1px solid var(--line);border-radius:7px;padding:8px;font-size:12px}.rule-option input{margin-top:2px}.targeted-form{display:grid;gap:9px;margin-top:10px}.viewer{width:100%;height:calc(100vh - 410px);min-height:410px;border:1px solid var(--line);border-radius:9px;background:#e9eff3}.image-viewer{object-fit:contain}.monaco-viewer{overflow:hidden;background:white}.text-viewer{margin:0;overflow:auto;padding:14px;background:#f8fbfc;color:var(--ink);white-space:pre-wrap;word-break:break-word;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace}.empty{padding:28px;text-align:center;color:var(--muted);border:1px dashed #abc3d1;border-radius:9px}.history{max-width:1040px}.history-error{margin-top:7px;color:#8c4a17;font-size:13px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wide{grid-column:1/-1}.scenario-editor{height:62vh;min-height:520px;border:1px solid #abc3d1;border-radius:8px;overflow:hidden;background:white}.draft{border-left:4px solid var(--amber)}.draft h3{margin-bottom:4px}.draft-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.fineprint{font-size:12px;color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.hidden{display:none!important}@media(max-width:1050px){.topbar{flex-wrap:wrap;height:auto;padding-top:8px}.brand{height:40px}.tabs{order:3;flex-basis:100%;height:45px}.topbar-meta{margin-left:auto}.layout{grid-template-columns:1fr}.library-card{max-height:none}.viewer-card{position:static}.viewer{height:68vh}.scenario-editor{height:68vh}.safety-mark{display:none}}@media(max-width:650px){.shell{padding:0 10px 14px}.brand{display:none}.topbar{gap:6px}.tab{padding:0 8px;font-size:13px}.workspace-state{font-size:11px}.connection,.grid,.case-facts,.rule-options{grid-template-columns:1fr}.variant-row{display:block}.variant-folder{margin:0 10px 10px 27px}.document-format-control{grid-template-columns:1fr}.viewer{min-height:440px}}
    .field select[multiple]{min-height:210px;padding:5px}.field select[multiple] option{padding:7px 8px;border-radius:5px}.assistant-box,.explainer{border:1px solid #b8d1dc;border-radius:9px;background:#eef6f8;padding:12px}.assistant-box{display:grid;gap:9px;margin:12px 0}.assistant-box h3,.explainer h3{margin:0;color:var(--teal2);font-size:15px}.assistant-box p,.explainer p{margin:0}.advanced{border:1px solid var(--line);border-radius:9px;background:var(--paper);padding:10px 12px}.advanced>summary{cursor:pointer;color:var(--teal2);font-weight:900}.advanced>.grid{margin-top:12px}.selection-help{font-size:12px;color:var(--muted)}.editor-tabs{display:flex;gap:5px;margin-bottom:12px;border-bottom:1px solid var(--line)}.editor-tab{border:0;background:transparent;color:var(--muted);font-weight:850;padding:8px 12px;border-bottom:3px solid transparent}.editor-tab[aria-selected="true"]{color:var(--teal2);border-bottom-color:var(--teal)}.scenario-form{height:62vh;min-height:520px;overflow:auto;padding-right:5px}.schema-group{border:1px solid var(--line);border-radius:9px;padding:11px;margin:0 0 10px;background:var(--paper)}.schema-group>legend{font-weight:900;color:var(--teal2);padding:0 5px}.schema-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.schema-fields>.wide{grid-column:1/-1}.schema-array-item{border:1px solid #d6e2e8;border-radius:8px;padding:9px;margin:8px 0;background:white}.schema-array-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.schema-array-head h4{margin:0;color:var(--teal2)}.schema-remove{border:0;background:#f7e5e8;color:var(--red);border-radius:6px;padding:5px 8px;font-weight:800}.schema-add{border:1px solid #9dbbc9;background:#e5f0f3;color:var(--teal2);border-radius:7px;padding:6px 9px;font-weight:800}.schema-constant{padding:9px;border-radius:7px;background:#e9f0f3;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.schema-optional{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px dashed #abc3d1;border-radius:8px;padding:9px}.schema-help{font-size:11px;color:var(--muted)}
  </style>
  <script src="/assets/monaco/vs/loader.js"></script>
</head>
<body>
  <main class="shell">
    <header class="topbar">
      <div class="brand">Generation Studio</div>
      <nav class="tabs" aria-label="Generation Studio workflows">
        <button class="tab" aria-selected="true" data-panel="documents">Documents</button>
        <button class="tab" aria-selected="false" data-panel="runs">Generation runs</button>
        <button class="tab" aria-selected="false" data-panel="generate">New bundle</button>
        <button class="tab" aria-selected="false" data-panel="archetypes">Patient profiles</button>
      </nav>
      <div class="topbar-meta"><span class="safety-mark">SYNTHETIC - NOT FOR CLINICAL USE</span>${workspaceStatus}</div>
    </header>

    ${connection}

    <section class="panel active" id="panel-documents">
      <div class="layout">
        <div class="card library-card"><div class="toolbar"><div><h2>Document library</h2><div class="meta">Patient profile → scenario → variant → document</div></div><button class="button secondary" id="refresh-library">Refresh</button></div><div id="library-status" class="status"></div><div id="document-tree"><div class="empty">${initialInstruction} browsable documents.</div></div></div>
        <div class="card viewer-card"><h2 class="document-heading" id="document-title">Select a variant or document</h2><div id="document-meta" class="meta">Expand a variant to see its documents and expected QA outcomes.</div><div id="document-format-control" class="document-format-control hidden"><label for="document-format">Preview format</label><select id="document-format" aria-label="Document preview format"></select></div><section id="variant-details" class="variant-details hidden" aria-live="polite"><h3 id="variant-details-title"></h3><p id="variant-details-explanation" class="variant-details-copy"></p><div id="variant-details-meta" class="meta"></div><details id="variant-issues-disclosure" class="issues-disclosure"><summary id="variant-issues-title">Expected issues</summary><div id="variant-issues" class="issue-list"></div></details><details id="targeted-variant-authoring" class="targeted-variant-authoring hidden"><summary>Create a targeted failure variant</summary><form id="targeted-variant-form" class="targeted-form"><div class="assistant-box"><h3>Ask the assistant</h3><p class="meta">Describe the exact QA case you want. The assistant will suggest a name, explanation, and available failure rules; it will not create anything.</p><div class="field"><label for="targeted-variant-intent">What should this variant test?</label><textarea id="targeted-variant-intent" minlength="10" maxlength="2000" placeholder="For example: Make the medication profile omit one active medication so I can test reconciliation detection."></textarea></div><div><button class="button secondary" type="button" id="suggest-targeted-variant">Suggest variant</button></div><div id="targeted-assistant-status" class="status"></div></div><div class="field"><label for="targeted-variant-name">Variant name</label><input id="targeted-variant-name" required minlength="3" maxlength="80" placeholder="Medication reconciliation gap"></div><div class="field"><label for="targeted-variant-explanation">Why this variant exists</label><textarea id="targeted-variant-explanation" required minlength="10" maxlength="500" placeholder="Describe the precise QA behavior this immutable variant should exercise."></textarea></div><div><div class="fact-label">Targeted failures</div><div id="target-rule-options" class="rule-options"></div></div><button class="button" type="submit">Create immutable variant</button><div id="targeted-variant-status" class="status"></div></form></details></section><div id="document-viewer-empty" class="empty">Document formats are fetched through the authenticated API and verified against completed bundle manifests.</div><iframe id="document-viewer" class="viewer hidden" title="Synthetic document preview"></iframe><img id="document-image-viewer" class="viewer image-viewer hidden" alt="Synthetic document page preview"><div id="document-json-viewer" class="viewer monaco-viewer hidden" aria-label="Synthetic JSON document preview"></div><pre id="document-text-viewer" class="viewer text-viewer hidden" aria-label="Synthetic XML document preview"></pre></div>
      </div>
    </section>

    <section class="panel" id="panel-runs">
      <div class="card history"><div class="toolbar"><div><h2>Generation runs</h2><div class="meta">Operational history for the current workspace</div></div><button class="button secondary" id="refresh-runs">Refresh</button></div><div id="runs-status" class="status"></div><div id="run-list" class="stack"><div class="empty">${initialInstruction} generation runs.</div></div></div>
    </section>

    <section class="panel" id="panel-generate">
      <div class="layout">
        <div class="card"><h2>Create a scenario</h2><p class="meta">Choose the patient definition you want. A saved profile is used only when it has its own typed clinical implementation; the Studio never substitutes an unrelated patient.</p><div class="field"><label for="scenario-profile">Saved patient profile</label><select id="scenario-profile"><option value="">No saved profile — start from a maintained template</option></select></div><div id="scenario-profile-status" class="explainer" style="margin-top:10px">Select a saved profile to see whether its clinical implementation is available.</div><div class="field" id="template-field" style="margin-top:12px"><label for="template">Starting template</label><select id="template"><option value="">${templateInstruction}</option></select><div class="selection-help">This is only a starting point when you are not using a saved patient profile.</div></div><div class="field" style="margin-top:12px"><label for="vendor-profile">Document presentation profile</label><select id="vendor-profile"><option value="">Loading presentation profiles</option></select><div class="selection-help">Controls document layout and presentation only. It never changes the patient or clinical facts. Public-evidence candidates are available as clearly labeled synthetic previews.</div></div><div id="vendor-profile-status" class="selection-help"></div><details class="advanced" style="margin-top:10px"><summary>Where presentation profiles come from</summary><p class="fineprint">Creating and editing presentation profiles is repository-managed under <code>catalogs/vendor-profiles</code> with supporting evidence under <code>vendor-evidence/evidence-sets</code>. Generic and evidence-backed vendor-inspired profiles can be previewed here; vendor-compatible or pixel-accurate claims still require approval.</p></details><p id="scenario-identity" class="fineprint">Scenario ID and reproducibility seed are assigned automatically. Expert users can still change them in the editor.</p><div class="assistant-box"><h3>Describe scheduling or emphasis in plain language</h3><p class="meta">${assistantDescription} The assistant can adjust schema-valid timing and occurrences, but it cannot override typed clinical facts.</p><div class="field"><label for="scenario-intent">Anything else the assistant should emphasize? (optional with a saved profile)</label><textarea id="scenario-intent" maxlength="2000" placeholder="For example: Use a longer episode and emphasize medication reconciliation during recovery."></textarea></div><div><button class="button secondary" id="suggest-scenario">Draft with assistant</button></div><div id="scenario-assistant-status" class="status"></div></div><div class="draft-actions"><button class="button secondary" id="validate-scenario">Validate</button><button class="button" id="generate-scenario">Generate bundle</button></div><p class="fineprint">The assistant only edits the draft. The strict schema and controlled compiler must accept it, and no bundle is created until you click Generate.</p><div id="generate-status" class="status"></div></div>
        <div class="card"><h2>Scenario editor</h2><p class="meta">The form is generated from the same JSON Schema used by validation. JSON remains available for precise editing.</p><div class="editor-tabs" role="tablist" aria-label="Scenario editor mode"><button class="editor-tab" id="scenario-form-tab" aria-selected="true" type="button">Form</button><button class="editor-tab" id="scenario-json-tab" aria-selected="false" type="button">JSON</button></div><div id="scenario-form-editor" class="scenario-form" aria-label="Schema-driven scenario form"></div><div id="scenario-json-editor" class="scenario-editor hidden" aria-label="Scenario JSON editor"></div></div>
      </div>
    </section>

    <section class="panel" id="panel-archetypes">
      <div class="layout">
        <div class="card"><h2>Propose a reusable patient profile</h2><form id="draft-form" class="grid">
          <div class="explainer wide"><h3>What you are creating</h3><p>A patient profile is a reusable recipe for future synthetic scenarios: the kind of patient and care episode, the documents that should exist, and the clinical areas those documents should cover. It is not a patient record and does not generate documents. Saving creates an immutable proposal for later clinical and visual review.</p></div>
          <div class="field"><label for="draft-id">Profile ID</label><input id="draft-id" required placeholder="synthetic-cardiopulmonary-recovery"></div>
          <div class="field"><label for="draft-name">Name shown to authors</label><input id="draft-name" required placeholder="Synthetic cardiopulmonary recovery"></div>
          <div class="field wide"><label for="draft-summary">Who is this patient and why are they receiving care?</label><textarea id="draft-summary" required placeholder="For example: An older synthetic home-health patient recovering after a heart-failure hospitalization who needs medication reconciliation, cardiopulmonary monitoring, and functional support."></textarea></div>
          <div class="field"><label for="draft-program">Program</label><select id="draft-program"><option value="home-health">Home health</option><option value="hospice">Hospice</option></select></div>
          <div class="field"><label for="draft-complexity">Complexity</label><select id="draft-complexity"><option value="high">High</option><option value="moderate">Moderate</option></select></div>
          <div class="field"><label for="draft-age-min">Minimum age</label><input id="draft-age-min" type="number" min="0" max="120" value="65"></div>
          <div class="field"><label for="draft-age-max">Maximum age</label><input id="draft-age-max" type="number" min="0" max="120" value="90"></div>
          <div class="field wide"><label for="draft-documents">Documents this profile should support</label><select id="draft-documents" multiple required aria-describedby="draft-documents-help"><option>${templateInstruction}</option></select><div class="selection-help" id="draft-documents-help">Choose at least four. Use Ctrl or Command to select more than one.</div></div>
          <div class="field wide"><label for="draft-domains">Clinical areas the documents should cover</label><select id="draft-domains" multiple required aria-describedby="draft-domains-help"><option value="cardiopulmonary" selected>Cardiopulmonary</option><option value="functional" selected>Functional status</option><option value="medication-management" selected>Medication management</option><option value="caregiver-support">Caregiver support</option><option value="goals-of-care">Goals of care</option><option value="integumentary">Integumentary and wounds</option><option value="neurocognitive">Neurocognitive</option><option value="nutrition-hydration">Nutrition and hydration</option><option value="pain">Pain</option><option value="psychosocial">Psychosocial</option><option value="respiratory">Respiratory</option><option value="safety">Safety and fall risk</option></select><div class="selection-help" id="draft-domains-help">Choose at least three areas that should be represented in the synthetic record.</div></div>
          <details class="advanced wide"><summary>Advanced minimum content targets</summary><div class="grid">
            <div class="field"><label for="draft-findings">Assessment findings</label><input id="draft-findings" type="number" min="3" max="100" value="24"></div>
            <div class="field"><label for="draft-medications">Medications</label><input id="draft-medications" type="number" min="0" max="30" value="4"></div>
            <div class="field"><label for="draft-orders">Orders</label><input id="draft-orders" type="number" min="0" max="30" value="4"></div>
            <div class="field"><label for="draft-care-plan">Care-plan problems</label><input id="draft-care-plan" type="number" min="1" max="30" value="3"></div>
            <div class="field"><label for="draft-density">Narrative detail</label><select id="draft-density"><option value="dense">Dense</option><option value="standard">Standard</option></select></div>
            <div class="field"><label for="draft-source">Synthetic source location</label><input id="draft-source" value="synthetic://generation-studio-authoring-input"></div>
          </div></details>
          <div class="field"><label for="draft-author">Authored by</label><input id="draft-author" value="syn-user-generation-studio"></div>
          <div class="wide"><button class="button" type="submit">Save immutable profile proposal</button></div>
        </form><div id="draft-status" class="status"></div></div>
        <div class="card"><div class="toolbar"><div><h2>Profile proposals</h2><div class="meta">Reviewable recipes, not generation-ready scenarios</div></div><button class="button secondary" id="refresh-drafts">Refresh</button></div><div id="draft-list" class="stack"><div class="empty">${initialInstruction} profile proposals.</div></div></div>
      </div>
    </section>
  </main>
  <script>
    const q=(selector)=>document.querySelector(selector);
    const legacyVariantOrder=['positive','matched-negative','repaired','incomplete-packet','historical-distractor','source-authority'];
    const variantDefinitions={
      positive:'Contains controlled documentation defects that the expected QA ledger identifies as findings.',
      'matched-negative':'Clean comparison packet derived from the same case and seed, with the controlled defects absent.',
      repaired:'The controlled defects are corrected through explicit correction or addendum events.',
      'incomplete-packet':'Authoritative comparison documents are intentionally unavailable, so QA should report insufficient evidence.',
      'historical-distractor':'Similar historical facts remain in the chart as distractors without creating a current actionable defect.',
      'source-authority':'Authoritative sources intentionally conflict, so QA should identify the ambiguity for review.'
    };
    const ruleDefinitions={'ALL-001':'Allergy status omitted from the comparison profile.','DIS-001':'An unresolved goal is omitted from the discharge summary.','IDT-001':'A discipline concern is omitted from the IDT plan.','MED-001':'An active medication is omitted from the medication profile.','ORD-001':'A documented treatment lacks an active order.','POC-001':'A new symptom is omitted from the plan of care.','SIG-001':'Visit authentication is omitted.','TMP-001':'Required recertification is not timely.'};
    const ruleTargetDocuments={'ALL-001':['allergy-profile'],'DIS-001':['discharge-summary'],'IDT-001':['idt-care-plan'],'MED-001':['medication-profile'],'ORD-001':['active-orders'],'POC-001':['plan-of-care'],'SIG-001':['visit-signature-log'],'TMP-001':['recertification']};
    const formatLabels={'pdf':'Rendered PDF','document-ast':'Canonical document JSON','vendor-document-presentation':'Presentation model JSON','fhir-r4-document-bundle':'FHIR R4 document JSON','ccda-document-export':'C-CDA model JSON','ccda-xml':'C-CDA XML','image-only-pdf':'Image-only PDF','page-image-png':'Native page image','overlay-image-png':'Text-overlay page image','degraded-image-jpeg':'Scanner-degraded page image'};
    const state={templates:[],drafts:[],vendorProfiles:[],runs:[],campaigns:[],library:[],previewUrl:null,selectedCaseKey:null,selectedDocumentId:null,selectedVariant:null};
    let monacoLoadPromise=null;
    let scenarioSchemaPromise=null;
    let jsonPreviewEditor=null;
    let scenarioEditor=null;
    let scenarioFormValue={};
    let syncingScenarioEditor=false;
    let pendingScenarioJson='{}';
    ${credentialSetup}

    ${apiClient}
    function message(target,text,kind=''){target.textContent=text;target.className='status '+kind}
    function selectedValues(selector){return [...q(selector).selectedOptions].map(option=>option.value)}
    function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node}
    function label(value){return value.replace(/\.pdf$/,'').split('--').map(part=>{const words=part.replaceAll('-',' ').split(' ');return words.map((word,index)=>word.toLowerCase()==='rn'?'RN':index===0?word.charAt(0).toUpperCase()+word.slice(1):word).join(' ')}).join(' · ')}
    function orderedVariants(entry){return Object.keys(entry.variants).sort((left,right)=>left==='base'?-1:right==='base'?1:left.startsWith('targeted-')&&!right.startsWith('targeted-')?-1:right.startsWith('targeted-')&&!left.startsWith('targeted-')?1:legacyVariantOrder.indexOf(left)-legacyVariantOrder.indexOf(right)||left.localeCompare(right))}
    function variantName(bundle,variant){return variant==='base'?'Base documents':bundle.manifest.targetedVariantRequest?.name||label(variant)}
    function variantExplanation(bundle,variant){return variant==='base'?'Immutable valid documents. No targeted documentation failures are applied.':bundle.manifest.targetedVariantRequest?.explanation||variantDefinitions[variant]||'Immutable targeted variant derived from the valid base documents.'}
    function dateTime(value){if(!value)return 'Not completed';const parsed=new Date(value);return Number.isNaN(parsed.getTime())?value:parsed.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}
    function dateOnly(value){const parsed=new Date(value);return Number.isNaN(parsed.getTime())?value:parsed.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})}
    function orderedDocuments(bundle){return Object.values(bundle.documents).sort((left,right)=>Date.parse(left.canonicalOccurrenceAt)-Date.parse(right.canonicalOccurrenceAt)||(left.occurrenceSequence||0)-(right.occurrenceSequence||0)||left.title.localeCompare(right.title))}
    function formatLabel(format){return (formatLabels[format.artifactType]||label(format.artifactType))+(format.pageNumber?' · page '+format.pageNumber:'')}
    function loadMonaco(){
      if(monacoLoadPromise)return monacoLoadPromise;
      monacoLoadPromise=new Promise((resolve,reject)=>{
        if(typeof window.require!=='function'){
          reject(new Error('The local JSON editor failed to load.'));
          return;
        }
        window.require.config({paths:{vs:'/assets/monaco/vs'}});
        window.require(['vs/editor/editor.main'],()=>resolve(window.monaco),error=>reject(error instanceof Error?error:new Error(String(error))));
      });
      return monacoLoadPromise;
    }
    function loadScenarioSchema(){if(!scenarioSchemaPromise)scenarioSchemaPromise=api('/v1/schemas/scenario');return scenarioSchemaPromise}
    function schemaLabel(value){return label(value).replace(/ Id$/,' ID').replace(/ Pdf$/,' PDF')}
    function resolveScenarioSchema(schema,root){if(schema&&schema.$ref&&schema.$ref.startsWith('#/'))return schema.$ref.slice(2).split('/').reduce((value,key)=>value&&value[key],root);return schema}
    function effectiveScenarioSchema(schema,value,root){const resolved=resolveScenarioSchema(schema,root)||{};if(!resolved.oneOf)return resolved;const matching=resolved.oneOf.find(option=>{const item=resolveScenarioSchema(option,root)||{};if(item.const!==undefined)return value===item.const;if(item.type==='array'&&item.items?.const!==undefined)return Array.isArray(value)&&value.every(entry=>entry===item.items.const);return item.type===typeof value||(item.type==='array'&&Array.isArray(value))||(item.type==='object'&&value&&typeof value==='object'&&!Array.isArray(value))});return resolveScenarioSchema(matching||resolved.oneOf[0],root)||resolved}
    function schemaDefault(schema,root){const node=effectiveScenarioSchema(schema,undefined,root);if(node.default!==undefined)return JSON.parse(JSON.stringify(node.default));if(node.const!==undefined)return node.const;if(node.enum)return node.enum[0];if(node.type==='object'){const value={};for(const key of node.required||[]){if(node.properties?.[key]!==undefined)value[key]=schemaDefault(node.properties[key],root)}return value}if(node.type==='array')return [];if(node.type==='integer'||node.type==='number')return node.minimum||0;if(node.type==='boolean')return false;return ''}
    function setScenarioFormPath(path,value,remove=false){const copy=JSON.parse(JSON.stringify(scenarioFormValue));let target=copy;for(let index=0;index<path.length-1;index+=1)target=target[path[index]];const key=path[path.length-1];if(remove){if(Array.isArray(target))target.splice(Number(key),1);else delete target[key]}else target[key]=value;scenarioFormValue=copy;setScenarioJson(copy,false);void renderScenarioForm(copy)}
    function scenarioFormField(schema,value,path,key,root,required=true){const node=effectiveScenarioSchema(schema,value,root);const wrap=element('div','field'+((node.type==='object'||node.type==='array')?' wide':''));if(!required&&value===undefined){const optional=element('div','schema-optional');optional.append(element('span','',schemaLabel(key)+' is optional.'));const add=element('button','schema-add','Add');add.type='button';add.addEventListener('click',()=>setScenarioFormPath(path,schemaDefault(node,root)));optional.append(add);wrap.append(optional);return wrap}if(node.type==='object'){const fieldset=element('fieldset','schema-group');const legend=element('legend','',schemaLabel(key));fieldset.append(legend);const fields=element('div','schema-fields');for(const [childKey,childSchema] of Object.entries(node.properties||{})){fields.append(scenarioFormField(childSchema,value?.[childKey],[...path,childKey],childKey,root,(node.required||[]).includes(childKey)))}fieldset.append(fields);wrap.append(fieldset);return wrap}if(node.type==='array'){const title=element('label','',schemaLabel(key));wrap.append(title);const itemSchema=effectiveScenarioSchema(node.items||{},undefined,root);if(itemSchema.enum){const select=element('select','');select.multiple=true;select.size=Math.min(12,Math.max(4,itemSchema.enum.length));for(const choice of itemSchema.enum){const option=element('option','',schemaLabel(String(choice)));option.value=String(choice);option.selected=Array.isArray(value)&&value.includes(choice);select.append(option)}select.addEventListener('change',()=>setScenarioFormPath(path,[...select.selectedOptions].map(option=>option.value)));wrap.append(select);return wrap}const list=element('div','');for(const [index,itemValue] of (Array.isArray(value)?value:[]).entries()){const item=element('div','schema-array-item');const head=element('div','schema-array-head');head.append(element('h4','',schemaLabel(key)+' '+(index+1)));const remove=element('button','schema-remove','Remove');remove.type='button';remove.addEventListener('click',()=>setScenarioFormPath([...path,index],undefined,true));head.append(remove);item.append(head,scenarioFormField(itemSchema,itemValue,[...path,index],'Value',root,true));list.append(item)}const add=element('button','schema-add','Add '+schemaLabel(key).replace(/s$/,''));add.type='button';add.addEventListener('click',()=>{const next=Array.isArray(value)?[...value]:[];next.push(schemaDefault(itemSchema,root));setScenarioFormPath(path,next)});wrap.append(list,add);return wrap}const caption=element('label','',schemaLabel(key)+(required?'':' (optional)'));wrap.append(caption);if(node.description)wrap.append(element('div','schema-help',node.description));if(node.const!==undefined){wrap.append(element('div','schema-constant',String(node.const)));return wrap}if(node.enum){const select=element('select','');for(const choice of node.enum){const option=element('option','',schemaLabel(String(choice)));option.value=String(choice);option.selected=choice===value;select.append(option)}select.addEventListener('change',()=>setScenarioFormPath(path,select.value));wrap.append(select);return wrap}if(node.type==='boolean'){const input=document.createElement('input');input.type='checkbox';input.checked=Boolean(value);input.addEventListener('change',()=>setScenarioFormPath(path,input.checked));wrap.append(input);return wrap}const useTextarea=node.type==='string'&&(node.maxLength||0)>300;const input=document.createElement(useTextarea?'textarea':'input');if(!useTextarea)input.type=node.type==='integer'||node.type==='number'?'number':node.format==='date'?'date':'text';if(node.minimum!==undefined)input.min=String(node.minimum);if(node.maximum!==undefined)input.max=String(node.maximum);input.value=value??'';input.addEventListener('change',()=>setScenarioFormPath(path,node.type==='integer'?Number.parseInt(input.value,10):node.type==='number'?Number(input.value):input.value));wrap.append(input);return wrap}
    async function renderScenarioForm(value){const root=await loadScenarioSchema();scenarioFormValue=JSON.parse(JSON.stringify(value||{}));const target=q('#scenario-form-editor');target.replaceChildren();target.append(scenarioFormField(root,scenarioFormValue,[],'Scenario',root,true))}
    function selectScenarioEditorMode(mode){const formMode=mode==='form';q('#scenario-form-tab').setAttribute('aria-selected',String(formMode));q('#scenario-json-tab').setAttribute('aria-selected',String(!formMode));q('#scenario-form-editor').classList.toggle('hidden',!formMode);q('#scenario-json-editor').classList.toggle('hidden',formMode);if(!formMode)void ensureScenarioEditor().then(editor=>editor.layout()).catch(error=>message(q('#generate-status'),error.message,'error'))}
    q('#scenario-form-tab').addEventListener('click',()=>selectScenarioEditorMode('form'));
    q('#scenario-json-tab').addEventListener('click',()=>selectScenarioEditorMode('json'));
    async function showJsonPreview(value){
      const monaco=await loadMonaco();
      const viewer=q('#document-json-viewer');
      if(!jsonPreviewEditor){
        jsonPreviewEditor=monaco.editor.create(viewer,{value:'',language:'json',readOnly:true,automaticLayout:true,minimap:{enabled:true},scrollBeyondLastLine:false,wordWrap:'on',folding:true,renderValidationDecorations:'off',ariaLabel:'Synthetic JSON document preview'});
      }
      jsonPreviewEditor.setValue(JSON.stringify(value,null,2));
      viewer.classList.remove('hidden');
      jsonPreviewEditor.layout();
    }
    function updateScenarioActions(value){const draft=selectedScenarioProfile();const ready=!draft||value?.sourceProfile?.draftId===draft.draftId;q('#validate-scenario').disabled=!ready;q('#generate-scenario').disabled=!ready}
    async function ensureScenarioEditor(){
      if(scenarioEditor)return scenarioEditor;
      const [monaco,schema]=await Promise.all([loadMonaco(),loadScenarioSchema()]);
      const modelUri=monaco.Uri.parse('inmemory://synthetic-emr/scenario.json');
      monaco.languages.json.jsonDefaults.setDiagnosticsOptions({validate:true,allowComments:false,schemas:[{uri:schema.$id,fileMatch:[modelUri.toString()],schema}]});
      const model=monaco.editor.createModel(pendingScenarioJson,'json',modelUri);
      scenarioEditor=monaco.editor.create(q('#scenario-json-editor'),{model,automaticLayout:true,minimap:{enabled:true},scrollBeyondLastLine:false,wordWrap:'on',folding:true,formatOnPaste:true,formatOnType:true,renderValidationDecorations:'on',ariaLabel:'Scenario JSON editor'});
      scenarioEditor.onDidChangeModelContent(()=>{if(syncingScenarioEditor)return;try{const value=JSON.parse(scenarioEditor.getValue());updateScenarioActions(value);void renderScenarioForm(value)}catch{updateScenarioActions(null)}});
      return scenarioEditor;
    }
    function setScenarioJson(value,refreshForm=true){pendingScenarioJson=JSON.stringify(value,null,2);if(scenarioEditor){syncingScenarioEditor=true;scenarioEditor.setValue(pendingScenarioJson);syncingScenarioEditor=false}if(refreshForm)void renderScenarioForm(value);updateScenarioIdentity(value);updateScenarioActions(value)}
    async function scenarioValue(){const editor=await ensureScenarioEditor();return JSON.parse(editor.getValue())}
    function updateScenarioIdentity(value){q('#scenario-identity').textContent=value?.scenarioId?'Scenario ID and reproducibility seed were assigned automatically: '+value.scenarioId+' · seed '+value.seed+'. Expert users can still change them in the JSON.':'Scenario ID and reproducibility seed are assigned automatically. Expert users can still change them in the JSON.'}
    function activate(name){document.querySelectorAll('.tab').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.panel===name)));document.querySelectorAll('.panel').forEach(panel=>panel.classList.toggle('active',panel.id==='panel-'+name));if(name==='generate'&&q('#scenario-json-tab').getAttribute('aria-selected')==='true')void ensureScenarioEditor().then(editor=>editor.layout()).catch(error=>message(q('#generate-status'),error.message,'error'))}
    document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>activate(tab.dataset.panel)));

    ${connect}

    function scenarioFor(run){const campaign=state.campaigns.find(item=>item.campaignId===run.campaignId);return campaign&&campaign.scenarios.find(item=>item.scenarioId===run.scenarioId)?.scenario}
    function friendlyRunError(error){if(!error)return '';if(error.message==='A different bundle is already published for this scoped run identifier.')return 'An older pipeline build produced different bytes for an immutable bundle identity. The published documents were preserved; current generations use a new pipeline identity.';return error.message}
    function renderRunHistory(){const target=q('#run-list');target.replaceChildren();if(!state.runs.length)target.append(element('div','empty','No generation runs in this workspace.'));for(const run of state.runs){const scenario=scenarioFor(run);const card=element('article','run');const head=element('div','run-head');head.append(element('strong','',run.scenarioId),element('span','badge '+run.status,run.status));card.append(head,element('div','meta',(scenario?label(scenario.patient.archetype)+' · ':'')+dateTime(run.completedAt||run.requestedAt)),element('div','meta',run.generationRunRecordId+' · '+run.publishedBundles.length+' published variant'+(run.publishedBundles.length===1?'':'s')));if(run.lastError)card.append(element('div','history-error',friendlyRunError(run.lastError)));target.append(card)}message(q('#runs-status'),state.runs.length+' run'+(state.runs.length===1?'':'s')+' loaded.','success')}

    async function loadWorkspace(){message(q('#library-status'),'Loading document library…');message(q('#runs-status'),'Loading…');const [runs,campaigns]=await Promise.all([api('/v1/generation-runs'),api('/v1/campaigns')]);state.runs=runs;state.campaigns=campaigns;renderRunHistory();await loadDocumentLibrary()}
    q('#refresh-library').addEventListener('click',()=>loadWorkspace().catch(error=>message(q('#library-status'),error.message,'error')));
    q('#refresh-runs').addEventListener('click',()=>loadWorkspace().catch(error=>message(q('#runs-status'),error.message,'error')));

    async function loadDocumentLibrary(){
      const completed=[...state.runs].filter(run=>run.status==='completed'&&run.publishedBundles.length).sort((left,right)=>String(right.completedAt||right.requestedAt).localeCompare(String(left.completedAt||left.requestedAt)));
      const seenBundleRunIds=new Set();
      const loaded=[];
      for(const run of completed){
        const scenario=scenarioFor(run);
        const bundles=await Promise.all(run.publishedBundles.filter(locator=>!seenBundleRunIds.has(locator.runId)).map(async locator=>{
          seenBundleRunIds.add(locator.runId);
           const base='/v1/generation-runs/'+encodeURIComponent(run.generationRunRecordId)+'/bundles/'+encodeURIComponent(locator.runId);
           const envelope=await api(base+'/manifest');
           const expectedQaArtifact=envelope.data.artifacts.find(item=>item.artifactType==='expected-qa-ledger');
           const [expectedQaEnvelope,documentIndex]=await Promise.all([expectedQaArtifact?api(base+'/artifacts/'+encodeURIComponent(expectedQaArtifact.artifactId)):null,api(base+'/documents')]);
           return {base,generationRunRecordId:run.generationRunRecordId,manifest:envelope.data,producerVersion:envelope.producerVersion,configurationHash:envelope.configurationHash,expectedQa:expectedQaEnvelope&&expectedQaEnvelope.data,documentIndex};
        }));
        for(const bundle of bundles)loaded.push({run,scenario,bundle});
      }
      const defaultGroupKey=record=>record.run.scenarioContentHash+'|'+record.bundle.producerVersion+'|'+record.bundle.configurationHash;
      const baseGroups=new Map(loaded.filter(record=>record.bundle.manifest.variant==='base').map(record=>[record.bundle.manifest.runId,defaultGroupKey(record)]));
      const grouped=new Map();
      for(const record of loaded.sort((left,right)=>left.bundle.manifest.variant==='base'?-1:right.bundle.manifest.variant==='base'?1:0)){
          const {run,scenario,bundle}=record;
          const groupKey=bundle.manifest.targetedVariantRequest ? baseGroups.get(bundle.manifest.targetedVariantRequest.baseRunId)||defaultGroupKey(record) : defaultGroupKey(record);
          let entry=grouped.get(groupKey);
           if(!entry){entry={key:groupKey,run,profileName:scenario?label(scenario.patient.archetype):'Unknown patient profile',scenario,variants:{},documentTypes:new Set()};grouped.set(groupKey,entry)}
           const documents={};
           for(const document of bundle.documentIndex.documents){documents[document.documentId]=document;entry.documentTypes.add(document.documentType)}
           entry.variants[bundle.manifest.variant]={...bundle,documents};
       }
       state.library=[...grouped.values()].map(entry=>({...entry,documentTypes:[...entry.documentTypes].sort()}));
      await renderDocumentLibrary();
    }

    function expectedIssues(bundle){return (bundle.expectedQa?.findings||[]).filter(finding=>finding.disposition!=='no-finding')}

    async function renderDocumentLibrary(){
      const target=q('#document-tree');
      target.replaceChildren();
      if(!state.library.length){target.append(element('div','empty','No completed, published documents in this workspace.'));message(q('#library-status'),'No browsable documents loaded.');return}
      let documentTotal=0;
      let variantTotal=0;
      for(const entry of state.library){
        const details=element('details','case-tree');
        details.open=true;
        const summary=document.createElement('summary');
        summary.append(element('span','profile-name',entry.profileName));
        const facts=element('div','case-facts');
        const fact=(name,value)=>{const wrap=element('div','');wrap.append(element('div','fact-label',name),element('div','fact-value',value));return wrap};
        const producerVersions=[...new Set(Object.values(entry.variants).map(bundle=>bundle.producerVersion))].sort();
        facts.append(fact('Documents',entry.documentTypes.length+' document types'),fact('Created',dateTime(entry.run.completedAt||entry.run.requestedAt)),fact('Scenario',entry.run.scenarioId),fact('Pipeline',producerVersions.join(', ')),fact('Variants',Object.keys(entry.variants).length+' available'));
        summary.append(facts);
        details.append(summary);
        const variants=element('div','variant-list');
        for(const variant of orderedVariants(entry)){
          const bundle=entry.variants[variant];
          if(!bundle)continue;
          variantTotal+=1;
          const documents=orderedDocuments(bundle);
          documentTotal+=documents.length;
          const item=element('section','variant-item');
          item.dataset.caseKey=entry.key;
          item.dataset.variant=variant;
          const row=element('div','variant-row');
          const toggle=element('button','variant-toggle');
          toggle.type='button';
          toggle.dataset.testid='variant-list-item';
          toggle.dataset.caseKey=entry.key;
          toggle.dataset.variant=variant;
          toggle.setAttribute('aria-expanded','false');
          toggle.append(element('span','variant-name',variantName(bundle,variant)+' · '+documents.length+' document'+(documents.length===1?'':'s')),element('span','variant-explanation',variantExplanation(bundle,variant)),element('span','variant-bundle',bundle.manifest.runId));
          row.append(toggle);
          ${folderButtonScript}
          item.append(row);
          const files=element('div','tree-files hidden');
          files.dataset.caseKey=entry.key;
          files.dataset.variant=variant;
          for(const document of documents){
            const button=element('button','tree-file');
            button.type='button';
            button.dataset.testid='document-file';
            button.dataset.caseKey=entry.key;
            button.dataset.variant=variant;
            button.dataset.documentId=document.documentId;
            const occurrence=[dateOnly(document.canonicalOccurrenceAt),document.occurrenceId&&document.occurrenceId!=='default'?label(document.occurrenceId):'',document.eventType?label(document.eventType):''].filter(Boolean).join(' · ');
            button.append(element('span','tree-file-title',document.title),element('span','tree-file-date',occurrence));
            button.addEventListener('click',()=>selectDocument(entry,variant,document.documentId).catch(error=>message(q('#library-status'),error.message,'error')));
            files.append(button);
          }
          toggle.addEventListener('click',()=>toggleVariant(entry,variant,toggle,files));
          item.append(files);
          variants.append(item);
        }
        details.append(variants);
        target.append(details);
      }
      const profileCount=new Set(state.library.map(entry=>entry.profileName)).size;
      message(q('#library-status'),documentTotal+' document'+(documentTotal===1?'':'s')+' across '+variantTotal+' variant'+(variantTotal===1?'':'s')+' and '+profileCount+' patient profile'+(profileCount===1?'':'s')+'.','success');
      const first=state.library[0];
      const firstVariant=first&&orderedVariants(first)[0];
      if(first&&firstVariant){
        const toggle=target.querySelector('.variant-toggle[data-case-key="'+first.key+'"][data-variant="'+firstVariant+'"]');
        const files=target.querySelector('.tree-files[data-case-key="'+first.key+'"][data-variant="'+firstVariant+'"]');
        if(toggle&&files){toggle.setAttribute('aria-expanded','true');files.classList.remove('hidden')}
        await selectVariant(first,firstVariant);
        const firstDocument=orderedDocuments(first.variants[firstVariant])[0];
        if(firstDocument)await selectDocument(first,firstVariant,firstDocument.documentId);
      }
    }

    function toggleVariant(entry,variant,toggle,files){
      const expanded=toggle.getAttribute('aria-expanded')==='true';
      toggle.setAttribute('aria-expanded',String(!expanded));
      files.classList.toggle('hidden',expanded);
      if(!expanded)selectVariant(entry,variant);
    }

    function renderVariantDetails(entry,variant){
      const bundle=entry.variants[variant];
      const issues=expectedIssues(bundle);
      q('#variant-details-title').textContent=variantName(bundle,variant);
      q('#variant-details-explanation').textContent=variantExplanation(bundle,variant);
      q('#variant-details-meta').textContent=Object.keys(bundle.documents).length+' documents · '+entry.profileName+' · '+entry.run.scenarioId;
      q('#variant-issues-title').textContent='Expected issues ('+issues.length+')';
      q('#variant-issues-disclosure').open=false;
      const list=q('#variant-issues');
      list.replaceChildren();
      if(!issues.length){list.append(element('div','no-issues','No expected issues are active in this variant.'));}
      for(const finding of issues){
        const issue=element('article','issue');
        const head=element('div','issue-head');
        head.append(element('strong','',finding.ruleId),element('span','badge '+(finding.disposition==='finding'?'warning':''),label(finding.disposition)),element('span','meta',label(finding.severity)+' severity'));
        issue.append(head,element('div','issue-summary',finding.summary));
        list.append(issue);
      }
      const authoring=q('#targeted-variant-authoring');
      authoring.classList.toggle('hidden',variant!=='base');
      authoring.open=false;
      if(variant==='base'){
        const availableRules=[...new Set((entry.scenario?.mistakes||[]).map(mistake=>mistake.targetRule))].sort();
        const options=q('#target-rule-options');
        options.replaceChildren();
        for(const ruleId of availableRules){const option=element('label','rule-option');const input=document.createElement('input');input.type='checkbox';input.name='target-rule';input.value=ruleId;const copy=element('span','');copy.append(element('strong','',ruleId),document.createTextNode(' · '+(ruleDefinitions[ruleId]||'Controlled targeted documentation failure.')));option.append(input,copy);options.append(option)}
        message(q('#targeted-variant-status'),'Select one or more precise failures.');
      }
      q('#variant-details').classList.remove('hidden');
    }

    function selectVariant(entry,variant){
      const changed=state.selectedCaseKey!==entry.key||state.selectedVariant!==variant;
      state.selectedCaseKey=entry.key;
      state.selectedVariant=variant;
      document.querySelectorAll('.variant-item').forEach(item=>item.classList.toggle('selected',item.dataset.caseKey===entry.key&&item.dataset.variant===variant));
      renderVariantDetails(entry,variant);
      if(changed){
        state.selectedDocumentId=null;
        document.querySelectorAll('.tree-file').forEach(button=>button.classList.remove('selected'));
        q('#document-title').textContent=variantName(entry.variants[variant],variant);
        q('#document-meta').textContent='Patient profile: '+entry.profileName+' · Scenario: '+entry.run.scenarioId+' · Created: '+dateTime(entry.run.completedAt||entry.run.requestedAt);
        q('#document-format-control').classList.add('hidden');
        for(const viewer of document.querySelectorAll('.viewer'))viewer.classList.add('hidden');
        q('#document-viewer-empty').textContent='Choose a document in this variant to preview it.';
        q('#document-viewer-empty').classList.remove('hidden');
      }
    }

    async function selectDocument(entry,variant,documentId){
      selectVariant(entry,variant);
      state.selectedDocumentId=documentId;
      document.querySelectorAll('.tree-file').forEach(button=>button.classList.toggle('selected',button.dataset.caseKey===entry.key&&button.dataset.variant===variant&&button.dataset.documentId===documentId));
      const bundle=entry.variants[variant];
      const selected=bundle&&bundle.documents[documentId];
      if(!selected)throw new Error('That document is not available for the selected variant.');
      q('#document-title').textContent=selected.title;
      q('#document-meta').textContent=dateTime(selected.canonicalOccurrenceAt)+' · '+variantName(bundle,variant)+' · '+entry.profileName+' · '+entry.run.scenarioId;
      const select=q('#document-format');
      select.replaceChildren();
      for(const format of selected.formats){const option=element('option','',formatLabel(format));option.value=format.artifactId;select.append(option)}
      const preferred=selected.formats.find(format=>format.artifactType==='pdf')||selected.formats[0];
      if(!preferred)throw new Error('That document has no previewable formats.');
      select.value=preferred.artifactId;
      q('#document-format-control').classList.remove('hidden');
      await previewDocumentFormat(bundle,selected,preferred);
    }

    async function previewDocumentFormat(bundle,selected,format){
      const target=bundle.base+'/artifacts/'+encodeURIComponent(format.artifactId);
      if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);
      state.previewUrl=null;
      for(const viewer of document.querySelectorAll('.viewer'))viewer.classList.add('hidden');
      q('#document-viewer-empty').classList.add('hidden');
      if(format.contentType.startsWith('application/json')){
        const value=await api(target);
        await showJsonPreview(value);
      }else if(format.contentType.startsWith('application/xml')){
        const blob=await apiBlob(target);
        const viewer=q('#document-text-viewer');
        viewer.textContent=await blob.text();
        viewer.classList.remove('hidden');
      }else{
        const blob=await apiBlob(target);
        state.previewUrl=URL.createObjectURL(blob);
        if(format.contentType.startsWith('image/')){
          const viewer=q('#document-image-viewer');
          viewer.src=state.previewUrl;
          viewer.alt=selected.title+' — '+formatLabel(format);
          viewer.classList.remove('hidden');
        }else{
          const viewer=q('#document-viewer');
          viewer.src=state.previewUrl;
          viewer.title=selected.title+' — '+formatLabel(format);
          viewer.classList.remove('hidden');
        }
      }
    }

    q('#document-format').addEventListener('change',()=>{const entry=state.library.find(item=>item.key===state.selectedCaseKey);const bundle=entry&&entry.variants[state.selectedVariant];const selected=bundle&&bundle.documents[state.selectedDocumentId];const format=selected&&selected.formats.find(item=>item.artifactId===q('#document-format').value);if(bundle&&selected&&format)previewDocumentFormat(bundle,selected,format).catch(error=>message(q('#library-status'),error.message,'error'))});

    async function openVariantFolder(bundle,button){
      button.disabled=true;
      try{await api(bundle.base+'/reveal-documents',{method:'POST'});message(q('#library-status'),'Opened the variant document folder.','success')}
      finally{button.disabled=false}
    }

    q('#targeted-variant-form').addEventListener('submit',async event=>{event.preventDefault();const entry=state.library.find(item=>item.key===state.selectedCaseKey);const bundle=entry&&entry.variants[state.selectedVariant];if(!entry||!bundle||state.selectedVariant!=='base'){message(q('#targeted-variant-status'),'Select an immutable base bundle first.','error');return}const button=event.submitter||q('#targeted-variant-form button[type="submit"]');button.disabled=true;try{const targetRuleIds=[...document.querySelectorAll('input[name="target-rule"]:checked')].map(input=>input.value);if(!targetRuleIds.length)throw new Error('Select at least one targeted failure.');const key='targeted-'+bundle.manifest.runId+'-'+crypto.randomUUID();const result=await api('/v1/generation-runs/'+encodeURIComponent(bundle.generationRunRecordId)+'/targeted-variants',{method:'POST',headers:{'idempotency-key':key},body:JSON.stringify({name:q('#targeted-variant-name').value.trim(),explanation:q('#targeted-variant-explanation').value.trim(),targetRuleIds,requestedBy:'syn-user-generation-studio'})});message(q('#targeted-variant-status'),'Queued immutable variant '+result.targetedVariantRequest.variantId+'.','success');await loadWorkspace();activate('runs')}catch(error){message(q('#targeted-variant-status'),error.message,'error')}finally{button.disabled=false}});
    q('#suggest-targeted-variant').addEventListener('click',async()=>{const entry=state.library.find(item=>item.key===state.selectedCaseKey);const bundle=entry&&entry.variants[state.selectedVariant];const button=q('#suggest-targeted-variant');button.disabled=true;try{if(!entry||!bundle||state.selectedVariant!=='base')throw new Error('Select an immutable base bundle first.');const instruction=q('#targeted-variant-intent').value.trim();const suggestion=await api('/v1/generation-runs/'+encodeURIComponent(bundle.generationRunRecordId)+'/targeted-variant-suggestion',{method:'POST',body:JSON.stringify({schemaVersion:'1.0',instruction})});q('#targeted-variant-name').value=suggestion.name;q('#targeted-variant-explanation').value=suggestion.explanation;document.querySelectorAll('input[name="target-rule"]').forEach(input=>{input.checked=suggestion.targetRuleIds.includes(input.value)});message(q('#targeted-assistant-status'),'Suggestion ready. Review it, then explicitly create the immutable variant.','success')}catch(error){message(q('#targeted-assistant-status'),error.message,'error')}finally{button.disabled=false}});

    function vendorProfileAvailable(profile){return profile.publicationStatus==='published-generic'||profile.publicationStatus==='published'||(profile.fidelityLevel==='vendor-inspired'&&profile.publicationStatus==='candidate-public-evidence'&&profile.allowedUse==='synthetic-test-artifacts-only')}
    function updateVendorProfileStatus(){const profile=state.vendorProfiles.find(item=>item.id===q('#vendor-profile').value);const target=q('#vendor-profile-status');if(!profile){target.textContent='No presentation profile is available.';return}const preview=profile.publicationStatus==='candidate-public-evidence'?' Synthetic preview only; this is not a vendor-compatible claim.':'';target.textContent=profile.product+' · '+label(profile.fidelityLevel)+' · '+label(profile.publicationStatus)+'.'+preview+' '+profile.restrictions.join(' ')}
    async function applyVendorProfile(announce=true){updateVendorProfileStatus();const profileId=q('#vendor-profile').value;if(!profileId)return;try{const scenario=await scenarioValue();if(!scenario.documents)return;scenario.documents.vendorProfile=profileId;setScenarioJson(scenario);if(announce)message(q('#generate-status'),'Document presentation updated. Patient and clinical facts are unchanged.','success')}catch(error){if(pendingScenarioJson!=='{}')message(q('#generate-status'),error.message,'error')}}
    async function loadVendorProfiles(){state.vendorProfiles=await api('/v1/vendor-profiles');const select=q('#vendor-profile');const previous=select.value;select.replaceChildren();for(const profile of state.vendorProfiles){const available=vendorProfileAvailable(profile);const preview=profile.publicationStatus==='candidate-public-evidence'?' · synthetic preview':'';const option=element('option','',profile.product+' · '+label(profile.fidelityLevel)+preview+(available?'':' · unavailable'));option.value=profile.id;option.disabled=!available;select.append(option)}const available=state.vendorProfiles.filter(vendorProfileAvailable);const preferred=available.find(profile=>profile.id===previous)||available.find(profile=>profile.id==='generic-post-acute-v1')||available[0];if(preferred)select.value=preferred.id;else{const option=element('option','','No presentation profiles available');option.value='';select.append(option);select.value=''}await applyVendorProfile(false)}
    function automaticScenarioIdentity(template,draft){const prefix=template.episode.program==='hospice'?'HSP':'HH';const source=(draft?.candidate.archetypeId||template.scenarioId).toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'');const normalized=(source.startsWith(prefix+'-')?source.slice(prefix.length+1):source).slice(0,36)||'SCENARIO';const suffix=crypto.randomUUID().replaceAll('-','').slice(0,8).toUpperCase();const seed=crypto.getRandomValues(new Uint32Array(1))[0];return {scenarioId:prefix+'-'+normalized+'-'+suffix,seed}}
    async function loadTemplates(){state.templates=await api('/v1/scenario-templates');const select=q('#template');select.replaceChildren();for(const template of state.templates){const option=element('option','',template.scenarioId+' · '+label(template.patient.archetype));option.value=template.scenarioId;select.append(option)}if(state.templates.length){select.value=state.templates[0].scenarioId;selectTemplate()}else select.append(element('option','','No maintained templates available'));refreshScenarioProfiles()}
    function selectedScenarioProfile(){return state.drafts.find(item=>item.draftId===q('#scenario-profile').value)}
    function compatibleScenarioTemplates(draft){const overlap=template=>template.documents.include.filter(documentType=>draft.candidate.documentObligations.includes(documentType)).length;const extra=template=>template.documents.include.length-overlap(template);return state.templates.filter(template=>draft.candidate.programs.includes(template.episode.program)).sort((left,right)=>overlap(right)-overlap(left)||extra(left)-extra(right)||left.scenarioId.localeCompare(right.scenarioId))}
    function polytraumaProfile(draft){const text=(draft.candidate.archetypeId+' '+draft.candidate.displayName+' '+draft.candidate.summary).toLowerCase();return (text.includes('polytrauma')||text.includes('motor-vehicle')||text.includes('motor vehicle'))&&['emergency-department-note','operative-note','inpatient-admission-history-physical'].every(documentType=>draft.candidate.documentObligations.includes(documentType))}
    function updateScenarioProfileStatus(){const draft=selectedScenarioProfile();q('#template-field').classList.toggle('hidden',Boolean(draft));q('#template').disabled=Boolean(draft);const target=q('#scenario-profile-status');if(!draft){target.textContent='No patient profile is selected. Choose a maintained starting template below.';return}if(polytraumaProfile(draft)){target.textContent='A dedicated typed polytrauma implementation is available. All '+draft.candidate.documentObligations.length+' selected document types will be generated; no IDT care plan or unrelated heart-failure facts will be added.';return}target.textContent='This profile does not yet have a typed clinical implementation. The Studio will not substitute an unrelated patient. You can edit the profile, but generation remains unavailable until an implementation is added.'}
    function refreshScenarioProfiles(){const select=q('#scenario-profile');const previous=select.value;select.replaceChildren();const empty=element('option','','No saved profile — start from a maintained template');empty.value='';select.append(empty);for(const draft of state.drafts){const option=element('option','',draft.candidate.displayName+' · revision '+draft.revision);option.value=draft.draftId;select.append(option)}if(state.drafts.some(draft=>draft.draftId===previous))select.value=previous;updateScenarioProfileStatus()}
    function selectScenarioProfile(){const draft=selectedScenarioProfile();if(draft){const compatible=compatibleScenarioTemplates(draft);if(compatible.length){q('#template').value=compatible[0].scenarioId;selectTemplate()}else message(q('#scenario-assistant-status'),'The current generator has no maintained implementation for a program selected by this profile.','error')}else selectTemplate();updateScenarioProfileStatus()}
    function selectTemplate(){const template=state.templates.find(item=>item.scenarioId===q('#template').value);if(!template)return;const draft=selectedScenarioProfile();const identity=automaticScenarioIdentity(template,draft);const copy=JSON.parse(JSON.stringify(template));copy.scenarioId=identity.scenarioId;copy.seed=identity.seed;if(draft&&polytraumaProfile(draft)){copy.patient.archetype='working-age-mvc-polytrauma-recovery';copy.patient.ageRange=[...draft.candidate.ageRange];copy.patient.complexity=draft.candidate.complexity;copy.documents.include=[...draft.candidate.documentObligations];delete copy.documents.occurrences;copy.mistakes=copy.mistakes.filter(mistake=>(ruleTargetDocuments[mistake.targetRule]||[]).every(documentType=>copy.documents.include.includes(documentType)))}const selectedVendor=q('#vendor-profile').value;if(selectedVendor)copy.documents.vendorProfile=selectedVendor;setScenarioJson(copy);updateScenarioProfileStatus()}
    q('#scenario-profile').addEventListener('change',selectScenarioProfile);
    q('#template').addEventListener('change',selectTemplate);
    q('#vendor-profile').addEventListener('change',()=>{void applyVendorProfile()});
    q('#suggest-scenario').addEventListener('click',async()=>{const button=q('#suggest-scenario');button.disabled=true;try{const scenario=await scenarioValue();const instruction=q('#scenario-intent').value.trim();const draft=selectedScenarioProfile();if(!draft&&instruction.length<10)throw new Error('Describe the scenario change, or select a saved patient profile.');const endpoint=draft?'/v1/clinical-archetype-drafts/'+encodeURIComponent(draft.draftId)+'/scenario-suggestion':'/v1/authoring/scenario-suggestion';const suggestion=await api(endpoint,{method:'POST',body:JSON.stringify({schemaVersion:'1.0',instruction,scenario})});setScenarioJson(suggestion);const deferred=suggestion.sourceProfile?suggestion.sourceProfile.deferredDocumentObligations.length:0;message(q('#scenario-assistant-status'),'Compiler-valid draft ready. '+(deferred?deferred+' requested document type'+(deferred===1?' remains':'s remain')+' deferred. ':'')+'Review the JSON before generating.','success');updateScenarioProfileStatus()}catch(error){message(q('#scenario-assistant-status'),error.message,'error')}finally{button.disabled=false}});
    q('#validate-scenario').addEventListener('click',async()=>{try{const result=await api('/v1/scenarios/validate',{method:'POST',body:JSON.stringify(await scenarioValue())});message(q('#generate-status'),result.valid?'Schema and controlled compiler validation passed.':'Validation failed.','success')}catch(error){message(q('#generate-status'),error.message,'error')}});
    q('#generate-scenario').addEventListener('click',async()=>{const button=q('#generate-scenario');button.disabled=true;try{const scenario=await scenarioValue();const key='studio-'+scenario.scenarioId.toLowerCase()+'-'+scenario.seed+'-'+crypto.randomUUID();const result=await api('/v1/generation-runs',{method:'POST',headers:{'idempotency-key':key},body:JSON.stringify({scenario,createdBy:'syn-user-generation-studio'})});message(q('#generate-status'),'Queued '+result.generationRunRecordId+'.','success');await loadWorkspace();activate('runs')}catch(error){message(q('#generate-status'),error.message,'error')}finally{button.disabled=false}});

    async function loadAuthoringOptions(){const catalogs=await api('/v1/catalog/document-types');const definitions=catalogs.flatMap(item=>Array.isArray(item.definitions)?item.definitions:item.documentType?[item]:[]).filter(item=>typeof item.documentType==='string').sort((left,right)=>left.documentType.localeCompare(right.documentType));const unique=new Map(definitions.map(item=>[item.documentType,item]));const select=q('#draft-documents');select.replaceChildren();const defaults=new Set(['start-of-care-assessment','rn-visit-note','medication-profile','plan-of-care']);for(const definition of unique.values()){const option=element('option','',definition.title||label(definition.documentType));option.value=definition.documentType;option.selected=defaults.has(definition.documentType);select.append(option)}}
    function draftCandidate(){return {archetypeId:q('#draft-id').value.trim(),displayName:q('#draft-name').value.trim(),summary:q('#draft-summary').value.trim(),programs:[q('#draft-program').value],careSettings:['home'],ageRange:[Number(q('#draft-age-min').value),Number(q('#draft-age-max').value)],complexity:q('#draft-complexity').value,documentObligations:selectedValues('#draft-documents'),contentTargets:{assessmentDomains:selectedValues('#draft-domains'),minimumAssessmentFindings:Number(q('#draft-findings').value),minimumMedications:Number(q('#draft-medications').value),minimumOrders:Number(q('#draft-orders').value),minimumCarePlanProblems:Number(q('#draft-care-plan').value),narrativeDensity:q('#draft-density').value},sourceProvenance:[{sourceId:'generation-studio-authoring-input',sourceType:'synthetic-authoring-input',location:q('#draft-source').value.trim(),retrievedAt:new Date().toISOString().slice(0,10),licenseNote:'User-authored controlled synthetic specification.'}]}}
    q('#draft-form').addEventListener('submit',async event=>{event.preventDefault();try{const candidate=draftCandidate();if(candidate.documentObligations.length<4)throw new Error('Choose at least four document types.');if(candidate.contentTargets.assessmentDomains.length<3)throw new Error('Choose at least three clinical areas.');const record=await api('/v1/clinical-archetype-drafts',{method:'POST',body:JSON.stringify({candidate,authoredBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Saved profile proposal revision '+record.revision+' as '+record.draftId+'.','success');await loadDrafts()}catch(error){message(q('#draft-status'),error.message,'error')}});
    async function loadDrafts(){state.drafts=await api('/v1/clinical-archetype-drafts');refreshScenarioProfiles();const target=q('#draft-list');target.replaceChildren();if(!state.drafts.length)target.append(element('div','empty','No patient-profile proposals in this workspace.'));for(const draft of state.drafts){const card=element('article','run draft');card.append(element('h3','',draft.candidate.displayName),element('div','meta',draft.candidate.archetypeId+' · revision '+draft.revision));const eligibility=element('span','badge warning',draft.generationEligibility);eligibility.dataset.field='generationEligibility';card.append(eligibility,element('p','',draft.candidate.summary),element('div','meta',draft.candidate.contentTargets.minimumAssessmentFindings+' findings · '+draft.candidate.contentTargets.minimumMedications+' medications · '+draft.candidate.contentTargets.minimumOrders+' orders'));const actions=element('div','draft-actions');const useProfile=element('button','button secondary','Use to create scenario');useProfile.addEventListener('click',()=>{q('#scenario-profile').value=draft.draftId;selectScenarioProfile();activate('generate')});const review=element('button','button secondary','Submit for review');review.addEventListener('click',()=>submitDraftReview(draft).catch(error=>message(q('#draft-status'),error.message,'error')));actions.append(useProfile,review);card.append(actions);target.append(card)}message(q('#draft-status'),state.drafts.length+' profile proposal revision'+(state.drafts.length===1?'':'s')+' loaded.','success')}
    async function submitDraftReview(draft){const review=await api('/v1/reviews',{method:'POST',body:JSON.stringify({targetType:'clinical-archetype',targetId:draft.draftId,targetContentHash:draft.candidateContentHash,submittedBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Submitted '+review.reviewId+' for clinical and visual review.','success')}
    q('#refresh-drafts').addEventListener('click',()=>loadDrafts().catch(error=>message(q('#draft-status'),error.message,'error')));
    ${startup}
  </script>
</body>
</html>`;
}
