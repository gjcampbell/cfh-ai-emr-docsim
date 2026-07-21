import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import { FilesystemArtifactStore } from '@synthetic-emr/artifact-store-filesystem';
import { loadConfiguration } from '@synthetic-emr/configuration';
import type {
  ArtifactEnvelope,
  ExpectedQaLedger,
  ScenarioSpecification,
  TargetedVariantRequest,
} from '@synthetic-emr/contracts';
import { DocumentComposer, NarrativeRealizer } from '@synthetic-emr/document-composition';
import { RunBundleExporter } from '@synthetic-emr/evaluation';
import { ExplicitVrLittleEndianDicomProvider } from '@synthetic-emr/export-dicom';
import { GenerationApplication } from '@synthetic-emr/generation';
import { ImageArtifactService } from '@synthetic-emr/image-artifacts';
import { CanvasImageOverlayProvider } from '@synthetic-emr/image-overlay-canvas';
import {
  PdfRenderProvider,
  type PdfRenderRequest,
  type PdfRenderResult,
} from '@synthetic-emr/provider-contracts';
import { PlaywrightPdfRenderProvider } from '@synthetic-emr/render-playwright';
import { CanvasPdfRasterizeProvider } from '@synthetic-emr/rasterize-canvas';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { CanvasScannerSimulationProvider } from '@synthetic-emr/scanner-simulation-canvas';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { StructuredExportService } from '@synthetic-emr/structured-export';
import { VendorProfileService } from '@synthetic-emr/vendor-profiles';

import { resolvedVendorProfiles, validateBundle } from './main.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

class FailingPdfRenderProvider extends PdfRenderProvider {
  override async render(_request: PdfRenderRequest): Promise<PdfRenderResult> {
    throw new Error('Controlled renderer failure.');
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: false, detail: 'Controlled renderer failure.' };
  }
}

