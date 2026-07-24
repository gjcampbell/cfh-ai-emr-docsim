import type {
  ProfileEvidenceSet,
  ResearchSource,
  ScenarioSpecification,
  TargetedVariantRequest,
  VendorConformanceReport,
  VendorProfile,
  VendorProfileLock,
} from '@synthetic-emr/contracts';
import { DocumentComposer } from '@synthetic-emr/document-composition';
import { sha256 } from '@synthetic-emr/domain-kernel';
import { RunBundleExporter, type BundleExportResult } from '@synthetic-emr/evaluation';
import { composeExpectedQa, materializeVariant } from '@synthetic-emr/mistakes';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { materializeControlledCase } from '@synthetic-emr/simulation';
import { StructuredExportService } from '@synthetic-emr/structured-export';
import { VendorProfileService } from '@synthetic-emr/vendor-profiles';

export interface ResolvedVendorProfile {
  readonly profile: VendorProfile;
  readonly evidenceSet: ProfileEvidenceSet;
  readonly sources: readonly ResearchSource[];
  readonly lock: VendorProfileLock;
}

export function assertProfileGenerationEligible(
  profile: VendorProfile,
  program: ScenarioSpecification['episode']['program'],
): void {
  const evidenceBackedPreview =
    profile.fidelityLevel === 'vendor-inspired' &&
    (profile.publicationStatus === 'candidate-public-evidence' ||
      profile.publicationStatus === 'candidate-authorized-evidence') &&
    profile.allowedUse === 'synthetic-test-artifacts-only';
  if (
    profile.publicationStatus !== 'published-generic' &&
    profile.publicationStatus !== 'published' &&
    !evidenceBackedPreview
  ) {
    throw new Error(
      `Vendor profile ${profile.id} is not eligible for synthetic generation or evidence-backed preview.`,
    );
  }
  if (!profile.careSettings.includes(program)) {
    throw new Error(`Vendor profile ${profile.id} does not support ${program}.`);
  }
}

export class GenerationApplication {
  public constructor(
    private readonly compiler: ScenarioCompiler,
    private readonly documents: DocumentComposer,
    private readonly bundles: RunBundleExporter,
    private readonly configuration: unknown,
    private readonly structuredExports: StructuredExportService,
    private readonly vendorProfiles: VendorProfileService,
    private readonly resolvedProfiles: ReadonlyMap<string, ResolvedVendorProfile>,
  ) {}

  validate(scenario: unknown): ReturnType<ScenarioCompiler['compile']> {
    return this.compiler.compile(scenario);
  }

  async generate(
    scenario: ScenarioSpecification,
    targetedVariantRequest?: TargetedVariantRequest,
  ): Promise<readonly BundleExportResult[]> {
    const plan = this.compiler.compile(scenario);
    const resolvedProfile = this.resolvedProfiles.get(plan.catalogLock.vendorProfileId);
    if (!resolvedProfile) {
      throw new Error(`Vendor profile was not resolved: ${plan.catalogLock.vendorProfileId}.`);
    }
    this.vendorProfiles.validate(
      resolvedProfile.profile,
      resolvedProfile.evidenceSet,
      resolvedProfile.sources,
    );
    assertProfileGenerationEligible(resolvedProfile.profile, plan.scenario.episode.program);
    const ledger = materializeControlledCase(plan);
    const results: BundleExportResult[] = [];
    const variants = targetedVariantRequest ? [targetedVariantRequest.variantId] : plan.variants;
    for (const variant of variants) {
      const targetRuleIds = targetedVariantRequest?.targetRuleIds ?? [];
      const record = materializeVariant(
        ledger,
        variant,
        plan.scenario.mistakes,
        plan.documentObligations,
        targetRuleIds,
      );
      const documents = await this.documents.compose(plan, ledger, record, variant);
      const qa = composeExpectedQa(
        ledger,
        record,
        variant,
        plan.documentObligations,
        plan.scenario.mistakes,
        targetRuleIds,
      );
      const presentations = documents.map((document) =>
        this.vendorProfiles.presentationFor(
          resolvedProfile.profile,
          resolvedProfile.evidenceSet,
          resolvedProfile.sources,
          resolvedProfile.lock,
          document,
        ),
      );
      const reports = documents.map((document, index) =>
        this.vendorProfiles.conformance(
          resolvedProfile.profile,
          resolvedProfile.evidenceSet,
          resolvedProfile.sources,
          resolvedProfile.lock,
          document,
          presentations[index]!,
        ),
      );
      const vendorConformance: VendorConformanceReport = {
        schemaVersion: '1.0',
        profileId: resolvedProfile.profile.id,
        profileVersion: resolvedProfile.profile.version,
        profileLockId: resolvedProfile.lock.lockId,
        evidenceCoverageValid: reports.every((report) => report.evidenceCoverageValid),
        propertyEvidenceValid: reports.every((report) => report.propertyEvidenceValid),
        legalFidelityValid: reports.every((report) => report.legalFidelityValid),
        layoutTokensConstrained: reports.every((report) => report.layoutTokensConstrained),
        clinicalSemanticsPreserved: reports.every((report) => report.clinicalSemanticsPreserved),
        unknownPropertiesUseGenericFallback: reports.every(
          (report) => report.unknownPropertiesUseGenericFallback,
        ),
        errors: reports.flatMap((report, index) =>
          report.errors.map((error) => `${documents[index]!.documentId}: ${error}`),
        ),
      };
      const structuredExports = this.structuredExports.project({
        ledger,
        record,
        documents,
        generatedAt: plan.compiledAt,
      });
      results.push(
        await this.bundles.export({
          plan,
          ledger,
          record,
          documents,
          qa,
          presentations,
          vendorProfileLock: resolvedProfile.lock,
          evidenceIndex: this.vendorProfiles.evidenceIndex(
            resolvedProfile.evidenceSet,
            resolvedProfile.sources,
          ),
          vendorConformance,
          structuredExports,
          variant,
          ...(targetedVariantRequest ? { targetedVariantRequest } : {}),
          configurationHash: sha256(this.configuration),
        }),
      );
    }
    return results;
  }
}
