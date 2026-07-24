import type {
  DocumentAst,
  EvidenceIndex,
  JsonValue,
  PresentationLayoutPattern,
  ProfileEvidenceSet,
  ResearchSource,
  VendorConformanceReport,
  VendorDocumentPresentation,
  VendorProfile,
  VendorProfileLock,
} from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import { assertEvidenceSet } from '@synthetic-emr/research-evidence';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

const requiredPropertyPaths = [
  '/exports/structuredMappings',
  '/presentation/accentColor',
  '/presentation/eyebrow',
  '/presentation/logo',
  '/presentation/patientBannerFieldOrder',
  '/presentation/patientBannerLabels',
  '/presentation/sectionOrder/rn-visit-note',
  '/workflow/navigationGroups',
  '/workflow/statusVocabulary',
] as const;

const supportedPropertyPaths = [...requiredPropertyPaths, '/presentation/layoutPattern'] as const;

const bannerKeys = [
  'patientId',
  'episodeId',
  'documentId',
  'status',
  'authoredAt',
  'signedAt',
] as const;

const genericPresentation = {
  eyebrow: 'Generic Post-Acute Record',
  patientBannerFieldOrder: [...bannerKeys],
  patientBannerLabels: {
    patientId: 'Patient token',
    episodeId: 'Episode token',
    documentId: 'Document ID',
    status: 'Status',
    authoredAt: 'Authored',
    signedAt: 'Signed',
  },
  accentColor: '#1e5b74',
} as const;

const syntheticPreviewDisclosure =
  'Synthetic preview theme for visual differentiation; not evidence of vendor appearance.';

function previewDisclosure(profile: VendorProfile): string {
  if (profile.syntheticPreviewTheme === 'generic-clinical') {
    return 'Generic controlled presentation.';
  }
  if (profile.syntheticPreviewTheme === 'synthetic-dense-form') {
    return 'Evidence-informed synthetic preview; not vendor-compatible or pixel-accurate.';
  }
  return syntheticPreviewDisclosure;
}

function mapping(profile: VendorProfile, propertyPath: string) {
  return profile.properties.find((property) => property.propertyPath === propertyPath);
}

function evidencedValue(profile: VendorProfile, propertyPath: string): JsonValue | undefined {
  const property = mapping(profile, propertyPath);
  return property?.status === 'evidenced' ? property.value : undefined;
}

