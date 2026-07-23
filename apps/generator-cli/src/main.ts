#!/usr/bin/env node
import 'reflect-metadata';

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { container } from 'tsyringe';
import { parse as parseYaml } from 'yaml';

import { CodexCliLanguageModelProvider } from '@synthetic-emr/ai-codex-cli';
import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import { FilesystemArtifactStore } from '@synthetic-emr/artifact-store-filesystem';
import {
  generationConfigurationSnapshot,
  loadConfiguration,
  type ApplicationConfiguration,
} from '@synthetic-emr/configuration';
import type {
  ArtifactEnvelope,
  CcdaDocumentExport,
  IndustryDocumentDefinitionSet,
  IndustryDocumentFixturePlan,
  IndustryDocumentTaxonomy,
  ProfileEvidenceSet,
  ResearchArtifactEnvelope,
  ResearchSource,
  ResearchTask,
  RunBundleManifest,
  ScenarioSpecification,
  VendorProfile,
  VendorDocumentPresentation,
  VendorProfileLock,
} from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import {
  DocumentComposer,
  NarrativeRealizer,
  type PromptAsset,
} from '@synthetic-emr/document-composition';
import {
  buildCoverageReport,
  coverageMarkdown,
  GENERATION_PIPELINE_VERSION,
  RunBundleExporter,
} from '@synthetic-emr/evaluation';
import { FilesystemEvidenceStore } from '@synthetic-emr/evidence-store-filesystem';
import { ExplicitVrLittleEndianDicomProvider } from '@synthetic-emr/export-dicom';
import { GenerationApplication, type ResolvedVendorProfile } from '@synthetic-emr/generation';
import { ImageArtifactService } from '@synthetic-emr/image-artifacts';
import { CanvasImageOverlayProvider } from '@synthetic-emr/image-overlay-canvas';
import {
  assertIndustryCatalogIntegrity,
  buildIndustryCoverageMatrix,
  industryCoverageMarkdown,
  materializeIndustryFixtures,
  validateIndustryDocument,
} from '@synthetic-emr/industry-documents';
import {
  ArtifactStore,
  LanguageModelProvider,
  PdfRenderProvider,
} from '@synthetic-emr/provider-contracts';
import { PlaywrightPdfRenderProvider } from '@synthetic-emr/render-playwright';
import { CanvasPdfRasterizeProvider } from '@synthetic-emr/rasterize-canvas';
import { assertResearchTaskPolicy, researchEnvelope } from '@synthetic-emr/research-evidence';
import { AllowlistedHttpResearchSourceProvider } from '@synthetic-emr/research-source-http-allowlist';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { CanvasScannerSimulationProvider } from '@synthetic-emr/scanner-simulation-canvas';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';
import { StructuredExportService } from '@synthetic-emr/structured-export';
import { VendorProfileService } from '@synthetic-emr/vendor-profiles';

const help = `Synthetic EMR Factory

Usage:
  pnpm synth scenario:validate <scenario.yaml>
  pnpm synth generate <scenario.yaml> [--ai-provider=recorded|codex-cli] [--output=<directory>]
  pnpm synth campaign:validate [scenario-directory]
  pnpm synth campaign:generate [scenario-directory] [--program=home-health|hospice]
  pnpm synth coverage [scenario-directory] [--output=<directory>]
  pnpm synth industry:validate
  pnpm synth industry:coverage [--output=<directory>]
  pnpm synth industry:render [--output=<directory>]
  pnpm synth resume <run-id-or-bundle-directory>
  pnpm synth validate <run-bundle-directory>
  pnpm synth inspect <run-bundle-directory>
  pnpm synth compare <run-bundle-a> <run-bundle-b>
  pnpm synth catalog:lint
  pnpm synth vendor:research <research-task.json> --enable-network-research
  pnpm synth vendor:validate <profile.json> --evidence-set=<evidence-set.json>
  pnpm synth vendor:lock <profile.json> --evidence-set=<evidence-set.json>
  pnpm synth provider:health [recorded|codex-cli]
`;

