import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

import { Ajv } from 'ajv';
import { parse as parseYaml } from 'yaml';

const root = process.cwd();

function canonical(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Cannot hash a non-finite number.');
    return value;
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nested]) => nested !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonical(nested)]),
    );
  }
  throw new Error(`Cannot hash ${typeof value}.`);
}

function contentHash(value) {
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)), 'utf8')
    .digest('hex');
}

function mergeConfiguration(base, overlay) {
  const result = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      result[key] !== null &&
      typeof result[key] === 'object' &&
      !Array.isArray(result[key])
    ) {
      result[key] = mergeConfiguration(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

async function filesBelow(directory, predicate) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return filesBelow(full, predicate);
      return entry.isFile() && predicate(full) ? [full] : [];
    }),
  );
  return groups.flat();
}

const ajv = new Ajv({ allErrors: true, strict: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value) => !Number.isNaN(Date.parse(value)),
});
ajv.addFormat('email', /^[^@\s]+@[^@\s]+\.[^@\s]+$/);

const schemaFiles = await filesBelow(path.join(root, 'schemas'), (file) =>
  file.endsWith('.schema.json'),
);
const schemas = await Promise.all(
  schemaFiles.map(async (file) => JSON.parse(await readFile(file, 'utf8'))),
);
for (const schema of schemas) {
  if (!schema.$id) throw new Error(`Schema lacks $id: ${JSON.stringify(schema).slice(0, 120)}`);
  ajv.addSchema(schema);
}
for (const schema of schemas) {
  if (!ajv.getSchema(schema.$id)) throw new Error(`Schema failed to compile: ${schema.$id}`);
}

function assert(schemaId, value, label) {
  const validator = ajv.getSchema(schemaId);
  if (!validator) throw new Error(`Unknown schema ${schemaId}.`);
  if (!validator(value)) {
    throw new Error(`${label} failed schema validation: ${JSON.stringify(validator.errors)}`);
  }
}

const fixtureFiles = await filesBelow(path.join(root, 'fixtures', 'cases'), (file) =>
  /\.ya?ml$/.test(file),
);
for (const fixture of fixtureFiles) {
  assert(
    'https://synthetic-emr.example/schemas/scenario-specification-1.0.json',
    parseYaml(await readFile(fixture, 'utf8')),
    fixture,
  );
}
const baseConfiguration = JSON.parse(
  await readFile(path.join(root, 'config', 'appsettings.json'), 'utf8'),
);
const configurationFiles = (
  await filesBelow(path.join(root, 'config'), (file) =>
    /^appsettings(?:\.[^.]+)?\.json$/.test(path.basename(file)),
  )
).sort();
for (const file of configurationFiles) {
  const overlay = JSON.parse(await readFile(file, 'utf8'));
  const configuration = file.endsWith(`${path.sep}appsettings.json`)
    ? overlay
    : mergeConfiguration(baseConfiguration, overlay);
  assert(
    'https://synthetic-emr.example/schemas/configuration-1.0.json',
    configuration,
    path.relative(root, file),
  );
  if (configuration.service.worker.heartbeatSeconds >= configuration.service.worker.leaseSeconds) {
    throw new Error(`${file} must configure worker heartbeatSeconds below leaseSeconds.`);
  }
  if (configuration.service.enabled) {
    if (
      configuration.service.persistence.provider === 'postgres' &&
      !configuration.service.persistence.connectionStringSecretFile
    ) {
      throw new Error(`${file} lacks the PostgreSQL connection-string secret reference.`);
    }
    if (
      configuration.service.bundlePublication.provider === 'minio' &&
      (!configuration.service.bundlePublication.endpoint ||
        !configuration.service.bundlePublication.accessKeySecretFile ||
        !configuration.service.bundlePublication.secretKeySecretFile)
    ) {
      throw new Error(`${file} lacks required MinIO endpoint or secret references.`);
    }
    if (
      configuration.service.api.authentication === 'local-bearer' &&
      !configuration.service.api.tokenSecretFile
    ) {
      throw new Error(`${file} lacks the local bearer token secret reference.`);
    }
    if (
      configuration.service.api.authentication === 'oidc-jwt' &&
      (!configuration.service.api.oidc.issuer ||
        !configuration.service.api.oidc.audience ||
        !configuration.service.api.oidc.jwksUri)
    ) {
      throw new Error(`${file} lacks required OIDC issuer, audience, or JWKS configuration.`);
    }
  }
}