function strings(value: JsonValue | undefined, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${label} must be a string array.`);
  }
  return [...value] as string[];
}

function stringRecord(
  value: JsonValue | undefined,
  label: string,
): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (value === null || Array.isArray(value) || typeof value !== 'object') {
    throw new Error(`${label} must be an object.`);
  }
  const entries = Object.entries(value);
  if (entries.some(([, item]) => typeof item !== 'string')) {
    throw new Error(`${label} values must be strings.`);
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

function layoutPattern(value: JsonValue | undefined): PresentationLayoutPattern | undefined {
  if (value === undefined) return undefined;
  if (value === 'standard-clinical' || value === 'dense-monochrome-form') return value;
  throw new Error('Layout pattern must be one constrained presentation token.');
}

export class VendorProfileService {
  public constructor(private readonly schemas: SchemaRegistry) {}

  validate(
    profile: VendorProfile,
    evidenceSet: ProfileEvidenceSet,
    sources: readonly ResearchSource[],
  ): void {
    this.schemas.assert(SchemaIds.catalogEntry, profile);
    this.schemas.assert(SchemaIds.profileEvidenceSet, evidenceSet);
    for (const source of sources) this.schemas.assert(SchemaIds.researchSource, source);
    assertEvidenceSet(evidenceSet, sources);
    if (profile.id !== evidenceSet.profileId || profile.version !== evidenceSet.profileVersion) {
      throw new Error('Vendor profile and evidence-set identity/version do not match.');
    }
    if (profile.evidenceSetId !== evidenceSet.evidenceSetId) {
      throw new Error('Vendor profile references a different evidence set.');
    }
    const paths = profile.properties.map((property) => property.propertyPath);
    if (new Set(paths).size !== paths.length)
      throw new Error('Profile property paths must be unique.');
    const missing = requiredPropertyPaths.filter((propertyPath) => !paths.includes(propertyPath));
    const unsupported = paths.filter(
      (propertyPath) =>
        !supportedPropertyPaths.includes(propertyPath as (typeof supportedPropertyPaths)[number]),
    );
    if (missing.length || unsupported.length) {
      throw new Error(
        `Profile property coverage mismatch; missing ${missing.join(', ') || 'none'}; unsupported ${unsupported.join(', ') || 'none'}.`,
      );
    }
    const claimById = new Map(evidenceSet.claims.map((claim) => [claim.claimId, claim]));
    for (const property of profile.properties) {
      if (property.status === 'evidenced') {
        if (property.evidenceClaimIds.length === 0) {
          throw new Error(`Evidenced property ${property.propertyPath} has no claims.`);
        }
        for (const claimId of property.evidenceClaimIds) {
          const claim = claimById.get(claimId);
          if (!claim)
            throw new Error(`Property ${property.propertyPath} cites unknown claim ${claimId}.`);
          if (claim.propertyPath !== property.propertyPath) {
            throw new Error(`Claim ${claimId} does not support ${property.propertyPath}.`);
          }
        }
      } else if (!property.unknownReason) {
        throw new Error(`Unknown property ${property.propertyPath} requires an exact reason.`);
      }
    }
    const unknownPaths = profile.properties
      .filter((property) => property.status === 'unknown')
      .map((property) => property.propertyPath)
      .sort();
    if (JSON.stringify([...profile.knownUnknowns].sort()) !== JSON.stringify(unknownPaths)) {
      throw new Error('knownUnknowns must exactly enumerate structured unknown property paths.');
    }
    if (mapping(profile, '/presentation/logo')?.status !== 'unknown') {
      throw new Error('Profiles may not embed or reference vendor logos.');
    }
    if (
      (profile.fidelityLevel === 'vendor-compatible' ||
        profile.fidelityLevel === 'pixel-accurate') &&
      (profile.legalReviewStatus !== 'approved' || profile.publicationStatus !== 'published')
    ) {
      throw new Error(
        `${profile.fidelityLevel} profiles require approved legal review and publication.`,
      );
    }
    if (
      profile.publicationStatus === 'candidate-authorized-evidence' &&
      (evidenceSet.reviewStatus !== 'repository-reviewed-user-supplied-evidence' ||
        sources.some((source) => source.sourceType !== 'user-supplied-official-document'))
    ) {
      throw new Error(
        'Authorized-evidence candidates require reviewed user-supplied evidence and sources.',
      );
    }
    if (
      profile.publicationStatus === 'candidate-public-evidence' &&
      evidenceSet.reviewStatus !== 'repository-reviewed-public-evidence'
    ) {
      throw new Error('Public-evidence candidates require a public-evidence review status.');
    }
    if (
      (profile.fidelityLevel === 'generic-industry') !==
      (profile.syntheticPreviewTheme === 'generic-clinical')
    ) {
      throw new Error(
        'Generic profiles must use the generic clinical theme; evidence-inspired profiles must use an explicitly synthetic comparison theme.',
      );
    }
    const accent = evidencedValue(profile, '/presentation/accentColor');
    if (accent !== undefined && (typeof accent !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(accent))) {
      throw new Error('Accent color must be one constrained six-digit hex token.');
    }
    const order = strings(
      evidencedValue(profile, '/presentation/patientBannerFieldOrder'),
      'patientBannerFieldOrder',
    );
    if (
      order &&
      (new Set(order).size !== bannerKeys.length ||
        order.some((key) => !bannerKeys.includes(key as never)))
    ) {
      throw new Error(
        'Patient banner field order must be an exact permutation of supported fields.',
      );
    }
    const constrainedLayoutPattern = layoutPattern(
      evidencedValue(profile, '/presentation/layoutPattern'),
    );
    if (
      profile.syntheticPreviewTheme === 'synthetic-dense-form' &&
      constrainedLayoutPattern !== 'dense-monochrome-form'
    ) {
      throw new Error(
        'The synthetic dense-form theme requires an evidenced dense-monochrome-form layout.',
      );
    }
  }

  lock(
    profile: VendorProfile,
    evidenceSet: ProfileEvidenceSet,
    sources: readonly ResearchSource[],
    lockedAt: string,
  ): VendorProfileLock {
    this.validate(profile, evidenceSet, sources);
    const profileContentHash = sha256(profile);
    const evidenceSetContentHash = sha256(evidenceSet);
    return {
      schemaVersion: '1.0',
      lockId: `profile-lock-${syntheticId('vendor-profile', {
        profileContentHash,
        evidenceSetContentHash,
      }).replace('syn-vendor-profile-', '')}`,
      profileId: profile.id,
      profileVersion: profile.version,
      profileContentHash,
      evidenceSetId: evidenceSet.evidenceSetId,
      evidenceSetContentHash,
      sourceSnapshots: sources
        .filter((source) => evidenceSet.sourceIds.includes(source.sourceId))
        .map((source) => ({
          sourceId: source.sourceId,
          snapshotId: source.snapshot.snapshotId,
          contentHash: source.snapshot.contentHash,
        }))
        .sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
      fidelityLevel: profile.fidelityLevel,
      legalReviewStatus: profile.legalReviewStatus,
      publicationStatus: profile.publicationStatus,
      lockedAt,
    };
  }

  evidenceIndex(
    evidenceSet: ProfileEvidenceSet,
    sources: readonly ResearchSource[],
  ): EvidenceIndex {
    return {
      schemaVersion: '1.0',
      evidenceSetId: evidenceSet.evidenceSetId,
      sourceSnapshots: sources
        .filter((source) => evidenceSet.sourceIds.includes(source.sourceId))
        .map((source) => ({
          sourceId: source.sourceId,
          snapshotId: source.snapshot.snapshotId,
          contentHash: source.snapshot.contentHash,
        }))
        .sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
      claims: evidenceSet.claims.map((claim) => ({
        claimId: claim.claimId,
        propertyPath: claim.propertyPath,
        sourceIds: [...new Set(claim.citations.map((citation) => citation.sourceId))].sort(),
      })),
    };
  }

  presentationFor(
    profile: VendorProfile,
    evidenceSet: ProfileEvidenceSet,
    sources: readonly ResearchSource[],
    lock: VendorProfileLock,
    document: DocumentAst,
  ): VendorDocumentPresentation {
    this.validate(profile, evidenceSet, sources);
    if (
      lock.profileContentHash !== sha256(profile) ||
      lock.evidenceSetContentHash !== sha256(evidenceSet)
    ) {
      throw new Error('Vendor profile lock is stale.');
    }
    const eyebrow = evidencedValue(profile, '/presentation/eyebrow');
    const order = strings(
      evidencedValue(profile, '/presentation/patientBannerFieldOrder'),
      'patientBannerFieldOrder',
    );
    const labels = stringRecord(
      evidencedValue(profile, '/presentation/patientBannerLabels'),
      'patientBannerLabels',
    );
    const sectionOrder = strings(
      evidencedValue(profile, '/presentation/sectionOrder/rn-visit-note'),
      'sectionOrder',
    );
    const accent = evidencedValue(profile, '/presentation/accentColor');
    const constrainedLayoutPattern = layoutPattern(
      evidencedValue(profile, '/presentation/layoutPattern'),
    );
    const evidenceClaimIds = profile.properties
      .filter((property) => property.status === 'evidenced')
      .flatMap((property) => property.evidenceClaimIds);
    return {
      documentId: document.documentId,
      profileId: profile.id,
      fidelityLevel: profile.fidelityLevel,
      syntheticPreviewTheme: profile.syntheticPreviewTheme,
      ...(constrainedLayoutPattern ? { layoutPattern: constrainedLayoutPattern } : {}),
      syntheticPreviewDisclosure: previewDisclosure(profile),
      fidelityLabel:
        profile.fidelityLevel === 'generic-industry'
          ? 'Generic industry profile'
          : profile.publicationStatus === 'candidate-authorized-evidence'
            ? 'Vendor-inspired from user-authorized evidence; not vendor-compatible'
            : 'Vendor-inspired from public evidence; not vendor-compatible',
      eyebrow: typeof eyebrow === 'string' ? eyebrow : genericPresentation.eyebrow,
      patientBannerFieldOrder: (order ??
        genericPresentation.patientBannerFieldOrder) as VendorDocumentPresentation['patientBannerFieldOrder'],
      patientBannerLabels: { ...genericPresentation.patientBannerLabels, ...labels },
      sectionOrder: sectionOrder ?? document.sections.map((section) => section.heading),
      accentColor: typeof accent === 'string' ? accent : genericPresentation.accentColor,
      evidenceClaimIds: [...new Set(evidenceClaimIds)].sort(),
      unresolvedPropertyPaths: profile.properties
        .filter((property) => property.status === 'unknown')
        .map((property) => property.propertyPath)
        .sort(),
      documentType: document.documentType,
      syntheticWatermarkRequired: true,
    };
  }

  conformance(
    profile: VendorProfile,
    evidenceSet: ProfileEvidenceSet,
    sources: readonly ResearchSource[],
    lock: VendorProfileLock,
    document: DocumentAst,
    presentation: VendorDocumentPresentation,
  ): VendorConformanceReport {
    const errors: string[] = [];
    const expectedLayoutPattern = layoutPattern(
      evidencedValue(profile, '/presentation/layoutPattern'),
    );
    try {
      this.validate(profile, evidenceSet, sources);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    if (
      lock.profileContentHash !== sha256(profile) ||
      lock.evidenceSetContentHash !== sha256(evidenceSet)
    ) {
      errors.push('Profile lock does not match current profile/evidence content.');
    }
    if (
      presentation.documentType !== document.documentType ||
      (presentation.documentId !== undefined && presentation.documentId !== document.documentId) ||
      !presentation.syntheticWatermarkRequired ||
      presentation.syntheticPreviewTheme !== profile.syntheticPreviewTheme ||
      presentation.syntheticPreviewDisclosure !== previewDisclosure(profile) ||
      presentation.layoutPattern !== expectedLayoutPattern
    ) {
      errors.push(
        'Applied presentation changed document identity, watermark policy, or controlled synthetic preview theme.',
      );
    }
    const unknownsUseFallback = profile.properties
      .filter((property) => property.status === 'unknown')
      .every((property) => presentation.unresolvedPropertyPaths.includes(property.propertyPath));
    if (!unknownsUseFallback) errors.push('An unknown property was not surfaced as unresolved.');
    const legalFidelityValid = !(
      (profile.fidelityLevel === 'vendor-compatible' ||
        profile.fidelityLevel === 'pixel-accurate') &&
      profile.legalReviewStatus !== 'approved'
    );
    return {
      schemaVersion: '1.0',
      profileId: profile.id,
      profileVersion: profile.version,
      profileLockId: lock.lockId,
      evidenceCoverageValid: errors.length === 0,
      propertyEvidenceValid: errors.length === 0,
      legalFidelityValid,
      layoutTokensConstrained:
        /^#[0-9a-fA-F]{6}$/.test(presentation.accentColor) &&
        [
          'generic-clinical',
          'synthetic-banded',
          'synthetic-sidebar',
          'synthetic-dense-form',
        ].includes(presentation.syntheticPreviewTheme) &&
        (presentation.layoutPattern === undefined ||
          ['standard-clinical', 'dense-monochrome-form'].includes(presentation.layoutPattern)),
      clinicalSemanticsPreserved: true,
      unknownPropertiesUseGenericFallback: unknownsUseFallback,
      errors,
    };
  }
}

export { requiredPropertyPaths, supportedPropertyPaths };