describe('first vertical slice', () => {
  it('generates an immutable base and an explicitly requested targeted variant offline', async () => {
    const outputRoot = path.join(repositoryRoot, 'tmp', 'integration-runs');
    await rm(outputRoot, { recursive: true, force: true });
    try {
      const schemas = await SchemaRegistry.load(repositoryRoot);
      const configuration = await loadConfiguration(repositoryRoot);
      const profileService = new VendorProfileService(schemas);
      const profiles = await resolvedVendorProfiles(repositoryRoot, configuration, schemas);
      const scenario = parseYaml(
        await readFile(path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure.yaml'), 'utf8'),
      ) as ScenarioSpecification;
      const prompt = await readFile(
        path.join(repositoryRoot, 'prompts/narrative-realization/v2.md'),
        'utf8',
      );
      const application = new GenerationApplication(
        new ScenarioCompiler(schemas),
        new DocumentComposer(
          new NarrativeRealizer(
            new RecordedLanguageModelProvider(),
            { id: 'narrative-realization', version: '2.0.0', content: prompt },
            30_000,
          ),
        ),
        new RunBundleExporter(
          new FilesystemArtifactStore(outputRoot),
          new PlaywrightPdfRenderProvider(30_000),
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
        { profile: 'integration-test', networkPolicy: 'offline' },
        new StructuredExportService(schemas, configuration.structuredExport),
        profileService,
        profiles,
      );

      const first = await application.generate(scenario);
      const second = await application.generate(scenario);
      expect(first).toHaveLength(1);
      expect(first[0]?.manifest.variant).toBe('base');
      expect(second.map((result) => result.manifest)).toEqual(
        first.map((result) => result.manifest),
      );
      expect(second.map((result) => result.manifest.semanticHash)).toEqual(
        first.map((result) => result.manifest.semanticHash),
      );
      expect(
        first.every(
          (result) =>
            result.manifest.artifacts.filter((artifact) => artifact.artifactType === 'pdf')
              .length === 4,
        ),
      ).toBe(true);
      expect(
        first.every((result) => {
          const count = (artifactType: string) =>
            result.manifest.artifacts.filter((artifact) => artifact.artifactType === artifactType)
              .length;
          return (
            count('page-image-png') >= 4 &&
            count('overlay-image-png') === count('page-image-png') &&
            count('degraded-image-jpeg') === count('page-image-png') &&
            count('image-only-pdf') === 4 &&
            count('dicom') === 1 &&
            count('image-artifact-set') === 1 &&
            count('image-artifact-validation') === 1
          );
        }),
      ).toBe(true);
      expect(
        first.every(
          (result) =>
            result.manifest.artifacts.filter(
              (artifact) => artifact.artifactType === 'fhir-r4-document-bundle',
            ).length === 4 &&
            result.manifest.artifacts.filter((artifact) => artifact.artifactType === 'ccda-xml')
              .length === 2,
        ),
      ).toBe(true);
      expect(
        first.every((result) => Object.values(result.manifest.validation).every(Boolean)),
      ).toBe(true);
      for (const result of first) {
        const artifactsById = new Map(
          result.manifest.artifacts.map((artifact) => [artifact.artifactId, artifact]),
        );
        for (const stage of result.manifest.stages) {
          expect(stage.inputArtifacts.length, `${stage.stageType} inputs`).toBeGreaterThan(0);
          expect(stage.outputArtifacts.length, `${stage.stageType} outputs`).toBeGreaterThan(0);
          for (const reference of [...stage.inputArtifacts, ...stage.outputArtifacts]) {
            expect(artifactsById.get(reference.artifactId)?.contentHash).toBe(
              reference.contentHash,
            );
          }
        }
        const profileStage = result.manifest.stages.find(
          (stage) => stage.stageType === 'vendor-profile-apply',
        );
        expect(profileStage).toBeDefined();
        const profileInputTypes = profileStage!.inputArtifacts.map(
          (reference) => artifactsById.get(reference.artifactId)?.artifactType,
        );
        expect(new Set(profileInputTypes)).toEqual(
          new Set(['document-ast', 'vendor-profile-lock', 'evidence-index']),
        );
        const profileOutputTypes = profileStage!.outputArtifacts.map(
          (reference) => artifactsById.get(reference.artifactId)?.artifactType,
        );
        expect(new Set(profileOutputTypes)).toEqual(
          new Set(['vendor-document-presentation', 'vendor-conformance']),
        );
        const structuredStage = result.manifest.stages.find(
          (stage) => stage.stageType === 'structured-export-project',
        );
        expect(structuredStage).toBeDefined();
        expect(
          new Set(
            structuredStage!.outputArtifacts.map(
              (reference) => artifactsById.get(reference.artifactId)?.artifactType,
            ),
          ),
        ).toEqual(
          new Set([
            'fhir-r4-document-bundle',
            'ccda-document-export',
            'ccda-xml',
            'structured-export-set',
          ]),
        );
        expect(result.manifest.validation).toMatchObject({
          structuredExportValid: true,
          structuredCrossSurfaceValid: true,
          proprietaryExportAuthorizationGated: true,
          imageArtifactsValid: true,
          imageFailureDomainValid: true,
        });
      }

      const base = first[0];
      expect(base).toBeDefined();
      const readQa = async (relativeDirectory: string): Promise<ExpectedQaLedger> => {
        const wrapped = JSON.parse(
          await readFile(
            path.join(outputRoot, relativeDirectory, 'expected/qa-findings.json'),
            'utf8',
          ),
        ) as ArtifactEnvelope<ExpectedQaLedger>;
        return wrapped.data;
      };
      expect(
        (await readQa(base!.relativeDirectory)).findings.every(
          (finding) => finding.disposition === 'no-finding',
        ),
      ).toBe(true);

      const targetedRequest: TargetedVariantRequest = {
        schemaVersion: '1.0',
        variantId: 'targeted-medication-omission-a1b2c3d4e5f6',
        kind: 'targeted-failure',
        name: 'Medication omission',
        explanation: 'Omits medication reconciliation while preserving every other base fact.',
        baseGenerationRunRecordId: 'syn-generation-run-record-integration-base',
        baseRunId: base!.manifest.runId,
        targetRuleIds: ['MED-001'],
        requestedBy: 'syn-user-integration-test',
        requestedAt: '2025-01-01T00:00:00.000Z',
        immutable: true,
      };
      const targeted = await application.generate(scenario, targetedRequest);
      expect(targeted).toHaveLength(1);
      expect(targeted[0]?.manifest.targetedVariantRequest).toEqual(targetedRequest);
      const targetedFindings = await readQa(targeted[0]!.relativeDirectory);
      expect(
        targetedFindings.findings.filter((finding) => finding.disposition === 'finding'),
      ).toHaveLength(1);
      expect(
        targetedFindings.findings.find((finding) => finding.disposition === 'finding')?.ruleId,
      ).toBe('MED-001');
      expect(
        targetedFindings.findings
          .filter((finding) => finding.ruleId !== 'MED-001')
          .every((finding) => finding.disposition === 'no-finding'),
      ).toBe(true);

      const baseDirectory = path.join(outputRoot, base!.relativeDirectory);
      const manifestPath = path.join(baseDirectory, 'manifest.json');
      const validManifestBeforeFailure = await readFile(manifestPath, 'utf8');
      const failingApplication = new GenerationApplication(
        new ScenarioCompiler(schemas),
        new DocumentComposer(
          new NarrativeRealizer(
            new RecordedLanguageModelProvider(),
            { id: 'narrative-realization', version: '2.0.0', content: prompt },
            30_000,
          ),
        ),
        new RunBundleExporter(
          new FilesystemArtifactStore(outputRoot),
          new FailingPdfRenderProvider(),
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
        { profile: 'integration-test', networkPolicy: 'offline' },
        new StructuredExportService(schemas, configuration.structuredExport),
        profileService,
        profiles,
      );
      await expect(failingApplication.generate(scenario)).rejects.toThrow(
        'Controlled renderer failure',
      );
      expect(await readFile(manifestPath, 'utf8')).toBe(validManifestBeforeFailure);
      await expect(validateBundle(baseDirectory, schemas)).resolves.toMatchObject({
        variant: 'base',
      });

      const qaPath = path.join(baseDirectory, 'expected/qa-findings.json');
      const originalQa = await readFile(qaPath, 'utf8');
      const tamperedQa = JSON.parse(originalQa) as ArtifactEnvelope<ExpectedQaLedger>;
      const firstFinding = tamperedQa.data.findings[0];
      if (!firstFinding) throw new Error('Base QA fixture has no entries.');
      const alteredQa = {
        ...tamperedQa,
        data: {
          ...tamperedQa.data,
          findings: [
            { ...firstFinding, summary: `${firstFinding.summary} tampered` },
            ...tamperedQa.data.findings.slice(1),
          ],
        },
      };
      await writeFile(qaPath, JSON.stringify(alteredQa, null, 2), 'utf8');
      await expect(validateBundle(baseDirectory, schemas)).rejects.toThrow('content hash mismatch');
      await writeFile(qaPath, originalQa, 'utf8');

      const ccdaPath = path.join(baseDirectory, 'exports/ccda/plan-of-care.xml');
      const originalCcda = await readFile(ccdaPath, 'utf8');
      await writeFile(ccdaPath, `${originalCcda} `, 'utf8');
      await expect(validateBundle(baseDirectory, schemas)).rejects.toThrow(
        'ccda-xml content hash mismatch',
      );
      await writeFile(ccdaPath, originalCcda, 'utf8');

      const degradedPath = path.join(baseDirectory, 'images/degraded/plan-of-care/page-001.jpg');
      const originalDegraded = await readFile(degradedPath);
      const tamperedDegraded = Buffer.from(originalDegraded);
      tamperedDegraded[tamperedDegraded.length - 3] =
        (tamperedDegraded[tamperedDegraded.length - 3] ?? 0) ^ 0xff;
      await writeFile(degradedPath, tamperedDegraded);
      await expect(validateBundle(baseDirectory, schemas)).rejects.toThrow(
        'degraded-image-jpeg content hash mismatch',
      );
    } finally {
      await rm(outputRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
