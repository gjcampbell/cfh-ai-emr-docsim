export function generationStudioHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Generation Studio</title>
  <style>
    :root{color-scheme:light;--ink:#102a43;--muted:#587086;--line:#c8d8e2;--paper:#f6fafc;--panel:#fff;--teal:#0b6477;--teal2:#084c61;--red:#a22535;--amber:#a55d08;--shadow:0 18px 45px rgba(16,42,67,.10)}
    *{box-sizing:border-box}body{margin:0;background:linear-gradient(135deg,#eef6f7 0,#f8fbfc 48%,#edf3f7 100%);color:var(--ink);font:15px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;min-height:100vh}
    button,input,select,textarea{font:inherit}button{cursor:pointer}.shell{max-width:1480px;margin:auto;padding:24px}.masthead{display:flex;gap:24px;align-items:flex-end;justify-content:space-between;margin-bottom:18px}.eyebrow{color:var(--red);font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.masthead h1{font-size:clamp(30px,4vw,48px);line-height:1;margin:6px 0;color:var(--teal2)}.masthead p{margin:0;color:var(--muted);max-width:720px}.safety{background:#fff4e6;border-left:4px solid var(--amber);padding:11px 14px;font-weight:800;color:#7a4305;border-radius:4px;white-space:nowrap}.connection{display:grid;grid-template-columns:minmax(220px,1.4fr) minmax(180px,1fr) minmax(190px,1fr) auto;gap:12px;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px;box-shadow:var(--shadow);margin-bottom:16px}.field{display:grid;gap:6px}.field label{font-size:12px;font-weight:800;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}.field input,.field select,.field textarea{width:100%;border:1px solid #abc3d1;border-radius:8px;background:white;padding:10px 11px;color:var(--ink)}.field textarea{min-height:96px;resize:vertical}.button{border:0;border-radius:9px;padding:10px 15px;background:var(--teal);color:white;font-weight:800}.button:hover{background:var(--teal2)}.button.secondary{background:#e5f0f3;color:var(--teal2)}.button.danger{background:#f8e8ea;color:var(--red)}.tabs{display:flex;gap:6px;border-bottom:1px solid var(--line);margin:18px 0}.tab{border:0;background:transparent;color:var(--muted);font-weight:800;padding:12px 17px;border-bottom:3px solid transparent}.tab[aria-selected="true"]{color:var(--teal2);border-bottom-color:var(--teal)}.panel{display:none}.panel.active{display:block}.layout{display:grid;grid-template-columns:minmax(330px,.8fr) minmax(520px,1.5fr);gap:18px;align-items:start}.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px;box-shadow:var(--shadow)}.card h2,.card h3{margin-top:0;color:var(--teal2)}.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.stack{display:grid;gap:12px}.run{border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--paper)}.run-head{display:flex;justify-content:space-between;gap:10px}.run strong{word-break:break-word}.meta{color:var(--muted);font-size:13px}.badge{display:inline-flex;align-items:center;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;background:#e4eef2;color:var(--teal2)}.badge.completed{background:#daf3e8;color:#17613f}.badge.failed{background:#f9dfe2;color:#8c2230}.badge.warning{background:#fff0d9;color:#7a4305}.bundle-list,.artifact-list{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}.link-button{border:1px solid #9dbbc9;background:white;color:var(--teal2);border-radius:8px;padding:7px 10px;font-weight:750}.viewer{width:100%;height:72vh;border:1px solid var(--line);border-radius:10px;background:#e9eff3}.empty{padding:32px;text-align:center;color:var(--muted);border:1px dashed #abc3d1;border-radius:10px}.status{min-height:24px;color:var(--muted);font-weight:700}.status.error{color:var(--red)}.status.success{color:#17613f}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wide{grid-column:1/-1}.json-editor{min-height:48vh!important;font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace!important}.draft{border-left:4px solid var(--amber)}.draft h3{margin-bottom:4px}.draft-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.fineprint{font-size:12px;color:var(--muted)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.hidden{display:none!important}@media(min-width:901px){#panel-archetypes .layout>.card:last-child{position:sticky;top:16px;max-height:calc(100vh - 32px);overflow:auto}}@media(max-width:900px){.masthead{align-items:flex-start;flex-direction:column}.safety{white-space:normal}.connection,.layout,.grid{grid-template-columns:1fr}.shell{padding:14px}.viewer{height:62vh}}
  </style>
</head>
<body>
  <main class="shell">
    <header class="masthead">
      <div><div class="eyebrow">Controlled synthetic record factory</div><h1>Generation Studio</h1><p>Browse completed document bundles, submit catalog-locked scenarios, and author reviewable clinical archetype proposals without bypassing the case ledger.</p></div>
      <div class="safety">SYNTHETIC - NOT FOR CLINICAL USE</div>
    </header>

    <section class="connection" aria-label="Local service connection">
      <div class="field"><label for="token">Local bearer token</label><input id="token" type="password" autocomplete="off" placeholder="Bearer token from deployments/local/secrets"></div>
      <div class="field"><label for="tenant">Tenant</label><input id="tenant" value="syn-tenant-local"></div>
      <div class="field"><label for="workspace">Workspace</label><input id="workspace" value="syn-workspace-default"></div>
      <button class="button" id="connect">Connect</button>
    </section>

    <nav class="tabs" aria-label="Generation Studio workflows">
      <button class="tab" aria-selected="true" data-panel="runs">Run browser</button>
      <button class="tab" aria-selected="false" data-panel="generate">New bundle</button>
      <button class="tab" aria-selected="false" data-panel="archetypes">Archetype drafts</button>
    </nav>

    <section class="panel active" id="panel-runs">
      <div class="layout">
        <div class="card"><div class="toolbar"><div><h2>Generation runs</h2><div class="meta">Workspace-scoped service history</div></div><button class="button secondary" id="refresh-runs">Refresh</button></div><div id="runs-status" class="status"></div><div id="run-list" class="stack"><div class="empty">Connect to load generation runs.</div></div></div>
        <div class="card"><div class="toolbar"><div><h2>Verified bundle documents</h2><div id="bundle-meta" class="meta">Select a completed run bundle.</div></div></div><div id="artifact-list" class="artifact-list"></div><div id="viewer-empty" class="empty">Document PDFs are fetched through the authenticated API and checked against the completed bundle manifest.</div><iframe id="viewer" class="viewer hidden" title="Synthetic document preview"></iframe></div>
      </div>
    </section>

    <section class="panel" id="panel-generate">
      <div class="layout">
        <div class="card"><h2>Controlled starting point</h2><p class="meta">Choose a maintained scenario template. The API performs both schema validation and controlled scenario compilation.</p><div class="field"><label for="template">Scenario template</label><select id="template"><option value="">Connect to load templates</option></select></div><div class="grid" style="margin-top:12px"><div class="field"><label for="scenario-id">New scenario ID</label><input id="scenario-id" placeholder="HH-CUSTOM-001"></div><div class="field"><label for="scenario-seed">Seed</label><input id="scenario-seed" type="number" min="0" step="1"></div></div><div class="draft-actions"><button class="button secondary" id="apply-identity">Apply ID and seed</button><button class="button secondary" id="validate-scenario">Validate</button><button class="button" id="generate-scenario">Generate bundle</button></div><p class="fineprint">Changes outside the controlled compiler rules are rejected server-side. Generation requires an immutable scenario snapshot and idempotency key.</p><div id="generate-status" class="status"></div></div>
        <div class="card"><h2>Scenario JSON</h2><div class="field"><label for="scenario-json">Schema-backed expert editor</label><textarea id="scenario-json" class="json-editor" spellcheck="false">{}</textarea></div></div>
      </div>
    </section>

    <section class="panel" id="panel-archetypes">
      <div class="layout">
        <div class="card"><h2>New clinical archetype revision</h2><p class="meta">Creates an immutable authoring proposal. It cannot be selected for generation until a later catalog publication workflow implements and approves its clinical materialization.</p><form id="draft-form" class="grid">
          <div class="field"><label for="draft-id">Archetype ID</label><input id="draft-id" required placeholder="synthetic-cardiopulmonary-recovery"></div>
          <div class="field"><label for="draft-name">Display name</label><input id="draft-name" required placeholder="Synthetic cardiopulmonary recovery"></div>
          <div class="field wide"><label for="draft-summary">Summary</label><textarea id="draft-summary" required placeholder="Describe the controlled synthetic population and episode intent."></textarea></div>
          <div class="field"><label for="draft-program">Program</label><select id="draft-program"><option value="home-health">Home health</option><option value="hospice">Hospice</option></select></div>
          <div class="field"><label for="draft-complexity">Complexity</label><select id="draft-complexity"><option value="high">High</option><option value="moderate">Moderate</option></select></div>
          <div class="field"><label for="draft-age-min">Minimum age</label><input id="draft-age-min" type="number" min="0" max="120" value="65"></div>
          <div class="field"><label for="draft-age-max">Maximum age</label><input id="draft-age-max" type="number" min="0" max="120" value="90"></div>
          <div class="field wide"><label for="draft-documents">Document obligations (comma separated)</label><textarea id="draft-documents">start-of-care-assessment,rn-visit-note,medication-profile,plan-of-care</textarea></div>
          <div class="field wide"><label for="draft-domains">Assessment domains (comma separated)</label><textarea id="draft-domains">cardiopulmonary,functional,medication-management</textarea></div>
          <div class="field"><label for="draft-findings">Minimum findings</label><input id="draft-findings" type="number" min="3" max="100" value="24"></div>
          <div class="field"><label for="draft-medications">Minimum medications</label><input id="draft-medications" type="number" min="0" max="30" value="4"></div>
          <div class="field"><label for="draft-orders">Minimum orders</label><input id="draft-orders" type="number" min="0" max="30" value="4"></div>
          <div class="field"><label for="draft-care-plan">Minimum care-plan problems</label><input id="draft-care-plan" type="number" min="1" max="30" value="3"></div>
          <div class="field"><label for="draft-density">Narrative density</label><select id="draft-density"><option value="dense">Dense</option><option value="standard">Standard</option></select></div>
          <div class="field"><label for="draft-author">Authored by</label><input id="draft-author" value="syn-user-generation-studio"></div>
          <div class="field wide"><label for="draft-source">Synthetic source location</label><input id="draft-source" value="synthetic://generation-studio-authoring-input"></div>
          <div class="wide"><button class="button" type="submit">Create immutable revision</button></div>
        </form><div id="draft-status" class="status"></div></div>
        <div class="card"><div class="toolbar"><div><h2>Draft revisions</h2><div class="meta">Always generation-ineligible until published</div></div><button class="button secondary" id="refresh-drafts">Refresh</button></div><div id="draft-list" class="stack"><div class="empty">Connect to load archetype drafts.</div></div></div>
      </div>
    </section>
  </main>
  <script>
    const q=(selector)=>document.querySelector(selector);
    const state={templates:[],previewUrl:null};
    const stored=(key,fallback)=>sessionStorage.getItem(key)||fallback;
    q('#token').value=stored('syntheticBearer','').replace(/^Bearer /,'');
    q('#tenant').value=stored('syntheticTenant','syn-tenant-local');
    q('#workspace').value=stored('syntheticWorkspace','syn-workspace-default');

    function authHeaders(json=true){const token=q('#token').value.trim();return {'authorization':token.startsWith('Bearer ')?token:'Bearer '+token,'x-synthetic-tenant-id':q('#tenant').value.trim(),'x-synthetic-workspace-id':q('#workspace').value.trim(),...(json?{'content-type':'application/json'}:{})}}
    async function api(path,options={}){const response=await fetch(path,{...options,headers:{...authHeaders(options.body!==undefined),...(options.headers||{})}});const type=response.headers.get('content-type')||'';const value=type.includes('json')?await response.json():await response.text();if(!response.ok)throw new Error(value&&value.error?value.error:typeof value==='string'?value:'Request failed with status '+response.status);return value}
    async function apiBlob(path){const response=await fetch(path,{headers:authHeaders(false)});if(!response.ok){let message='Request failed with status '+response.status;try{const value=await response.json();message=value.error||message}catch{}throw new Error(message)}return response.blob()}
    function message(target,text,kind=''){target.textContent=text;target.className='status '+kind}
    function parts(value){return value.split(',').map(item=>item.trim()).filter(Boolean)}
    function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node}
    function activate(name){document.querySelectorAll('.tab').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.panel===name)));document.querySelectorAll('.panel').forEach(panel=>panel.classList.toggle('active',panel.id==='panel-'+name))}
    document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>activate(tab.dataset.panel)));

    async function connect(){sessionStorage.setItem('syntheticBearer','Bearer '+q('#token').value.trim().replace(/^Bearer /,''));sessionStorage.setItem('syntheticTenant',q('#tenant').value.trim());sessionStorage.setItem('syntheticWorkspace',q('#workspace').value.trim());await Promise.all([loadRuns(),loadTemplates(),loadDrafts()])}
    q('#connect').addEventListener('click',()=>connect().catch(error=>message(q('#runs-status'),error.message,'error')));

    async function loadRuns(){const target=q('#run-list');message(q('#runs-status'),'Loading…');const runs=await api('/v1/generation-runs');target.replaceChildren();if(!runs.length)target.append(element('div','empty','No generation runs in this workspace.'));for(const run of runs){const card=element('article','run');const head=element('div','run-head');const title=element('strong','',run.scenarioId);const badge=element('span','badge '+run.status,run.status);head.append(title,badge);card.append(head,element('div','meta',run.generationRunRecordId+' · requested '+run.requestedAt));if(run.lastError)card.append(element('div','status error',run.lastError.message));const bundles=element('div','bundle-list');for(const locator of run.publishedBundles){const button=element('button','link-button',locator.runId);button.addEventListener('click',()=>openBundle(run,locator).catch(error=>message(q('#runs-status'),error.message,'error')));bundles.append(button)}if(run.status==='completed'&&!run.publishedBundles.length)bundles.append(element('span','meta','Completed without a published locator.'));card.append(bundles);target.append(card)}message(q('#runs-status'),runs.length+' run'+(runs.length===1?'':'s')+' loaded.','success')}
    q('#refresh-runs').addEventListener('click',()=>loadRuns().catch(error=>message(q('#runs-status'),error.message,'error')));

    async function openBundle(run,locator){message(q('#runs-status'),'Loading verified manifest…');const base='/v1/generation-runs/'+encodeURIComponent(run.generationRunRecordId)+'/bundles/'+encodeURIComponent(locator.runId);const envelope=await api(base+'/manifest');const artifacts=envelope.data.artifacts.filter(item=>item.artifactType==='pdf');q('#bundle-meta').textContent=envelope.data.variant+' · '+envelope.data.runId+' · '+artifacts.length+' document PDFs';const list=q('#artifact-list');list.replaceChildren();for(const artifact of artifacts){const label=artifact.relativePath.split('/').pop();const button=element('button','link-button',label);button.addEventListener('click',()=>previewArtifact(base,artifact).catch(error=>message(q('#runs-status'),error.message,'error')));list.append(button)}q('#viewer-empty').classList.toggle('hidden',artifacts.length>0);if(artifacts.length)await previewArtifact(base,artifacts[0]);message(q('#runs-status'),'Manifest and document PDF hashes verified.','success')}
    async function previewArtifact(base,artifact){const blob=await apiBlob(base+'/artifacts/'+encodeURIComponent(artifact.artifactId));if(state.previewUrl)URL.revokeObjectURL(state.previewUrl);state.previewUrl=URL.createObjectURL(blob);const viewer=q('#viewer');viewer.src=state.previewUrl;viewer.classList.remove('hidden');q('#viewer-empty').classList.add('hidden')}

    async function loadTemplates(){state.templates=await api('/v1/scenario-templates');const select=q('#template');select.replaceChildren();for(const template of state.templates){const option=element('option','',template.scenarioId+' · '+template.patient.archetype);option.value=template.scenarioId;select.append(option)}if(state.templates.length){select.value=state.templates[0].scenarioId;selectTemplate()}else select.append(element('option','','No controlled templates available'))}
    function selectTemplate(){const template=state.templates.find(item=>item.scenarioId===q('#template').value);if(!template)return;q('#scenario-json').value=JSON.stringify(template,null,2);q('#scenario-id').value=template.scenarioId+'-COPY';q('#scenario-seed').value=String(template.seed+1)}
    q('#template').addEventListener('change',selectTemplate);
    q('#apply-identity').addEventListener('click',()=>{try{const value=JSON.parse(q('#scenario-json').value);value.scenarioId=q('#scenario-id').value.trim();value.seed=Number(q('#scenario-seed').value);q('#scenario-json').value=JSON.stringify(value,null,2);message(q('#generate-status'),'Scenario identity updated locally.','success')}catch(error){message(q('#generate-status'),String(error),'error')}});
    async function scenarioValue(){return JSON.parse(q('#scenario-json').value)}
    q('#validate-scenario').addEventListener('click',async()=>{try{const result=await api('/v1/scenarios/validate',{method:'POST',body:JSON.stringify(await scenarioValue())});message(q('#generate-status'),result.valid?'Schema and controlled compiler validation passed.':'Validation failed.','success')}catch(error){message(q('#generate-status'),error.message,'error')}});
    q('#generate-scenario').addEventListener('click',async()=>{try{const scenario=await scenarioValue();const result=await api('/v1/generation-runs',{method:'POST',headers:{'idempotency-key':'studio-'+scenario.scenarioId.toLowerCase()+'-'+scenario.seed},body:JSON.stringify({scenario,createdBy:'syn-user-generation-studio'})});message(q('#generate-status'),'Queued '+result.generationRunRecordId+'.','success');await loadRuns();activate('runs')}catch(error){message(q('#generate-status'),error.message,'error')}});

    function draftCandidate(){return {archetypeId:q('#draft-id').value.trim(),displayName:q('#draft-name').value.trim(),summary:q('#draft-summary').value.trim(),programs:[q('#draft-program').value],careSettings:['home'],ageRange:[Number(q('#draft-age-min').value),Number(q('#draft-age-max').value)],complexity:q('#draft-complexity').value,documentObligations:parts(q('#draft-documents').value),contentTargets:{assessmentDomains:parts(q('#draft-domains').value),minimumAssessmentFindings:Number(q('#draft-findings').value),minimumMedications:Number(q('#draft-medications').value),minimumOrders:Number(q('#draft-orders').value),minimumCarePlanProblems:Number(q('#draft-care-plan').value),narrativeDensity:q('#draft-density').value},sourceProvenance:[{sourceId:'generation-studio-authoring-input',sourceType:'synthetic-authoring-input',location:q('#draft-source').value.trim(),retrievedAt:new Date().toISOString().slice(0,10),licenseNote:'User-authored controlled synthetic specification.'}]}}
    q('#draft-form').addEventListener('submit',async event=>{event.preventDefault();try{const record=await api('/v1/clinical-archetype-drafts',{method:'POST',body:JSON.stringify({candidate:draftCandidate(),authoredBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Created revision '+record.revision+' as '+record.draftId+'.','success');await loadDrafts()}catch(error){message(q('#draft-status'),error.message,'error')}});
    async function loadDrafts(){const drafts=await api('/v1/clinical-archetype-drafts');const target=q('#draft-list');target.replaceChildren();if(!drafts.length)target.append(element('div','empty','No archetype drafts in this workspace.'));for(const draft of drafts){const card=element('article','run draft');card.append(element('h3','',draft.candidate.displayName),element('div','meta',draft.candidate.archetypeId+' · revision '+draft.revision));const eligibility=element('span','badge warning',draft.generationEligibility);eligibility.dataset.field='generationEligibility';card.append(eligibility,element('p','',draft.candidate.summary),element('div','meta',draft.candidate.contentTargets.minimumAssessmentFindings+' findings · '+draft.candidate.contentTargets.minimumMedications+' medications · '+draft.candidate.contentTargets.minimumOrders+' orders'));const actions=element('div','draft-actions');const review=element('button','button secondary','Submit for review');review.addEventListener('click',()=>submitDraftReview(draft).catch(error=>message(q('#draft-status'),error.message,'error')));actions.append(review);card.append(actions);target.append(card)}}
    async function submitDraftReview(draft){const review=await api('/v1/reviews',{method:'POST',body:JSON.stringify({targetType:'clinical-archetype',targetId:draft.draftId,targetContentHash:draft.candidateContentHash,submittedBy:q('#draft-author').value.trim()})});message(q('#draft-status'),'Submitted '+review.reviewId+' for clinical and visual review.','success')}
    q('#refresh-drafts').addEventListener('click',()=>loadDrafts().catch(error=>message(q('#draft-status'),error.message,'error')));
  </script>
</body>
</html>`;
}