const composeFile = path.join(root, 'compose.yaml');
const compose = parseYaml(await readFile(composeFile, 'utf8'));
const requiredServices = ['postgres', 'otel-collector', 'jaeger'];
for (const serviceName of requiredServices) {
  if (!compose.services?.[serviceName]) {
    throw new Error(`compose.yaml lacks required service ${serviceName}.`);
  }
}
for (const serviceName of Object.keys(compose.services ?? {})) {
  if (!requiredServices.includes(serviceName)) {
    throw new Error(
      `compose.yaml service ${serviceName} is application code; local application processes belong in Tilt.`,
    );
  }
  if (!compose.services[serviceName].image) {
    throw new Error(
      `compose.yaml service ${serviceName} must be pinned third-party infrastructure.`,
    );
  }
  for (const port of compose.services[serviceName].ports ?? []) {
    if (typeof port !== 'string' || !port.startsWith('127.0.0.1:')) {
      throw new Error(`compose.yaml service ${serviceName} must publish only to loopback.`);
    }
  }
}
if (!compose.services['otel-collector'].ports?.includes('127.0.0.1:4318:4318')) {
  throw new Error('compose.yaml must publish OTLP/HTTP to host processes on loopback port 4318.');
}

const tiltFile = await readFile(path.join(root, 'Tiltfile'), 'utf8');
for (const marker of [
  "docker_compose('compose.yaml', project_name='synthetic-emr-factory', wait=True)",
  "local_resource('generator-api'",
  "local_resource('generator-worker'",
  "serve_cmd=['node', '--import', 'tsx', 'apps/generator-api/src/main.ts']",
  "serve_cmd=['node', '--import', 'tsx', 'apps/generator-worker/src/main.ts']",
  "SYNTHETICEMR__ENVIRONMENT': 'Tilt'",
  "SYNTHETICEMR__AI__PROVIDER': 'recorded'",
]) {
  if (!tiltFile.includes(marker)) {
    throw new Error(`Tiltfile lacks required host-service marker ${marker}.`);
  }
}
const migration = await readFile(
  path.join(root, 'deployments', 'postgres', '001_service_state.sql'),
  'utf8',
);
for (const marker of [
  'FORCE ROW LEVEL SECURITY',
  'tenant_workspace_isolation',
  'service_outbox',
  'service_inbox',
]) {
  if (!migration.includes(marker)) throw new Error(`PostgreSQL migration lacks ${marker}.`);
}