function option(args: readonly string[], name: string): string | undefined {
  return args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

async function scenarioFrom(file: string): Promise<ScenarioSpecification> {
  const content = await readFile(path.resolve(file), 'utf8');
  return (
    file.endsWith('.yaml') || file.endsWith('.yml') ? parseYaml(content) : JSON.parse(content)
  ) as ScenarioSpecification;
}

async function scenariosFromDirectory(directory: string): Promise<ScenarioSpecification[]> {
  const root = path.resolve(directory);
  const entries = await readdir(root, { recursive: true });
  const files = entries
    .filter((entry): entry is string => typeof entry === 'string' && /\.ya?ml$/.test(entry))
    .map((entry) => path.join(root, entry))
    .sort();
  return Promise.all(files.map((file) => scenarioFrom(file)));
}

async function jsonFilesBelow(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

async function researchEnvelopeFrom<T>(
  file: string,
  artifactType: string,
  schemas: SchemaRegistry,
): Promise<ResearchArtifactEnvelope<T>> {
  const wrapped = JSON.parse(
    await readFile(path.resolve(file), 'utf8'),
  ) as ResearchArtifactEnvelope<T>;
  schemas.assert(SchemaIds.researchArtifactEnvelope, wrapped);
  if (wrapped.artifactType !== artifactType || wrapped.contentHash !== sha256(wrapped.data)) {
    throw new Error(`Invalid ${artifactType} research envelope: ${file}.`);
  }
  return wrapped;
}

async function sourcesForEvidenceSet(
  evidenceRoot: string,
  evidenceSet: ProfileEvidenceSet,
  schemas: SchemaRegistry,
): Promise<{
  readonly sources: ResearchSource[];
  readonly artifactIds: string[];
}> {
  const files = await jsonFilesBelow(path.join(evidenceRoot, 'sources'));
  const sources: ResearchSource[] = [];
  const artifactIds: string[] = [];
  for (const file of files) {
    const wrapped = await researchEnvelopeFrom<ResearchSource>(file, 'research-source', schemas);
    const cited = evidenceSet.claims.some((claim) =>
      claim.citations.some(
        (citation) =>
          citation.sourceId === wrapped.data.sourceId &&
          citation.snapshotId === wrapped.data.snapshot.snapshotId,
      ),
    );
    if (cited) {
      schemas.assert(SchemaIds.researchSource, wrapped.data);
      sources.push(wrapped.data);
      artifactIds.push(wrapped.artifactId);
    }
  }
  return { sources, artifactIds };
}

async function researchTaskById(evidenceRoot: string, taskId: string): Promise<ResearchTask> {
  const files = await jsonFilesBelow(path.join(evidenceRoot, 'tasks'));
  for (const file of files) {
    const value = JSON.parse(await readFile(file, 'utf8')) as Partial<ResearchTask>;
    if (value.taskId === taskId) return value as ResearchTask;
  }
  throw new Error(`Research task ${taskId} was not found under ${evidenceRoot}.`);
}

export async function resolvedVendorProfiles(
  repositoryRoot: string,
  configuration: ApplicationConfiguration,
  schemas: SchemaRegistry,
): Promise<ReadonlyMap<string, ResolvedVendorProfile>> {
  const evidenceRoot = path.resolve(repositoryRoot, configuration.research.evidenceRootDirectory);
  const profileFiles = await jsonFilesBelow(
    path.join(repositoryRoot, 'catalogs', 'vendor-profiles'),
  );
  const results = new Map<string, ResolvedVendorProfile>();
  for (const profileFile of profileFiles) {
    const profile = JSON.parse(await readFile(profileFile, 'utf8')) as VendorProfile;
    const evidenceEnvelope = await researchEnvelopeFrom<ProfileEvidenceSet>(
      path.join(evidenceRoot, 'evidence-sets', `${profile.id}.json`),
      'profile-evidence-set',
      schemas,
    );
    const sourceResult = await sourcesForEvidenceSet(evidenceRoot, evidenceEnvelope.data, schemas);
    const lockFiles = await jsonFilesBelow(path.join(evidenceRoot, 'profile-locks', profile.id));
    const locks = await Promise.all(
      lockFiles.map((file) =>
        researchEnvelopeFrom<VendorProfileLock>(file, 'vendor-profile-lock', schemas),
      ),
    );
    const lock = locks.find(
      (candidate) =>
        candidate.data.profileContentHash === sha256(profile) &&
        candidate.data.evidenceSetContentHash === evidenceEnvelope.contentHash,
    );
    if (!lock) throw new Error(`No current vendor profile lock exists for ${profile.id}.`);
    schemas.assert(SchemaIds.vendorProfileLock, lock.data);
    results.set(profile.id, {
      profile,
      evidenceSet: evidenceEnvelope.data,
      sources: sourceResult.sources,
      lock: lock.data,
    });
  }
  return results;
}

async function promptAsset(repositoryRoot: string): Promise<PromptAsset> {
  return {
    id: 'narrative-realization',
    version: '2.0.0',
    content: await readFile(
      path.join(repositoryRoot, 'prompts', 'narrative-realization', 'v2.md'),
      'utf8',
    ),
  };
}

export async function composeGenerationApplication(
  repositoryRoot: string,
  configuration: ApplicationConfiguration,
  schemas: SchemaRegistry,
): Promise<GenerationApplication> {
  const outputRoot = path.resolve(repositoryRoot, configuration.output.rootDirectory);
  const languageModel =
    configuration.ai.provider === 'codex-cli'
      ? new CodexCliLanguageModelProvider(configuration.ai.codexCli)
      : new RecordedLanguageModelProvider();
  const languageModelToken = LanguageModelProvider as unknown as new (
    ...args: any[]
  ) => LanguageModelProvider;
  const artifactStoreToken = ArtifactStore as unknown as new (...args: any[]) => ArtifactStore;
  const pdfRenderToken = PdfRenderProvider as unknown as new (...args: any[]) => PdfRenderProvider;
  container.reset();
  container.registerInstance(languageModelToken, languageModel);
  container.registerInstance(artifactStoreToken, new FilesystemArtifactStore(outputRoot));
  container.registerInstance(
    pdfRenderToken,
    new PlaywrightPdfRenderProvider(configuration.rendering.timeoutMs),
  );

  const prompt = await promptAsset(repositoryRoot);
  const narratives = new NarrativeRealizer(
    container.resolve(languageModelToken),
    prompt,
    configuration.ai.codexCli.timeoutMs,
  );
  const vendorProfiles = new VendorProfileService(schemas);
  const industryDefinitions = JSON.parse(
    await readFile(
      path.join(repositoryRoot, 'catalogs', 'document-definitions', 'industry-expansion-v1.json'),
      'utf8',
    ),
  ) as IndustryDocumentDefinitionSet;
  return new GenerationApplication(
    new ScenarioCompiler(schemas),
    new DocumentComposer(narratives, industryDefinitions.definitions),
    new RunBundleExporter(
      container.resolve(artifactStoreToken),
      container.resolve(pdfRenderToken),
      new ImageArtifactService(
        new CanvasPdfRasterizeProvider(),
        new CanvasImageOverlayProvider(),
        new CanvasScannerSimulationProvider(),
        new ExplicitVrLittleEndianDicomProvider(),
        schemas,
        configuration.imageArtifacts,
      ),
      schemas,
      outputRoot,
    ),
    {
      pipelineVersion: GENERATION_PIPELINE_VERSION,
      application: generationConfigurationSnapshot(configuration),
      prompt: {
        id: prompt.id,
        version: prompt.version,
        contentHash: sha256(prompt.content),
      },
    },
    new StructuredExportService(schemas, configuration.structuredExport),
    vendorProfiles,
    await resolvedVendorProfiles(repositoryRoot, configuration, schemas),
  );
}

async function manifestAt(directory: string): Promise<ArtifactEnvelope<RunBundleManifest>> {
  return JSON.parse(
    await readFile(path.join(directory, 'manifest.json'), 'utf8'),
  ) as ArtifactEnvelope<RunBundleManifest>;
}

export async function validateBundle(
  directory: string,
  schemas: SchemaRegistry,
): Promise<RunBundleManifest> {
  const wrapped = await manifestAt(directory);
  schemas.assert(SchemaIds.artifactEnvelope, wrapped);
  schemas.assert(SchemaIds.runBundleManifest, wrapped.data);
  if (wrapped.contentHash !== sha256(wrapped.data)) {
    throw new Error('Run-bundle manifest envelope content hash does not match its data.');
  }
  const missing: string[] = [];
  const seenPaths = new Set<string>();
  let bundledProfileLock: VendorProfileLock | undefined;
  const bundledPresentations: VendorDocumentPresentation[] = [];
  const bundledCcdaDocuments: {
    readonly document: CcdaDocumentExport;
    readonly metadataRelativePath: string;
  }[] = [];
  const rawCcdaHashes = new Map<string, string>();
  const innerSchemaByType: Readonly<Record<string, string>> = {
    'case-ledger': SchemaIds.caseLedger,
    'compiled-scenario-plan': SchemaIds.compiledScenario,
    'correction-events': SchemaIds.corrections,
    'document-ast': SchemaIds.documentAst,
    'evidence-index': SchemaIds.evidenceIndex,
    'expected-qa-ledger': SchemaIds.expectedQa,
    'mistake-ledger': SchemaIds.mistakeLedger,
    'scenario-specification': SchemaIds.scenario,
    'fhir-r4-document-bundle': SchemaIds.fhirR4DocumentBundle,
    'ccda-document-export': SchemaIds.ccdaDocumentExport,
    'structured-export-set': SchemaIds.structuredExportSet,
    'structured-export-validation': SchemaIds.structuredExportValidation,
    'image-artifact-set': SchemaIds.imageArtifactSet,
    'image-artifact-validation': SchemaIds.imageArtifactValidation,
    'variant-record': SchemaIds.variantRecord,
    'vendor-conformance': SchemaIds.vendorConformanceReport,
    'vendor-document-presentation': SchemaIds.vendorDocumentPresentation,
    'vendor-profile-lock': SchemaIds.vendorProfileLock,
  };
  for (const artifact of wrapped.data.artifacts) {
    if (seenPaths.has(artifact.relativePath)) {
      throw new Error(`Bundle manifest contains duplicate artifact path ${artifact.relativePath}.`);
    }
    seenPaths.add(artifact.relativePath);
    const bundleRoot = path.resolve(directory);
    const target = path.resolve(bundleRoot, artifact.relativePath);
    if (!target.startsWith(`${bundleRoot}${path.sep}`)) {
      throw new Error(`Bundle artifact path escapes the bundle: ${artifact.relativePath}.`);
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(target);
    } catch {
      missing.push(artifact.relativePath);
      continue;
    }
    if (
      [
        'pdf',
        'ccda-xml',
        'page-image-png',
        'overlay-image-png',
        'degraded-image-jpeg',
        'image-only-pdf',
        'dicom',
      ].includes(artifact.artifactType)
    ) {
      const actualHash = createHash('sha256').update(bytes).digest('hex');
      if (actualHash !== artifact.contentHash) {
        throw new Error(
          `${artifact.artifactType} content hash mismatch: ${artifact.relativePath}.`,
        );
      }
      if (artifact.artifactType === 'ccda-xml') {
        rawCcdaHashes.set(artifact.relativePath, actualHash);
      }
      if (
        ['page-image-png', 'overlay-image-png'].includes(artifact.artifactType) &&
        !bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ) {
        throw new Error(`Invalid PNG signature: ${artifact.relativePath}.`);
      }
      if (
        artifact.artifactType === 'degraded-image-jpeg' &&
        (bytes[0] !== 0xff || bytes[1] !== 0xd8)
      ) {
        throw new Error(`Invalid JPEG signature: ${artifact.relativePath}.`);
      }
      if (
        artifact.artifactType === 'image-only-pdf' &&
        !bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))
      ) {
        throw new Error(`Invalid image-only PDF signature: ${artifact.relativePath}.`);
      }
      if (
        artifact.artifactType === 'dicom' &&
        bytes.subarray(128, 132).toString('ascii') !== 'DICM'
      ) {
        throw new Error(`Invalid DICOM Part 10 preamble: ${artifact.relativePath}.`);
      }
    } else {
      const nested = JSON.parse(bytes.toString('utf8')) as ArtifactEnvelope<unknown>;
      schemas.assert(SchemaIds.artifactEnvelope, nested);
      const innerSchema = innerSchemaByType[nested.artifactType];
      if (innerSchema) schemas.assert(innerSchema, nested.data);
      if (nested.artifactType === 'vendor-profile-lock') {
        bundledProfileLock = nested.data as VendorProfileLock;
      }
      if (nested.artifactType === 'vendor-document-presentation') {
        bundledPresentations.push(nested.data as VendorDocumentPresentation);
      }
      if (nested.artifactType === 'ccda-document-export') {
        bundledCcdaDocuments.push({
          document: nested.data as CcdaDocumentExport,
          metadataRelativePath: artifact.relativePath,
        });
      }
      if (nested.contentHash !== sha256(nested.data)) {
        throw new Error(`Artifact envelope content hash mismatch: ${artifact.relativePath}.`);
      }
      if (
        nested.artifactId !== artifact.artifactId ||
        nested.artifactType !== artifact.artifactType ||
        nested.contentHash !== artifact.contentHash
      ) {
        throw new Error(`Artifact manifest metadata mismatch: ${artifact.relativePath}.`);
      }
    }
  }
  if (missing.length) throw new Error(`Bundle is missing artifacts: ${missing.join(', ')}.`);
  for (const ccda of bundledCcdaDocuments) {
    const relativePath = ccdaXmlPathForMetadata(ccda.metadataRelativePath);
    if (rawCcdaHashes.get(relativePath) !== ccda.document.xmlContentHash) {
      throw new Error(`C-CDA XML does not match its metadata artifact: ${relativePath}.`);
    }
  }
  if (wrapped.data.presentationHash) {
    if (!bundledProfileLock || bundledPresentations.length === 0) {
      throw new Error('Bundle presentation hash lacks its profile lock or applied presentations.');
    }
    const actualPresentationHash = sha256({
      profileLock: bundledProfileLock,
      presentations: bundledPresentations,
    });
    if (actualPresentationHash !== wrapped.data.presentationHash) {
      throw new Error('Bundle presentation hash does not match its locked presentation artifacts.');
    }
  }
  if (!Object.values(wrapped.data.validation).every(Boolean)) {
    throw new Error('Bundle manifest contains failed validation gates.');
  }
  return wrapped.data;
}

