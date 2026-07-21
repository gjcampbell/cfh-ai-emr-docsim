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
    ? `function authHeaders(json=true){return {'x-synthetic-studio-request':'1',...(json?{'content-type':'application/json'}:{})}}
    async function api(path,options={}){const response=await fetch(path,{...options,credentials:'same-origin',headers:{...authHeaders(options.body!==undefined),...(options.headers||{})}});const type=response.headers.get('content-type')||'';const value=type.includes('json')?await response.json():await response.text();if(!response.ok)throw new Error(value&&value.error?value.error:typeof value==='string'?value:'Request failed with status '+response.status);return value}
    async function apiBlob(path){const response=await fetch(path,{credentials:'same-origin',headers:authHeaders(false)});if(!response.ok){let message='Request failed with status '+response.status;try{const value=await response.json();message=value.error||message}catch{}throw new Error(message)}return response.blob()}`
    : `function authHeaders(json=true){const token=q('#token').value.trim();return {'authorization':token.startsWith('Bearer ')?token:'Bearer '+token,'x-synthetic-tenant-id':q('#tenant').value.trim(),'x-synthetic-workspace-id':q('#workspace').value.trim(),...(json?{'content-type':'application/json'}:{})}}
    async function api(path,options={}){const response=await fetch(path,{...options,headers:{...authHeaders(options.body!==undefined),...(options.headers||{})}});const type=response.headers.get('content-type')||'';const value=type.includes('json')?await response.json():await response.text();if(!response.ok)throw new Error(value&&value.error?value.error:typeof value==='string'?value:'Request failed with status '+response.status);return value}
    async function apiBlob(path){const response=await fetch(path,{headers:authHeaders(false)});if(!response.ok){let message='Request failed with status '+response.status;try{const value=await response.json();message=value.error||message}catch{}throw new Error(message)}return response.blob()}`;
  const connect = automaticLocalSession
    ? `async function connect(){await Promise.all([loadWorkspace(),loadTemplates(),loadDrafts(),loadAuthoringOptions()])}`
    : `async function connect(){sessionStorage.setItem('syntheticBearer','Bearer '+q('#token').value.trim().replace(/^Bearer /,''));sessionStorage.setItem('syntheticTenant',q('#tenant').value.trim());sessionStorage.setItem('syntheticWorkspace',q('#workspace').value.trim());await Promise.all([loadWorkspace(),loadTemplates(),loadDrafts(),loadAuthoringOptions()])}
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
    *{box-sizing:border-box}body{margin:0;background:#f3f7f9;color:var(--ink);font:15px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;min-height:100vh}button,input,select,textarea{font:inherit}button{cursor:pointer}.shell{max-width:1560px;margin:auto;padding:0 20px 22px}.topbar{min-height:62px;display:flex;align-items:stretch;gap:22px;border-bottom:1px solid var(--line);background:rgba(243,247,249,.96);position:sticky;top:0;z-index:10}.brand{display:flex;align-items:center;color:var(--teal2);font-size:17px;font-weight:900;white-space:nowrap}.tabs{display:flex;gap:2px;align-items:stretch;flex:1}.tab{border:0;background:transparent;color:var(--muted);font-weight:800;padding:0 14px;border-bottom:3px solid transparent}.tab[aria-selected="true"]{color:var(--teal2);border-bottom-color:var(--teal)}.topbar-meta{display:flex;align-items:center;gap:8px}.safety-mark{color:#7a4305;background:#fff0d9;border-radius:999px;padding:5px 9px;font-size:10px;font-weight:900;letter-spacing:.04em}.workspace-state{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);background:white;border-radius:999px;padding:5px 10px;color:#17613f;font-size:12px;font-weight:800;white-space:nowrap}.workspace-state.disconnected{color:var(--muted)}.status-dot{width:7px;height:7px;border-radius:50%;background:#2a9d65}.connection{display:grid;grid-template-columns:minmax(220px,1.4fr) minmax(180px,1fr) minmax(190px,1fr) auto;gap:12px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px;margin:16px 0}.panel{display:none;padding-top:18px}.panel.active{display:block}.layout{display:grid;grid-template-columns:minmax(390px,.9fr) minmax(560px,1.5fr);gap:16px;align-items:start}.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;box-shadow:var(--shadow)}.card h2,.card h3{margin-top:0;color:var(--teal2)}.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}.toolbar h2{margin-bottom:2px}.field{display:grid;gap:6px}.field label{font-size:12px;font-weight:800;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}.field input,.field select,.field textarea{width:100%;border:1px solid #abc3d1;border-radius:8px;background:white;padding:10px 11px;color:var(--ink)}.field textarea{min-height:96px;resize:vertical}.button{border:0;border-radius:8px;padding:9px 14px;background:var(--teal);color:white;font-weight:800}.button:hover{background:var(--teal2)}.button:disabled{cursor:wait;opacity:.6}.button.secondary{background:#e5f0f3;color:var(--teal2)}.stack{display:grid;gap:10px}.run{border:1px solid var(--line);border-radius:9px;padding:12px;background:var(--paper)}.run-head{display:flex;justify-content:space-between;gap:10px}.run strong{word-break:break-word}.meta{color:var(--muted);font-size:13px}.badge{display:inline-flex;align-items:center;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;background:#e4eef2;color:var(--teal2)}.badge.completed{background:#daf3e8;color:#17613f}.badge.failed{background:#f9dfe2;color:#8c2230}.badge.warning{background:#fff0d9;color:#7a4305}.status{min-height:24px;color:var(--muted);font-weight:700}.status.error{color:var(--red)}.status.success{color:#17613f}.library-card{max-height:calc(100vh - 98px);overflow:auto}.case-tree{border:1px solid var(--line);border-radius:10px;background:var(--paper);overflow:hidden}.case-tree+ .case-tree{margin-top:10px}.case-tree>summary{list-style:none;cursor:pointer;padding:13px}.case-tree>summary::-webkit-details-marker{display:none}.case-tree>summary:before{content:'›';display:inline-block;margin-right:8px;color:var(--teal);font-weight:900;transition:transform .15s}.case-tree[open]>summary:before{transform:rotate(90deg)}.profile-name{font-weight:900;color:var(--teal2)}.case-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 12px;margin:8px 0 0 20px}.fact-label{color:var(--muted);font-size:11px;font-weight:800;text-transform:uppercase}.fact-value{font-size:13px}.variant-list{border-left:1px solid #a9c1ce;margin:0 14px 14px 22px;padding-left:12px;display:grid;gap:8px}.variant-item{border:1px solid var(--line);border-radius:8px;background:white;overflow:hidden}.variant-item.selected{border-color:#74aabc;box-shadow:0 0 0 1px #b9d7df}.variant-row{display:flex;align-items:stretch}.variant-toggle{min-width:0;flex:1;border:0;background:transparent;text-align:left;padding:10px}.variant-toggle:hover{background:#eef6f8}.variant-toggle:before{content:'›';display:inline-block;margin-right:7px;color:var(--teal);font-weight:900;transition:transform .15s}.variant-toggle[aria-expanded="true"]:before{transform:rotate(90deg)}.variant-name{font-weight:900;color:var(--teal2)}.variant-explanation,.variant-bundle{display:block;margin:4px 0 0 17px;color:var(--muted);font-size:12px;line-height:1.35}.variant-bundle{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}.variant-folder{align-self:center;margin-right:8px;border:1px solid #9dbbc9;border-radius:7px;background:#e5f0f3;color:var(--teal2);padding:6px 8px;font-size:11px;font-weight:850;white-space:nowrap}.variant-folder:hover{background:#d4e8ed}.variant-folder:disabled{cursor:wait;opacity:.6}.tree-files{border-top:1px solid var(--line);padding:7px 8px 9px 25px;display:grid;gap:3px;background:#f8fbfc}.tree-file{border:0;background:transparent;text-align:left;color:var(--ink);border-radius:7px;padding:7px 9px;font-weight:750}.tree-file:before{content:'PDF';display:inline-flex;margin-right:9px;background:#f7dfe2;color:#8c2230;border-radius:4px;padding:1px 4px;font-size:9px;font-weight:900;vertical-align:2px}.tree-file:hover,.tree-file.selected{background:#dfeef2;color:var(--teal2)}.viewer-card{position:sticky;top:80px}.document-heading{margin-bottom:4px!important}.variant-details{margin:13px 0;padding:13px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}.variant-details h3{margin:0 0 3px}.variant-details-copy{margin:0;color:var(--muted)}.issues-disclosure,.targeted-variant-authoring{margin-top:13px;border-top:1px solid var(--line);padding-top:10px}.issues-disclosure>summary,.targeted-variant-authoring>summary{cursor:pointer;color:var(--teal2);font-weight:900}.issue-list{display:grid;gap:7px;margin-top:9px}.issue{border-left:3px solid var(--amber);padding:7px 9px;background:white;border-radius:4px}.issue-head{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:3px}.issue-summary{font-size:13px}.no-issues{color:#17613f;font-size:13px;font-weight:750}.rule-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:9px 0}.rule-option{display:flex;align-items:flex-start;gap:7px;background:white;border:1px solid var(--line);border-radius:7px;padding:8px;font-size:12px}.rule-option input{margin-top:2px}.targeted-form{display:grid;gap:9px;margin-top:10px}.viewer{width:100%;height:calc(100vh - 360px);min-height:410px;border:1px solid var(--line);border-radius:9px;background:#e9eff3}.empty{padding:28px;text-align:center;color:var(--muted);border:1px dashed #abc3d1;border-radius:9px}.history{max-width:1040px}.history-error{margin-top:7px;color:#8c4a17;font-size:13px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wide{grid-column:1/-1}.json-editor{min-height:48vh!important;font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace!important}.draft{border-left:4px solid var(--amber)}.draft h3{margin-bottom:4px}.draft-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.fineprint{font-size:12px;color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.hidden{display:none!important}@media(max-width:1050px){.topbar{flex-wrap:wrap;height:auto;padding-top:8px}.brand{height:40px}.tabs{order:3;flex-basis:100%;height:45px}.topbar-meta{margin-left:auto}.layout{grid-template-columns:1fr}.library-card{max-height:none}.viewer-card{position:static}.viewer{height:68vh}.safety-mark{display:none}}@media(max-width:650px){.shell{padding:0 10px 14px}.brand{display:none}.topbar{gap:6px}.tab{padding:0 8px;font-size:13px}.workspace-state{font-size:11px}.connection,.grid,.case-facts,.rule-options{grid-template-columns:1fr}.variant-row{display:block}.variant-folder{margin:0 10px 10px 27px}.viewer{min-height:440px}}
    .field select[multiple]{min-height:210px;padding:5px}.field select[multiple] option{padding:7px 8px;border-radius:5px}.assistant-box,.explainer{border:1px solid #b8d1dc;border-radius:9px;background:#eef6f8;padding:12px}.assistant-box{display:grid;gap:9px;margin:12px 0}.assistant-box h3,.explainer h3{margin:0;color:var(--teal2);font-size:15px}.assistant-box p,.explainer p{margin:0}.advanced{border:1px solid var(--line);border-radius:9px;background:var(--paper);padding:10px 12px}.advanced>summary{cursor:pointer;color:var(--teal2);font-weight:900}.advanced>.grid{margin-top:12px}.selection-help{font-size:12px;color:var(--muted)}
  </style>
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
        <div class="card viewer-card"><h2 class="document-heading" id="document-title">Select a variant or document</h2><div id="document-meta" class="meta">Expand a variant to see its files and expected QA outcomes.</div><section id="variant-details" class="variant-details hidden" aria-live="polite"><h3 id="variant-details-title"></h3><p id="variant-details-explanation" class="variant-details-copy"></p><div id="variant-details-meta" class="meta"></div><details id="variant-issues-disclosure" class="issues-disclosure"><summary id="variant-issues-title">Expected issues</summary><div id="variant-issues" class="issue-list"></div></details><details id="targeted-variant-authoring" class="targeted-variant-authoring hidden"><summary>Create a targeted failure variant</summary><form id="targeted-variant-form" class="targeted-form"><div class="assistant-box"><h3>Ask the assistant</h3><p class="meta">Describe the exact QA case you want. The assistant will suggest a name, explanation, and available failure rules; it will not create anything.</p><div class="field"><label for="targeted-variant-intent">What should this variant test?</label><textarea id="targeted-variant-intent" minlength="10" maxlength="2000" placeholder="For example: Make the medication profile omit one active medication so I can test reconciliation detection."></textarea></div><div><button class="button secondary" type="button" id="suggest-targeted-variant">Suggest variant</button></div><div id="targeted-assistant-status" class="status"></div></div><div class="field"><label for="targeted-variant-name">Variant name</label><input id="targeted-variant-name" required minlength="3" maxlength="80" placeholder="Medication reconciliation gap"></div><div class="field"><label for="targeted-variant-explanation">Why this variant exists</label><textarea id="targeted-variant-explanation" required minlength="10" maxlength="500" placeholder="Describe the precise QA behavior this immutable variant should exercise."></textarea></div><div><div class="fact-label">Targeted failures</div><div id="target-rule-options" class="rule-options"></div></div><button class="button" type="submit">Create immutable variant</button><div id="targeted-variant-status" class="status"></div></form></details></section><div id="document-viewer-empty" class="empty">PDFs are fetched through the authenticated API and verified against completed bundle manifests.</div><iframe id="document-viewer" class="viewer hidden" title="Synthetic document preview"></iframe></div>
      </div>
    </section>

    <section class="panel" id="panel-runs">
      <div class="card history"><div class="toolbar"><div><h2>Generation runs</h2><div class="meta">Operational history for the current workspace</div></div><button class="button secondary" id="refresh-runs">Refresh</button></div><div id="runs-status" class="status"></div><div id="run-list" class="stack"><div class="empty">${initialInstruction} generation runs.</div></div></div>
    </section>

    <section class="panel" id="panel-generate">
      <div class="layout">
        <div class="card"><h2>Create a scenario</h2><p class="meta">Start with a maintained, compiler-valid scenario. Give the copy its own ID and seed, then describe what should change.</p><div class="field"><label for="template">Starting template</label><select id="template"><option value="">${templateInstruction}</option></select></div><div class="grid" style="margin-top:12px"><div class="field"><label for="scenario-id">New scenario ID</label><input id="scenario-id" placeholder="HH-CUSTOM-001"></div><div class="field"><label for="scenario-seed">Seed</label><input id="scenario-seed" type="number" min="0" step="1"></div></div><div class="assistant-box"><h3>Describe the scenario in plain language</h3><p class="meta">${assistantDescription}</p><div class="field"><label for="scenario-intent">What should be different from the starting template?</label><textarea id="scenario-intent" minlength="10" maxlength="2000" placeholder="For example: Make this a high-complexity home-health episode with a longer duration and emphasize medication reconciliation."></textarea></div><div><button class="button secondary" id="suggest-scenario">Draft with assistant</button></div><div id="scenario-assistant-status" class="status"></div></div><div class="draft-actions"><button class="button secondary" id="apply-identity">Apply ID and seed</button><button class="button secondary" id="validate-scenario">Validate</button><button class="button" id="generate-scenario">Generate bundle</button></div><p class="fineprint">The assistant only edits the draft. The strict schema and controlled compiler must accept it, and no bundle is created until you click Generate.</p><div id="generate-status" class="status"></div></div>
        <div class="card"><h2>Scenario JSON</h2><div class="field"><label for="scenario-json">Schema-backed expert editor</label><textarea id="scenario-json" class="json-editor" spellcheck="false">{}</textarea></div></div>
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
    const state={templates:[],runs:[],campaigns:[],library:[],previewUrl:null,selectedCaseKey:null,selectedDocumentPath:null,selectedVariant:null};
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
    function activate(name){document.querySelectorAll('.tab').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.panel===name)));document.querySelectorAll('.panel').forEach(panel=>panel.classList.toggle('active',panel.id==='panel-'+name))}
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
          const expectedQaEnvelope=expectedQaArtifact?await api(base+'/artifacts/'+encodeURIComponent(expectedQaArtifact.artifactId)):null;
          return {base,generationRunRecordId:run.generationRunRecordId,manifest:envelope.data,producerVersion:envelope.producerVersion,configurationHash:envelope.configurationHash,expectedQa:expectedQaEnvelope&&expectedQaEnvelope.data};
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
          if(!entry){entry={key:groupKey,run,profileName:scenario?label(scenario.patient.archetype):'Unknown patient profile',scenario,variants:{},documentPaths:new Set()};grouped.set(groupKey,entry)}
          const documents={};
          for(const artifact of bundle.manifest.artifacts.filter(item=>item.artifactType==='pdf')){documents[artifact.relativePath]=artifact;entry.documentPaths.add(artifact.relativePath)}
          entry.variants[bundle.manifest.variant]={...bundle,documents};
      }
      state.library=[...grouped.values()].map(entry=>({...entry,documentPaths:[...entry.documentPaths].sort()}));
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
        facts.append(fact('Documents',entry.documentPaths.length+' file types'),fact('Created',dateTime(entry.run.completedAt||entry.run.requestedAt)),fact('Scenario',entry.run.scenarioId),fact('Pipeline',producerVersions.join(', ')),fact('Variants',Object.keys(entry.variants).length+' available'));
        summary.append(facts);
        details.append(summary);
        const variants=element('div','variant-list');
        for(const variant of orderedVariants(entry)){
          const bundle=entry.variants[variant];
          if(!bundle)continue;
          variantTotal+=1;
          const paths=Object.keys(bundle.documents).sort();
          documentTotal+=paths.length;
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
          toggle.append(element('span','variant-name',variantName(bundle,variant)+' · '+paths.length+' file'+(paths.length===1?'':'s')),element('span','variant-explanation',variantExplanation(bundle,variant)),element('span','variant-bundle',bundle.manifest.runId));
          row.append(toggle);
          ${folderButtonScript}
          item.append(row);
          const files=element('div','tree-files hidden');
          files.dataset.caseKey=entry.key;
          files.dataset.variant=variant;
          for(const path of paths){
            const name=path.split('/').pop()||path;
            const button=element('button','tree-file',label(name));
            button.type='button';
            button.dataset.testid='document-file';
            button.dataset.caseKey=entry.key;
            button.dataset.variant=variant;
            button.dataset.documentPath=path;
            button.addEventListener('click',()=>selectDocument(entry,variant,path).catch(error=>message(q('#library-status'),error.message,'error')));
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
      message(q('#library-status'),documentTotal+' document file'+(documentTotal===1?'':'s')+' across '+variantTotal+' variant'+(variantTotal===1?'':'s')+' and '+profileCount+' patient profile'+(profileCount===1?'':'s')+'.','success');
      const first=state.library[0];
      const firstVariant=first&&orderedVariants(first)[0];
      if(first&&firstVariant){
        const toggle=target.querySelector('.variant-toggle[data-case-key="'+first.key+'"][data-variant="'+firstVariant+'"]');
        const files=target.querySelector('.tree-files[data-case-key="'+first.key+'"][data-variant="'+firstVariant+'"]');
        if(toggle&&files){toggle.setAttribute('aria-expanded','true');files.classList.remove('hidden')}
        await selectVariant(first,firstVariant);
        const firstPath=Object.keys(first.variants[firstVariant].documents).sort()[0];
        if(firstPath)await selectDocument(first,firstVariant,firstPath);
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
      q('#variant-details-meta').textContent=Object.keys(bundle.documents).length+' PDF files · '+entry.profileName+' · '+entry.run.scenarioId;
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
        state.selectedDocumentPath=null;
        document.querySelectorAll('.tree-file').forEach(button=>button.classList.remove('selected'));
        q('#document-title').textContent=variantName(entry.variants[variant],variant);
        q('#document-meta').textContent='Patient profile: '+entry.profileName+' · Scenario: '+entry.run.scenarioId+' · Created: '+dateTime(entry.run.completedAt||entry.run.requestedAt);
        q('#document-viewer').classList.add('hidden');
        q('#document-viewer-empty').textContent='Choose a document in this variant to preview it.';
        q('#document-viewer-empty').classList.remove('hidden');
      }
    }

    async function selectDocument(entry,variant,path){
      selectVariant(entry,variant);
      state.selectedDocumentPath=path;
      document.querySelectorAll('.tree-file').forEach(button=>button.classList.toggle('selected',button.dataset.caseKey===entry.key&&button.dataset.variant===variant&&button.dataset.documentPath===path));
      const bundle=entry.variants[variant];
      const artifact=bundle&&bundle.documents[path];
      if(!artifact)throw new Error('That document is not available for the selected variant.');
      const name=path.split('/').pop()||path;
      q('#document-title').textContent=label(name);
      q('#document-meta').textContent=variantName(bundle,variant)+' · '+entry.profileName+' · '+entry.run.scenarioId;
      const blob=await apiBlob(bundle.base+'/artifacts/'+encodeURIComponent(artifact.artifactId));
      if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);
      state.previewUrl=URL.createObjectURL(blob);
      const viewer=q('#document-viewer');
      viewer.src=state.previewUrl;
      viewer.title=label(name)+' — '+variantName(bundle,variant);
      viewer.classList.remove('hidden');
      q('#document-viewer-empty').classList.add('hidden');
    }

    async function openVariantFolder(bundle,button){
      button.disabled=true;
      try{await api(bundle.base+'/reveal-documents',{method:'POST'});message(q('#library-status'),'Opened the variant document folder.','success')}
      finally{button.disabled=false}
    }

    q('#targeted-variant-form').addEventListener('submit',async event=>{event.preventDefault();const entry=state.library.find(item=>item.key===state.selectedCaseKey);const bundle=entry&&entry.variants[state.selectedVariant];if(!entry||!bundle||state.selectedVariant!=='base'){message(q('#targeted-variant-status'),'Select an immutable base bundle first.','error');return}const button=event.submitter||q('#targeted-variant-form button[type="submit"]');button.disabled=true;try{const targetRuleIds=[...document.querySelectorAll('input[name="target-rule"]:checked')].map(input=>input.value);if(!targetRuleIds.length)throw new Error('Select at least one targeted failure.');const key='targeted-'+bundle.manifest.runId+'-'+crypto.randomUUID();const result=await api('/v1/generation-runs/'+encodeURIComponent(bundle.generationRunRecordId)+'/targeted-variants',{method:'POST',headers:{'idempotency-key':key},body:JSON.stringify({name:q('#targeted-variant-name').value.trim(),explanation:q('#targeted-variant-explanation').value.trim(),targetRuleIds,requestedBy:'syn-user-generation-studio'})});message(q('#targeted-variant-status'),'Queued immutable variant '+result.targetedVariantRequest.variantId+'.','success');await loadWorkspace();activate('runs')}catch(error){message(q('#targeted-variant-status'),error.message,'error')}finally{button.disabled=false}});
    q('#suggest-targeted-variant').addEventListener('click',async()=>{const entry=state.library.find(item=>item.key===state.selectedCaseKey);const bundle=entry&&entry.variants[state.selectedVariant];const button=q('#suggest-targeted-variant');button.disabled=true;try{if(!entry||!bundle||state.selectedVariant!=='base')throw new Error('Select an immutable base bundle first.');const instruction=q('#targeted-variant-intent').value.trim();const suggestion=await api('/v1/generation-runs/'+encodeURIComponent(bundle.generationRunRecordId)+'/targeted-variant-suggestion',{method:'POST',body:JSON.stringify({schemaVersion:'1.0',instruction})});q('#targeted-variant-name').value=suggestion.name;q('#targeted-variant-explanation').value=suggestion.explanation;document.querySelectorAll('input[name="target-rule"]').forEach(input=>{input.checked=suggestion.targetRuleIds.includes(input.value)});message(q('#targeted-assistant-status'),'Suggestion ready. Review it, then explicitly create the immutable variant.','success')}catch(error){message(q('#targeted-assistant-status'),error.message,'error')}finally{button.disabled=false}});

    async function loadTemplates(){state.templates=await api('/v1/scenario-templates');const select=q('#template');select.replaceChildren();for(const template of state.templates){const option=element('option','',template.scenarioId+' · '+label(template.patient.archetype));option.value=template.scenarioId;select.append(option)}if(state.templates.length){select.value=state.templates[0].scenarioId;selectTemplate()}else select.append(element('option','','No controlled templates available'))}
    function selectTemplate(){const template=state.templates.find(item=>item.scenarioId===q('#template').value);if(!template)return;q('#scenario-json').value=JSON.stringify(template,null,2);q('#scenario-id').value=template.scenarioId+'-COPY';q('#scenario-seed').value=String(template.seed+1)}
    q('#template').addEventListener('change',selectTemplate);
    q('#apply-identity').addEventListener('click',()=>{try{const value=JSON.parse(q('#scenario-json').value);value.scenarioId=q('#scenario-id').value.trim();value.seed=Number(q('#scenario-seed').value);q('#scenario-json').value=JSON.stringify(value,null,2);message(q('#generate-status'),'Scenario identity updated locally.','success')}catch(error){message(q('#generate-status'),String(error),'error')}});
    async function scenarioValue(){return JSON.parse(q('#scenario-json').value)}
    q('#suggest-scenario').addEventListener('click',async()=>{const button=q('#suggest-scenario');button.disabled=true;try{const scenario=await scenarioValue();scenario.scenarioId=q('#scenario-id').value.trim();scenario.seed=Number(q('#scenario-seed').value);const instruction=q('#scenario-intent').value.trim();const suggestion=await api('/v1/authoring/scenario-suggestion',{method:'POST',body:JSON.stringify({schemaVersion:'1.0',instruction,scenario})});q('#scenario-json').value=JSON.stringify(suggestion,null,2);message(q('#scenario-assistant-status'),'Compiler-valid draft ready. Review the JSON before generating.','success')}catch(error){message(q('#scenario-assistant-status'),error.message,'error')}finally{button.disabled=false}});
    q('#validate-scenario').addEventListener('click',async()=>{try{const result=await api('/v1/scenarios/validate',{method:'POST',body:JSON.stringify(await scenarioValue())});message(q('#generate-status'),result.valid?'Schema and controlled compiler validation passed.':'Validation failed.','success')}catch(error){message(q('#generate-status'),error.message,'error')}});
    q('#generate-scenario').addEventListener('click',async()=>{const button=q('#generate-scenario');button.disabled=true;try{const scenario=await scenarioValue();const key='studio-'+scenario.scenarioId.toLowerCase()+'-'+scenario.seed+'-'+crypto.randomUUID();const result=await api('/v1/generation-runs',{method:'POST',headers:{'idempotency-key':key},body:JSON.stringify({scenario,createdBy:'syn-user-generation-studio'})});message(q('#generate-status'),'Queued '+result.generationRunRecordId+'.','success');await loadWorkspace();activate('runs')}catch(error){message(q('#generate-status'),error.message,'error')}finally{button.disabled=false}});

    async function loadAuthoringOptions(){const catalogs=await api('/v1/catalog/document-types');const definitions=catalogs.flatMap(item=>Array.isArray(item.definitions)?item.definitions:item.documentType?[item]:[]).filter(item=>typeof item.documentType==='string').sort((left,right)=>left.documentType.localeCompare(right.documentType));const unique=new Map(definitions.map(item=>[item.documentType,item]));const select=q('#draft-documents');select.replaceChildren();const defaults=new Set(['start-of-care-assessment','rn-visit-note','medication-profile','plan-of-care']);for(const definition of unique.values()){const option=element('option','',definition.title||label(definition.documentType));option.value=definition.documentType;option.selected=defaults.has(definition.documentType);select.append(option)}}
    function draftCandidate(){return {archetypeId:q('#draft-id').value.trim(),displayName:q('#draft-name').value.trim(),summary:q('#draft-summary').value.trim(),programs:[q('#draft-program').value],careSettings:['home'],ageRange:[Number(q('#draft-age-min').value),Number(q('#draft-age-max').value)],complexity:q('#draft-complexity').value,documentObligations:selectedValues('#draft-documents'),contentTargets:{assessmentDomains:selectedValues('#draft-domains'),minimumAssessmentFindings:Number(q('#draft-findings').value),minimumMedications:Number(q('#draft-medications').value),minimumOrders:Number(q('#draft-orders').value),minimumCarePlanProblems:Number(q('#draft-care-plan').value),narrativeDensity:q('#draft-density').value},sourceProvenance:[{sourceId:'generation-studio-authoring-input',sourceType:'synthetic-authoring-input',location:q('#draft-source').value.trim(),retrievedAt:new Date().toISOString().slice(0,10),licenseNote:'User-authored controlled synthetic specification.'}]}}
    q('#draft-form').addEventListener('submit',async event=>{event.preventDefault();try{const candidate=draftCandidate();if(candidate.documentObligations.length<4)throw new Error('Choose at least four document types.');if(candidate.contentTargets.assessmentDomains.length<3)throw new Error('Choose at least three clinical areas.');const record=await api('/v1/clinical-archetype-drafts',{method:'POST',body:JSON.stringify({candidate,authoredBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Saved profile proposal revision '+record.revision+' as '+record.draftId+'.','success');await loadDrafts()}catch(error){message(q('#draft-status'),error.message,'error')}});
    async function loadDrafts(){const drafts=await api('/v1/clinical-archetype-drafts');const target=q('#draft-list');target.replaceChildren();if(!drafts.length)target.append(element('div','empty','No patient-profile proposals in this workspace.'));for(const draft of drafts){const card=element('article','run draft');card.append(element('h3','',draft.candidate.displayName),element('div','meta',draft.candidate.archetypeId+' · revision '+draft.revision));const eligibility=element('span','badge warning',draft.generationEligibility);eligibility.dataset.field='generationEligibility';card.append(eligibility,element('p','',draft.candidate.summary),element('div','meta',draft.candidate.contentTargets.minimumAssessmentFindings+' findings · '+draft.candidate.contentTargets.minimumMedications+' medications · '+draft.candidate.contentTargets.minimumOrders+' orders'));const actions=element('div','draft-actions');const review=element('button','button secondary','Submit for review');review.addEventListener('click',()=>submitDraftReview(draft).catch(error=>message(q('#draft-status'),error.message,'error')));actions.append(review);card.append(actions);target.append(card)}message(q('#draft-status'),drafts.length+' profile proposal revision'+(drafts.length===1?'':'s')+' loaded.','success')}
    async function submitDraftReview(draft){const review=await api('/v1/reviews',{method:'POST',body:JSON.stringify({targetType:'clinical-archetype',targetId:draft.draftId,targetContentHash:draft.candidateContentHash,submittedBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Submitted '+review.reviewId+' for clinical and visual review.','success')}
    q('#refresh-drafts').addEventListener('click',()=>loadDrafts().catch(error=>message(q('#draft-status'),error.message,'error')));
    ${startup}
  </script>
</body>
</html>`;
}