const catalogFiles = await filesBelow(path.join(root, 'catalogs'), (file) =>
  file.endsWith('.json'),
);
const catalogIds = new Set();
const catalogEntries = [];
for (const file of catalogFiles) {
  const value = JSON.parse(await readFile(file, 'utf8'));
  assert('https://synthetic-emr.example/schemas/catalog-entry-1.0.json', value, file);
  const id = value.id ?? value.catalogReleaseId;
  if (!value.catalogType || !id || !value.version)
    throw new Error(`Invalid catalog entry: ${file}`);
  if (catalogIds.has(id)) throw new Error(`Duplicate catalog ID ${id}.`);
  catalogIds.add(id);
  catalogEntries.push({ file, value });
  if (!Array.isArray(value.sourceProvenance) || value.sourceProvenance.length === 0) {
    throw new Error(`Catalog entry lacks provenance: ${file}`);
  }
}
for (const { file, value } of catalogEntries) {
  if (value.catalogType === 'release') {
    if (!Array.isArray(value.members) || value.members.length === 0) {
      throw new Error(`Catalog release has no members: ${file}`);
    }
    const missing = value.members.filter((member) => !catalogIds.has(member));
    if (missing.length) throw new Error(`Catalog release ${file} has unknown members: ${missing}`);
  }
  if (value.catalogType === 'document-definition-set') {
    if (!Array.isArray(value.definitions) || value.definitions.length === 0) {
      throw new Error(`Document definition set is empty: ${file}`);
    }
    const documentTypes = value.definitions.map((definition) => definition.documentType);
    if (new Set(documentTypes).size !== documentTypes.length) {
      throw new Error(`Document definition set has duplicate document types: ${file}`);
    }
  }
  if (value.catalogType === 'document-taxonomy') {
    const familyIds = value.families.map((family) => family.familyId);
    if (new Set(familyIds).size !== familyIds.length) {
      throw new Error(`Document taxonomy has duplicate family IDs: ${file}`);
    }
  }
  if (value.catalogType === 'industry-document-definition-set') {
    if (!Array.isArray(value.definitions) || value.definitions.length === 0) {
      throw new Error(`Industry document definition set is empty: ${file}`);
    }
    const nestedIds = value.definitions.map((definition) => definition.id);
    const documentTypes = value.definitions.map((definition) => definition.documentType);
    if (new Set(nestedIds).size !== nestedIds.length) {
      throw new Error(`Industry document definition set has duplicate definition IDs: ${file}`);
    }
    if (new Set(documentTypes).size !== documentTypes.length) {
      throw new Error(`Industry document definition set has duplicate document types: ${file}`);
    }
  }
}

const taxonomyIds = new Set(
  catalogEntries
    .filter(({ value }) => value.catalogType === 'document-taxonomy')
    .map(({ value }) => value.id),
);
const industryDefinitionSets = catalogEntries.filter(
  ({ value }) => value.catalogType === 'industry-document-definition-set',
);
for (const { file, value } of industryDefinitionSets) {
  if (!taxonomyIds.has(value.taxonomyId)) {
    throw new Error(
      `Industry definition set ${file} references unknown taxonomy ${value.taxonomyId}.`,
    );
  }
}

const industryFixtureFiles = await filesBelow(
  path.join(root, 'fixtures', 'documents', 'industry'),
  (file) => file.endsWith('.json'),
);
const industryDefinitionSetIds = new Set(industryDefinitionSets.map(({ value }) => value.id));
for (const file of industryFixtureFiles) {
  const fixturePlan = JSON.parse(await readFile(file, 'utf8'));
  assert(
    'https://synthetic-emr.example/schemas/industry-document-fixture-plan-1.0.json',
    fixturePlan,
    file,
  );
  if (!industryDefinitionSetIds.has(fixturePlan.definitionSetId)) {
    throw new Error(
      `Industry fixture plan ${file} references unknown definition set ${fixturePlan.definitionSetId}.`,
    );
  }
  const documentTypes = fixturePlan.documents.map((document) => document.documentType);
  if (new Set(documentTypes).size !== documentTypes.length) {
    throw new Error(`Industry fixture plan has duplicate document types: ${file}`);
  }
  for (const document of fixturePlan.documents) {
    const caseTypes = document.cases.map((fixtureCase) => fixtureCase.caseType);
    if (new Set(caseTypes).size !== caseTypes.length) {
      throw new Error(
        `Industry fixture plan has duplicate cases for ${document.documentType}: ${file}`,
      );
    }
  }
}

const researchTaskFiles = await filesBelow(path.join(root, 'vendor-evidence', 'tasks'), (file) =>
  file.endsWith('.json'),
);
const researchTasks = new Map();
for (const file of researchTaskFiles) {
  const task = JSON.parse(await readFile(file, 'utf8'));
  assert('https://synthetic-emr.example/schemas/research-task-1.0.json', task, file);
  if (task.patientDataIncluded !== false)
    throw new Error(`Research task contains patient data: ${file}`);
  if (researchTasks.has(task.taskId)) throw new Error(`Duplicate research task ${task.taskId}.`);
  researchTasks.set(task.taskId, task);
}