export function ccdaXmlPathForMetadata(metadataRelativePath: string): string {
  if (
    !metadataRelativePath.startsWith('exports/ccda/') ||
    !metadataRelativePath.endsWith('.json')
  ) {
    throw new Error(`Invalid C-CDA metadata artifact path: ${metadataRelativePath}.`);
  }
  return `${metadataRelativePath.slice(0, -'.json'.length)}.xml`;
}

async function findBundle(outputRoot: string, runId: string): Promise<string> {
  const direct = path.resolve(runId);
  try {
    await readFile(path.join(direct, 'manifest.json'));
    return direct;
  } catch {
    const entries = await readdir(outputRoot, { recursive: true, withFileTypes: true });
    const match = entries.find((entry) => entry.isDirectory() && entry.name === runId);
    if (!match) throw new Error(`Run bundle not found: ${runId}`);
    return path.join(match.parentPath, match.name);
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(help);
    return;
  }
  const repositoryRoot = process.cwd();
  const schemas = await SchemaRegistry.load(repositoryRoot);
  const configuredProvider = option(args, 'ai-provider');
  if (
    configuredProvider &&
    configuredProvider !== 'recorded' &&
    configuredProvider !== 'codex-cli'
  ) {
    throw new Error(`Unsupported AI provider: ${configuredProvider}`);
  }
  const configuredOutput = option(args, 'output');
  let cliOverlay: Parameters<typeof loadConfiguration>[1] = {};
  if (configuredProvider === 'recorded' || configuredProvider === 'codex-cli') {
    cliOverlay = { ...cliOverlay, ai: { provider: configuredProvider } };
  }
  if (configuredOutput) {
    cliOverlay = { ...cliOverlay, output: { rootDirectory: configuredOutput } };
  }
  const configuration = await loadConfiguration(repositoryRoot, cliOverlay);
  const positionalArgs = args.filter((argument) => !argument.startsWith('--'));

  if (command === 'vendor:research') {
    if (!positionalArgs[0]) throw new Error('vendor:research requires a research-task file.');
    if (!args.includes('--enable-network-research')) {
      throw new Error('vendor:research requires the explicit --enable-network-research flag.');
    }
    const task = JSON.parse(
      await readFile(path.resolve(positionalArgs[0]), 'utf8'),
    ) as ResearchTask;
    schemas.assert(SchemaIds.researchTask, task);
    assertResearchTaskPolicy(task);
    const configuredDomains = new Set(configuration.research.allowedDomains);
    const unconfigured = task.allowedDomains.filter((domain) => !configuredDomains.has(domain));
    if (unconfigured.length) {
      throw new Error(
        `Research task domains are not enabled in app configuration: ${unconfigured.join(', ')}.`,
      );
    }
    const provider = new AllowlistedHttpResearchSourceProvider();
    const evidenceRoot = path.resolve(repositoryRoot, configuration.research.evidenceRootDirectory);
    const store = new FilesystemEvidenceStore(evidenceRoot);
    const sourceArtifacts: {
      readonly sourceId: string;
      readonly artifactId: string;
      readonly snapshotId: string;
    }[] = [];
    for (const sourceInput of task.sources) {
      const source = await provider.capture({
        source: sourceInput,
        allowedDomains: task.allowedDomains,
        retrievedAt: task.requestedAt,
        timeoutMs: configuration.research.timeoutMs,
        maximumBytes: configuration.research.maximumBytes,
      });
      schemas.assert(SchemaIds.researchSource, source);
      const wrapped = researchEnvelope(
        task,
        'research-source',
        source,
        sha256(configuration.research),
      );
      schemas.assert(SchemaIds.researchArtifactEnvelope, wrapped);
      await store.putJson(`sources/${source.sourceId}/${source.snapshot.snapshotId}.json`, wrapped);
      sourceArtifacts.push({
        sourceId: source.sourceId,
        artifactId: wrapped.artifactId,
        snapshotId: source.snapshot.snapshotId,
      });
      process.stdout.write(
        `Captured ${source.sourceId} -> ${source.snapshot.snapshotId} (${source.snapshot.byteLength} bytes).\n`,
      );
    }
    const index = researchEnvelope(
      task,
      'research-source-index',
      { schemaVersion: '1.0', taskId: task.taskId, sources: sourceArtifacts },
      sha256(configuration.research),
      sourceArtifacts.map((source) => source.artifactId),
    );
    schemas.assert(SchemaIds.researchArtifactEnvelope, index);
    await store.putJson(`task-results/${task.taskId}/source-index.json`, index);
    return;
  }

  if (command === 'vendor:validate' || command === 'vendor:lock') {
    if (!positionalArgs[0]) throw new Error(`${command} requires a vendor-profile file.`);
    const evidenceSetFile = option(args, 'evidence-set');
    if (!evidenceSetFile) throw new Error(`${command} requires --evidence-set=<file>.`);
    const profile = JSON.parse(
      await readFile(path.resolve(positionalArgs[0]), 'utf8'),
    ) as VendorProfile;
    const evidenceEnvelope = await researchEnvelopeFrom<ProfileEvidenceSet>(
      evidenceSetFile,
      'profile-evidence-set',
      schemas,
    );
    schemas.assert(SchemaIds.profileEvidenceSet, evidenceEnvelope.data);
    const evidenceRoot = path.resolve(repositoryRoot, configuration.research.evidenceRootDirectory);
    const sourceResult = await sourcesForEvidenceSet(evidenceRoot, evidenceEnvelope.data, schemas);
    const service = new VendorProfileService(schemas);
    service.validate(profile, evidenceEnvelope.data, sourceResult.sources);
    const lock = service.lock(
      profile,
      evidenceEnvelope.data,
      sourceResult.sources,
      evidenceEnvelope.createdAt,
    );
    schemas.assert(SchemaIds.vendorProfileLock, lock);
    if (command === 'vendor:lock') {
      const task = await researchTaskById(evidenceRoot, evidenceEnvelope.scope.researchTaskId);
      const wrappedLock = researchEnvelope(
        task,
        'vendor-profile-lock',
        lock,
        sha256(configuration.research),
        [evidenceEnvelope.artifactId, ...sourceResult.artifactIds],
      );
      schemas.assert(SchemaIds.researchArtifactEnvelope, wrappedLock);
      await new FilesystemEvidenceStore(evidenceRoot).putJson(
        `profile-locks/${profile.id}/${lock.lockId}.json`,
        wrappedLock,
      );
      process.stdout.write(`Locked ${profile.id}@${profile.version} as ${lock.lockId}.\n`);
    } else {
      process.stdout.write(
        `Valid ${profile.fidelityLevel} profile ${profile.id}@${profile.version}; ${profile.properties.length} properties are evidence-linked or explicitly unknown.\n`,
      );
    }
    return;
  }

  if (
    command === 'industry:validate' ||
    command === 'industry:coverage' ||
    command === 'industry:render'
  ) {
    const taxonomy = JSON.parse(
      await readFile(
        path.join(repositoryRoot, 'catalogs/document-definitions/industry-taxonomy-v1.json'),
        'utf8',
      ),
    ) as IndustryDocumentTaxonomy;
    const definitionSet = JSON.parse(
      await readFile(
        path.join(repositoryRoot, 'catalogs/document-definitions/industry-expansion-v1.json'),
        'utf8',
      ),
    ) as IndustryDocumentDefinitionSet;
    const fixturePlan = JSON.parse(
      await readFile(
        path.join(repositoryRoot, 'fixtures/documents/industry/industry-fixtures-v1.json'),
        'utf8',
      ),
    ) as IndustryDocumentFixturePlan;
    schemas.assert(SchemaIds.documentTaxonomy, taxonomy);
    schemas.assert(SchemaIds.industryDocumentDefinitionSet, definitionSet);
    schemas.assert(SchemaIds.industryDocumentFixturePlan, fixturePlan);
    assertIndustryCatalogIntegrity(taxonomy, definitionSet, fixturePlan);
    const definitionsByType = new Map(
      definitionSet.definitions.map((definition) => [definition.documentType, definition]),
    );
    const materialized = materializeIndustryFixtures(definitionSet, fixturePlan);
    for (const fixture of materialized) {
      schemas.assert(SchemaIds.documentAst, fixture.document);
      const definition = definitionsByType.get(fixture.document.documentType);
      if (!definition) throw new Error(`Missing definition for ${fixture.document.documentType}.`);
      const validation = validateIndustryDocument(definition, fixture.document);
      const actualCodes = validation.errors.map((error) => error.code);
      if (
        validation.valid !== fixture.expectedValid ||
        JSON.stringify(actualCodes) !== JSON.stringify(fixture.expectedErrorCodes)
      ) {
        throw new Error(
          `Fixture ${fixture.fixtureId} expected ${fixture.expectedErrorCodes.join(', ') || 'valid'} but received ${actualCodes.join(', ') || 'valid'}.`,
        );
      }
    }
    if (command === 'industry:validate') {
      process.stdout.write(
        `Valid Phase 4 industry catalog: ${definitionSet.definitions.length} document types and ${materialized.length} controlled fixtures across six priorities.\n`,
      );
      return;
    }
    if (command === 'industry:render') {
      const outputDirectory = path.resolve(
        repositoryRoot,
        option(args, 'output') ?? path.join('output', 'pdf', 'industry-phase4'),
      );
      await mkdir(outputDirectory, { recursive: true });
      const renderer = new PlaywrightPdfRenderProvider(configuration.rendering.timeoutMs);
      const renderHealth = await renderer.healthCheck();
      if (!renderHealth.healthy) throw new Error(renderHealth.detail);
      const rendered = [];
      for (const fixture of materialized.filter((candidate) => candidate.caseType === 'positive')) {
        const result = await renderer.render({
          document: fixture.document,
          outputPath: path.join(outputDirectory, `${fixture.document.documentType}.pdf`),
        });
        rendered.push({
          fixtureId: fixture.fixtureId,
          documentType: fixture.document.documentType,
          relativePath: `${fixture.document.documentType}.pdf`,
          contentHash: result.contentHash,
          pageCount: result.pageCount,
          requiredLabelsPresent: result.requiredLabelsPresent,
          layoutWithinBounds: result.layoutWithinBounds,
        });
      }
      const renderManifest = {
        schemaVersion: '1.0',
        fixtureSetId: fixturePlan.fixtureSetId,
        synthetic: true as const,
        watermark: 'SYNTHETIC - NOT FOR CLINICAL USE' as const,
        documents: rendered,
      };
      const wrappedManifest: ArtifactEnvelope<typeof renderManifest> = {
        schemaVersion: '1.0',
        artifactId: syntheticId('industry-render-manifest', renderManifest),
        artifactType: 'industry-render-manifest',
        createdAt: '2026-07-16T00:00:00.000Z',
        contentHash: sha256(renderManifest),
        producer: 'synthetic-emr-factory',
        producerVersion: '0.4.0',
        sourceArtifactIds: [syntheticId('fixture-source', fixturePlan.fixtureSetId)],
        configurationHash: sha256(configuration),
        scenarioId: 'industry-catalog',
        generationSeed: 0,
        catalogReleaseIds: ['catalog-industry-1.0.0'],
        dataClassification: 'synthetic',
        data: renderManifest,
      };
      schemas.assert(SchemaIds.artifactEnvelope, wrappedManifest);
      await writeFile(
        path.join(outputDirectory, 'manifest.json'),
        `${JSON.stringify(wrappedManifest, null, 2)}\n`,
      );
      process.stdout.write(
        `Rendered ${rendered.length} Phase 4 industry fixtures to ${outputDirectory}.\n`,
      );
      return;
    }
    const matrix = buildIndustryCoverageMatrix(taxonomy, definitionSet, fixturePlan);
    schemas.assert(SchemaIds.industryCoverageMatrix, matrix);
    const outputDirectory = path.resolve(
      repositoryRoot,
      option(args, 'output') ?? path.join(configuration.output.rootDirectory, 'industry-coverage'),
    );
    await mkdir(outputDirectory, { recursive: true });
    const wrappedMatrix: ArtifactEnvelope<typeof matrix> = {
      schemaVersion: '1.0',
      artifactId: matrix.matrixId,
      artifactType: 'industry-coverage-matrix',
      createdAt: '2026-07-16T00:00:00.000Z',
      contentHash: sha256(matrix),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.4.0',
      sourceArtifactIds: [
        syntheticId('catalog-source', taxonomy.id),
        syntheticId('catalog-source', definitionSet.id),
        syntheticId('fixture-source', fixturePlan.fixtureSetId),
      ],
      configurationHash: sha256(configuration),
      scenarioId: 'industry-catalog',
      generationSeed: 0,
      catalogReleaseIds: ['catalog-industry-1.0.0'],
      dataClassification: 'synthetic',
      data: matrix,
    };
    schemas.assert(SchemaIds.artifactEnvelope, wrappedMatrix);
    await writeFile(
      path.join(outputDirectory, 'industry-coverage.json'),
      `${JSON.stringify(wrappedMatrix, null, 2)}\n`,
    );
    await writeFile(
      path.join(outputDirectory, 'industry-coverage.md'),
      industryCoverageMarkdown(matrix),
    );
    process.stdout.write(
      `Industry coverage written to ${outputDirectory}; ${matrix.axes.documentTypes.length} document types, ${matrix.axes.documentFamilies.length} represented families, ${matrix.gaps.length} explicit gaps.\n`,
    );
    return;
  }

  if (command === 'campaign:validate' || command === 'coverage') {
    const scenarioDirectory = positionalArgs[0] ?? path.join('fixtures', 'cases');
    const scenarios = await scenariosFromDirectory(scenarioDirectory);
    const compiler = new ScenarioCompiler(schemas);
    for (const scenario of scenarios) compiler.compile(scenario);
    const availableProfiles = [
      ...(await resolvedVendorProfiles(repositoryRoot, configuration, schemas)).values(),
    ].map((resolved) => resolved.profile);
    const report = buildCoverageReport(scenarios, availableProfiles);
    if (command === 'coverage') {
      const coverageDirectory = path.resolve(
        repositoryRoot,
        configuration.output.rootDirectory,
        'coverage',
      );
      await mkdir(coverageDirectory, { recursive: true });
      schemas.assert(SchemaIds.coverageReport, report);
      const createdAt = `${scenarios
        .map((scenario) => scenario.episode.startDate)
        .sort()
        .at(-1)}T00:00:00.000Z`;
      const wrappedCoverage: ArtifactEnvelope<typeof report> = {
        schemaVersion: '1.0',
        artifactId: report.reportId,
        artifactType: 'coverage-report',
        createdAt,
        contentHash: sha256(report),
        producer: 'synthetic-emr-factory',
        producerVersion: '0.2.0',
        sourceArtifactIds: scenarios.map((scenario) =>
          syntheticId('scenario-source', scenario.scenarioId),
        ),
        configurationHash: sha256(configuration),
        scenarioId: 'campaign',
        generationSeed: 0,
        catalogReleaseIds: ['catalog-post-acute-2.0.0'],
        dataClassification: 'synthetic',
        data: report,
      };
      schemas.assert(SchemaIds.artifactEnvelope, wrappedCoverage);
      await writeFile(
        path.join(coverageDirectory, 'coverage.json'),
        `${JSON.stringify(wrappedCoverage, null, 2)}\n`,
      );
      await writeFile(path.join(coverageDirectory, 'coverage.md'), coverageMarkdown(report));
      process.stdout.write(
        `Coverage report written to ${coverageDirectory}; ${report.scenarioCount} scenarios, ${report.axes.documentTypes.length} document types, ${report.axes.ruleIds.length} rule families, ${report.gaps.length} explicit gaps.\n`,
      );
    } else {
      process.stdout.write(
        `Valid campaign: ${report.scenarioCount} scenarios across ${report.axes.programs.join(', ')} with ${report.axes.ruleIds.length} rule families.\n`,
      );
    }
    return;
  }

  if (command === 'campaign:generate') {
    const scenarioDirectory = positionalArgs[0] ?? path.join('fixtures', 'cases');
    const requestedProgram = option(args, 'program');
    if (requestedProgram && !['home-health', 'hospice'].includes(requestedProgram)) {
      throw new Error(`Unsupported campaign program: ${requestedProgram}`);
    }
    const scenarios = (await scenariosFromDirectory(scenarioDirectory)).filter(
      (scenario) => !requestedProgram || scenario.episode.program === requestedProgram,
    );
    const renderer = new PlaywrightPdfRenderProvider(configuration.rendering.timeoutMs);
    const renderHealth = await renderer.healthCheck();
    if (!renderHealth.healthy) throw new Error(renderHealth.detail);
    const application = await composeGenerationApplication(repositoryRoot, configuration, schemas);
    for (const scenario of scenarios) {
      const results = await application.generate(scenario);
      process.stdout.write(`${scenario.scenarioId}: ${results.length} bundles completed.\n`);
    }
    return;
  }

  if (command === 'scenario:validate') {
    if (!args[0]) throw new Error('scenario:validate requires a scenario file.');
    const scenario = await scenarioFrom(args[0]);
    const plan = new ScenarioCompiler(schemas).compile(scenario);
    process.stdout.write(
      `Valid scenario ${plan.scenario.scenarioId}; ${plan.variants.length} variants and ${plan.documentObligations.length} document obligations.\n`,
    );
    return;
  }

  if (command === 'generate') {
    if (!args[0]) throw new Error('generate requires a scenario file.');
    const renderer = new PlaywrightPdfRenderProvider(configuration.rendering.timeoutMs);
    const renderHealth = await renderer.healthCheck();
    if (!renderHealth.healthy) throw new Error(renderHealth.detail);
    const application = await composeGenerationApplication(repositoryRoot, configuration, schemas);
    const results = await application.generate(await scenarioFrom(args[0]));
    for (const result of results) {
      process.stdout.write(
        `${result.manifest.variant}: ${path.join(configuration.output.rootDirectory, result.relativeDirectory)}\n`,
      );
    }
    return;
  }

  if (command === 'provider:health') {
    const requested = args[0] ?? configuration.ai.provider;
    const provider =
      requested === 'codex-cli'
        ? new CodexCliLanguageModelProvider(configuration.ai.codexCli)
        : new RecordedLanguageModelProvider();
    const result = await provider.healthCheck();
    process.stdout.write(`${result.healthy ? 'healthy' : 'unhealthy'}: ${result.detail}\n`);
    if (!result.healthy) process.exitCode = 1;
    return;
  }

  if (command === 'catalog:lint') {
    const catalogs = await readdir(path.join(repositoryRoot, 'catalogs'), { recursive: true });
    process.stdout.write(
      `Catalog tree is readable (${catalogs.length} entries); repository schema verification performs strict linting.\n`,
    );
    return;
  }

  if (['validate', 'inspect', 'resume'].includes(command)) {
    if (!args[0]) throw new Error(`${command} requires a run ID or bundle directory.`);
    const outputRoot = path.resolve(repositoryRoot, configuration.output.rootDirectory);
    const bundle = await findBundle(outputRoot, args[0]);
    const manifest = await validateBundle(bundle, schemas);
    process.stdout.write(
      `${command === 'resume' ? 'Run is already complete and idempotently resumable' : 'Valid run bundle'}: ${manifest.runId} (${manifest.variant}) ${manifest.semanticHash}\n`,
    );
    if (command === 'inspect')
      process.stdout.write(await readFile(path.join(bundle, 'run-summary.md'), 'utf8'));
    return;
  }

  if (command === 'compare') {
    if (!args[0] || !args[1]) throw new Error('compare requires two bundle directories.');
    const left = await validateBundle(path.resolve(args[0]), schemas);
    const right = await validateBundle(path.resolve(args[1]), schemas);
    process.stdout.write(
      `${left.runId} (${left.variant}) vs ${right.runId} (${right.variant}): semantic hashes ${left.semanticHash === right.semanticHash ? 'match' : 'differ'}.\n`,
    );
    return;
  }

  throw new Error(`Unknown command: ${command}\n\n${help}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
