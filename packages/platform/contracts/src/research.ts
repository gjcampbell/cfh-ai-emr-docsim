export type FidelityLevel =
  'generic-industry' | 'vendor-inspired' | 'vendor-compatible' | 'pixel-accurate';

export type ProfileEvidenceConfidence = 'deterministic' | 'high' | 'medium' | 'low';

export type SyntheticPreviewTheme =
  'generic-clinical' | 'synthetic-banded' | 'synthetic-sidebar' | 'synthetic-dense-form';

export type PresentationLayoutPattern = 'standard-clinical' | 'dense-monochrome-form';

export type VendorProfileId =
  | 'generic-post-acute-v1'
  | 'alayacare-inspired-public-v1'
  | 'wellsky-inspired-public-v1'
  | 'careficient-inspired-authorized-v1';

export type JsonValue =
  boolean | number | string | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface ResearchTask {
  readonly schemaVersion: '1.0';
  readonly taskId: string;
  readonly requestedAt: string;
  readonly purpose: 'vendor-profile-public-evidence' | 'vendor-profile-user-supplied-evidence';
  readonly networkPolicy: 'research-allowlist' | 'offline-user-supplied';
  readonly dataClassification: 'public-evidence' | 'customer-authorized-confidential';
  readonly allowedDomains: readonly string[];
  readonly patientDataIncluded: false;
  readonly sources: readonly ResearchTaskSource[];
}

export interface ResearchTaskSource {
  readonly sourceId: string;
  readonly url: string;
  readonly publisher: string;
  readonly sourceType:
    | 'official-api-documentation'
    | 'official-ehi-documentation'
    | 'official-help-training'
    | 'official-product-documentation'
    | 'repository-design-authority'
    | 'user-supplied-official-document';
  readonly licenseNote: string;
}

export interface ResearchSource {
  readonly schemaVersion: '1.0';
  readonly sourceId: string;
  readonly canonicalUrl: string;
  readonly publisher: string;
  readonly sourceType: ResearchTaskSource['sourceType'];
  readonly officialDomain: string | null;
  readonly retrievedAt: string;
  readonly licenseNote: string;
  readonly redistributionPolicy: 'metadata-and-hash-only';
  readonly accessStatus: 'captured';
  readonly snapshot: ResearchSnapshot;
}

export interface ResearchSnapshot {
  readonly snapshotId: string;
  readonly contentHash: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentStored: false;
}

export interface EvidenceCitation {
  readonly sourceId: string;
  readonly snapshotId: string;
  readonly locator: string;
}

export interface EvidenceClaim {
  readonly claimId: string;
  readonly propertyPath: string;
  readonly statement: string;
  readonly classification: 'public-evidence' | 'user-supplied-evidence' | 'interpretation';
  readonly confidence: Exclude<ProfileEvidenceConfidence, 'deterministic'>;
  readonly citations: readonly EvidenceCitation[];
}

export interface ProfileEvidenceSet {
  readonly schemaVersion: '1.0';
  readonly evidenceSetId: string;
  readonly profileId: VendorProfileId;
  readonly profileVersion: string;
  readonly createdAt: string;
  readonly reviewStatus:
    'repository-reviewed-public-evidence' | 'repository-reviewed-user-supplied-evidence';
  readonly sourceIds: readonly string[];
  readonly claims: readonly EvidenceClaim[];
}

export type ProfilePropertyMapping = EvidencedProfileProperty | UnknownProfileProperty;

export interface EvidencedProfileProperty {
  readonly propertyPath: string;
  readonly status: 'evidenced';
  readonly value: JsonValue;
  readonly evidenceClaimIds: readonly string[];
  readonly unknownReason: null;
}

export interface UnknownProfileProperty {
  readonly propertyPath: string;
  readonly status: 'unknown';
  readonly value: null;
  readonly evidenceClaimIds: readonly [];
  readonly unknownReason: string;
}

export interface VendorProfile {
  readonly catalogType: 'vendor-profile';
  readonly id: VendorProfileId;
  readonly version: string;
  readonly vendor: string | null;
  readonly product: string;
  readonly observedDate: string;
  readonly careSettings: readonly ('home-health' | 'hospice')[];
  readonly fidelityLevel: FidelityLevel;
  readonly syntheticPreviewTheme: SyntheticPreviewTheme;
  readonly evidenceConfidence: ProfileEvidenceConfidence;
  readonly legalReviewStatus:
    'not-required-generic' | 'pending-independent-legal-review' | 'approved';
  readonly publicationStatus:
    | 'published-generic'
    | 'candidate-public-evidence'
    | 'candidate-authorized-evidence'
    | 'published';
  readonly allowedUse: 'synthetic-test-artifacts-only';
  readonly restrictions: readonly string[];
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly evidenceSetId: string;
  readonly properties: readonly ProfilePropertyMapping[];
  readonly knownUnknowns: readonly string[];
  readonly sourceProvenance: readonly {
    readonly sourceId: string;
    readonly sourceType: string;
    readonly location: string;
    readonly retrievedAt: string;
    readonly licenseNote: string;
  }[];
}

export interface VendorProfileLock {
  readonly schemaVersion: '1.0';
  readonly lockId: string;
  readonly profileId: VendorProfileId;
  readonly profileVersion: string;
  readonly profileContentHash: string;
  readonly evidenceSetId: string;
  readonly evidenceSetContentHash: string;
  readonly sourceSnapshots: readonly {
    readonly sourceId: string;
    readonly snapshotId: string;
    readonly contentHash: string;
  }[];
  readonly fidelityLevel: FidelityLevel;
  readonly legalReviewStatus: VendorProfile['legalReviewStatus'];
  readonly publicationStatus: VendorProfile['publicationStatus'];
  readonly lockedAt: string;
}

export interface EvidenceIndex {
  readonly schemaVersion: '1.0';
  readonly evidenceSetId: string;
  readonly sourceSnapshots: readonly {
    readonly sourceId: string;
    readonly snapshotId: string;
    readonly contentHash: string;
  }[];
  readonly claims: readonly {
    readonly claimId: string;
    readonly propertyPath: string;
    readonly sourceIds: readonly string[];
  }[];
}

export interface VendorConformanceReport {
  readonly schemaVersion: '1.0';
  readonly profileId: VendorProfileId;
  readonly profileVersion: string;
  readonly profileLockId: string;
  readonly evidenceCoverageValid: boolean;
  readonly propertyEvidenceValid: boolean;
  readonly legalFidelityValid: boolean;
  readonly layoutTokensConstrained: boolean;
  readonly clinicalSemanticsPreserved: boolean;
  readonly unknownPropertiesUseGenericFallback: boolean;
  readonly errors: readonly string[];
}

export interface VendorDocumentPresentation {
  readonly documentId?: string;
  readonly profileId: VendorProfileId;
  readonly fidelityLevel: FidelityLevel;
  readonly syntheticPreviewTheme: SyntheticPreviewTheme;
  readonly layoutPattern?: PresentationLayoutPattern;
  readonly syntheticPreviewDisclosure: string;
  readonly fidelityLabel: string;
  readonly eyebrow: string;
  readonly patientBannerFieldOrder: readonly (
    'patientId' | 'episodeId' | 'documentId' | 'status' | 'authoredAt' | 'signedAt'
  )[];
  readonly patientBannerLabels: Readonly<Record<string, string>>;
  readonly sectionOrder: readonly string[];
  readonly accentColor: string;
  readonly evidenceClaimIds: readonly string[];
  readonly unresolvedPropertyPaths: readonly string[];
  readonly documentType: string;
  readonly syntheticWatermarkRequired: true;
}