const researchArtifactFiles = (
  await filesBelow(path.join(root, 'vendor-evidence'), (file) => file.endsWith('.json'))
).filter((file) => !file.includes(`${path.sep}tasks${path.sep}`));
const researchArtifacts = [];
for (const file of researchArtifactFiles) {
  const wrapped = JSON.parse(await readFile(file, 'utf8'));
  assert(
    'https://synthetic-emr.example/schemas/research-artifact-envelope-2.0.json',
    wrapped,
    file,
  );
  if (wrapped.contentHash !== contentHash(wrapped.data)) {
    throw new Error(`Research artifact content hash mismatch: ${file}`);
  }
  if (!researchTasks.has(wrapped.scope.researchTaskId)) {
    throw new Error(`Research artifact references an unknown task: ${file}`);
  }
  const innerByType = {
    'profile-evidence-set': 'https://synthetic-emr.example/schemas/profile-evidence-set-1.0.json',
    'research-source': 'https://synthetic-emr.example/schemas/research-source-1.0.json',
    'vendor-profile-lock': 'https://synthetic-emr.example/schemas/vendor-profile-lock-1.0.json',
  };
  const inner = innerByType[wrapped.artifactType];
  if (inner) assert(inner, wrapped.data, file);
  researchArtifacts.push({ file, wrapped });
}

const sourceArtifacts = new Map(
  researchArtifacts
    .filter(({ wrapped }) => wrapped.artifactType === 'research-source')
    .map(({ wrapped }) => [
      `${wrapped.data.sourceId}|${wrapped.data.snapshot.snapshotId}`,
      wrapped,
    ]),
);
const evidenceArtifacts = new Map(
  researchArtifacts
    .filter(({ wrapped }) => wrapped.artifactType === 'profile-evidence-set')
    .map(({ wrapped }) => [wrapped.data.evidenceSetId, wrapped]),
);
const lockArtifacts = new Map();
for (const { wrapped } of researchArtifacts.filter(
  ({ wrapped }) => wrapped.artifactType === 'vendor-profile-lock',
)) {
  const existing = lockArtifacts.get(wrapped.data.profileId) ?? [];
  existing.push(wrapped);
  lockArtifacts.set(wrapped.data.profileId, existing);
}

for (const { file, value: profile } of catalogEntries.filter(
  ({ value }) => value.catalogType === 'vendor-profile',
)) {
  const evidence = evidenceArtifacts.get(profile.evidenceSetId);
  if (!evidence) throw new Error(`Vendor profile lacks its evidence set: ${file}`);
  const lock = (lockArtifacts.get(profile.id) ?? []).find(
    (candidate) =>
      candidate.data.profileContentHash === contentHash(profile) &&
      candidate.data.evidenceSetContentHash === evidence.contentHash,
  );
  if (!lock) throw new Error(`Vendor profile lacks a current lockfile: ${file}`);
  const claims = new Map(evidence.data.claims.map((claim) => [claim.claimId, claim]));
  const paths = profile.properties.map((property) => property.propertyPath);
  if (new Set(paths).size !== paths.length)
    throw new Error(`Duplicate profile properties: ${file}`);
  for (const property of profile.properties) {
    if (property.status === 'evidenced') {
      for (const claimId of property.evidenceClaimIds) {
        if (claims.get(claimId)?.propertyPath !== property.propertyPath) {
          throw new Error(`Profile property has invalid evidence claim ${claimId}: ${file}`);
        }
      }
    } else if (property.value !== null || property.evidenceClaimIds.length !== 0) {
      throw new Error(`Unknown profile property is not structurally empty: ${file}`);
    }
  }
  const unknowns = profile.properties
    .filter((property) => property.status === 'unknown')
    .map((property) => property.propertyPath)
    .sort();
  if (JSON.stringify(unknowns) !== JSON.stringify([...profile.knownUnknowns].sort())) {
    throw new Error(`Vendor profile knownUnknowns is incomplete: ${file}`);
  }
  for (const claim of evidence.data.claims) {
    for (const citation of claim.citations) {
      if (!sourceArtifacts.has(`${citation.sourceId}|${citation.snapshotId}`)) {
        throw new Error(`Evidence claim cites an uncaptured snapshot: ${file}`);
      }
    }
  }
  for (const snapshot of lock.data.sourceSnapshots) {
    const source = sourceArtifacts.get(`${snapshot.sourceId}|${snapshot.snapshotId}`);
    if (!source || source.data.snapshot.contentHash !== snapshot.contentHash) {
      throw new Error(`Profile lock source snapshot is stale: ${file}`);
    }
  }
}

const promptManifests = await filesBelow(path.join(root, 'prompts'), (file) =>
  file.endsWith('manifest.json'),
);
for (const file of promptManifests) {
  const value = JSON.parse(await readFile(file, 'utf8'));
  for (const key of ['promptTemplateId', 'version', 'asset', 'outputSchema']) {
    if (!value[key]) throw new Error(`Prompt manifest ${file} lacks ${key}.`);
  }
  await readFile(path.resolve(path.dirname(file), value.asset), 'utf8');
  await readFile(path.resolve(root, value.outputSchema), 'utf8');
}

const outputRoot = path.join(root, 'output', 'runs');
try {
  const outputJson = await filesBelow(outputRoot, (file) => file.endsWith('.json'));
  for (const file of outputJson) {
    const wrapped = JSON.parse(await readFile(file, 'utf8'));
    if (path.basename(file) === 'COMPLETED.json') {
      assert(
        'https://synthetic-emr.example/schemas/run-bundle-completion-marker-1.0.json',
        wrapped,
        file,
      );
      continue;
    }
    assert('https://synthetic-emr.example/schemas/artifact-envelope-1.0.json', wrapped, file);
    if (wrapped.contentHash !== contentHash(wrapped.data)) {
      throw new Error(`Generated artifact content hash mismatch: ${file}`);
    }
    const innerByType = {
      'case-ledger': 'https://synthetic-emr.example/schemas/case-ledger-1.0.json',
      'compiled-scenario-plan':
        'https://synthetic-emr.example/schemas/compiled-scenario-plan-1.0.json',
      'coverage-report': 'https://synthetic-emr.example/schemas/coverage-report-1.0.json',
      'correction-events': 'https://synthetic-emr.example/schemas/correction-events-1.0.json',
      'document-ast': 'https://synthetic-emr.example/schemas/document-ast-1.0.json',
      'fhir-r4-document-bundle':
        'https://synthetic-emr.example/schemas/fhir-r4-document-bundle-1.0.json',
      'ccda-document-export': 'https://synthetic-emr.example/schemas/ccda-document-export-1.0.json',
      'evidence-index': 'https://synthetic-emr.example/schemas/evidence-index-1.0.json',
      'expected-qa-ledger': 'https://synthetic-emr.example/schemas/expected-qa-ledger-1.0.json',
      'industry-coverage-matrix':
        'https://synthetic-emr.example/schemas/industry-coverage-matrix-1.0.json',
      'mistake-ledger': 'https://synthetic-emr.example/schemas/mistake-ledger-1.0.json',
      'run-bundle-manifest': 'https://synthetic-emr.example/schemas/run-bundle-manifest-1.0.json',
      'scenario-specification':
        'https://synthetic-emr.example/schemas/scenario-specification-1.0.json',
      'structured-export-set':
        'https://synthetic-emr.example/schemas/structured-export-set-1.0.json',
      'structured-export-validation':
        'https://synthetic-emr.example/schemas/structured-export-validation-1.0.json',
      'image-artifact-set': 'https://synthetic-emr.example/schemas/image-artifact-set-1.0.json',
      'image-artifact-validation':
        'https://synthetic-emr.example/schemas/image-artifact-validation-1.0.json',
      'variant-record': 'https://synthetic-emr.example/schemas/variant-record-1.0.json',
      'vendor-conformance':
        'https://synthetic-emr.example/schemas/vendor-conformance-report-1.0.json',
      'vendor-document-presentation':
        'https://synthetic-emr.example/schemas/vendor-document-presentation-1.0.json',
      'vendor-profile-lock': 'https://synthetic-emr.example/schemas/vendor-profile-lock-1.0.json',
    };
    const inner = innerByType[wrapped.artifactType];
    if (inner) assert(inner, wrapped.data, file);
    if (wrapped.artifactType === 'ccda-document-export') {
      const xmlFile = file.replace(/\.json$/, '.xml');
      const xml = await readFile(xmlFile, 'utf8');
      const xmlHash = createHash('sha256').update(xml, 'utf8').digest('hex');
      if (xmlHash !== wrapped.data.xmlContentHash || xml !== wrapped.data.xml) {
        throw new Error(`Generated C-CDA XML does not match its metadata: ${file}`);
      }
    }
    if (wrapped.artifactType === 'image-artifact-set') {
      const bundleRoot = path.resolve(path.dirname(file), '..');
      const pageArtifacts = wrapped.data.documents.flatMap((document) => [
        ...document.nativePages,
        ...document.overlayPages,
        ...document.degradedPages,
      ]);
      const rawArtifacts = [
        ...pageArtifacts,
        ...wrapped.data.documents.map((document) => document.imageOnlyPdf),
        wrapped.data.dicom,
      ];
      for (const artifact of rawArtifacts) {
        const target = path.resolve(bundleRoot, artifact.relativePath);
        if (!target.startsWith(`${bundleRoot}${path.sep}`)) {
          throw new Error(`Generated image artifact path escapes its bundle: ${file}`);
        }
        const bytes = await readFile(target);
        const actualHash = createHash('sha256').update(bytes).digest('hex');
        if (actualHash !== artifact.contentHash) {
          throw new Error(`Generated image artifact content hash mismatch: ${target}`);
        }
      }
      const dicomBytes = await readFile(path.resolve(bundleRoot, wrapped.data.dicom.relativePath));
      if (dicomBytes.subarray(128, 132).toString('ascii') !== 'DICM') {
        throw new Error(`Generated DICOM lacks a Part 10 preamble: ${file}`);
      }
    }
  }
} catch (error) {
  if (!(error && typeof error === 'object' && error.code === 'ENOENT')) throw error;
}

const industryRenderRoot = path.join(root, 'output', 'pdf', 'industry-phase4');
try {
  const manifestFile = path.join(industryRenderRoot, 'manifest.json');
  const wrapped = JSON.parse(await readFile(manifestFile, 'utf8'));
  assert('https://synthetic-emr.example/schemas/artifact-envelope-1.0.json', wrapped, manifestFile);
  if (
    wrapped.artifactType !== 'industry-render-manifest' ||
    wrapped.contentHash !== contentHash(wrapped.data) ||
    wrapped.data.synthetic !== true ||
    wrapped.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE'
  ) {
    throw new Error(`Invalid Phase 4 render manifest: ${manifestFile}`);
  }
  for (const document of wrapped.data.documents) {
    const bytes = await readFile(path.resolve(industryRenderRoot, document.relativePath));
    const pdfHash = createHash('sha256').update(bytes).digest('hex');
    if (pdfHash !== document.contentHash) {
      throw new Error(`Phase 4 PDF content hash mismatch: ${document.relativePath}`);
    }
  }
} catch (error) {
  if (!(error && typeof error === 'object' && error.code === 'ENOENT')) throw error;
}

process.stdout.write(
  `Compiled ${schemas.length} strict schemas; validated ${fixtureFiles.length} scenarios, ${industryFixtureFiles.length} industry fixture plans, ${catalogFiles.length} catalog entries, prompts, configuration, and generated JSON artifacts.\n`,
);
