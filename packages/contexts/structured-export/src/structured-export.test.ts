import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { CaseLedger, DocumentAst, RecordFact, VariantRecord } from '@synthetic-emr/contracts';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';

import {
  assertProprietaryExportAuthorized,
  ccdaDocumentSnapshot,
  documentSnapshot,
  documentExportMapping,
  fhirDocumentSnapshot,
  StructuredExportService,
  surfaceSnapshotsAgree,
} from './index.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');
const authoredAt = '2026-07-10T10:00:00-05:00';
const fact: RecordFact = {
  factId: 'syn-care-plan-problem-test',
  value: {
    kind: 'care-plan-problem',
    problemId: 'syn-problem-test',
    problem: 'worsening-dyspnea',
    goal: 'patient-reports-improved-breathing',
    intervention: 'assess-respiratory-status-and-escalate',
  },
  truthStatus: 'true',
  knowledgeStatus: 'known',
  recordStatus: 'documented',
  authorityType: 'assessment',
  confidence: 'deterministic',
  evidenceReferences: ['syn-evidence-test'],
  occurrenceAt: '2026-07-10T09:00:00-05:00',
  authoredAt,
  effectiveStart: '2026-07-10T09:00:00-05:00',
  effectiveEnd: null,
};

const ledger: CaseLedger = {
  ledgerId: 'syn-ledger-test',
  scenarioId: 'STRUCTURED-TEST-001',
  seed: 1,
  synthetic: true,
  patient: {
    patientId: 'syn-patient-test',
    synthetic: true,
    displayName: 'Synthetic Patient',
    birthDate: '1940-01-01',
    sexAtBirth: 'female',
    address: {
      line1: '100 Example Way',
      city: 'Exampleville',
      state: 'IL',
      postalCode: '60000',
      country: 'US',
    },
    contact: { phone: '+1-202-555-0100', email: 'patient@synthetic.example' },
  },
  episode: {
    episodeId: 'syn-episode-test',
    program: 'home-health',
    careSetting: 'home',
    startAt: '2026-07-01T09:00:00-05:00',
    endAt: '2026-08-01T09:00:00-05:00',
    primaryCondition: { conceptId: 'heart-failure-example', display: 'Heart failure' },
  },
  encounters: [
    {
      encounterId: 'syn-encounter-test',
      episodeId: 'syn-episode-test',
      type: 'rn-home-visit',
      occurredAt: '2026-07-10T09:00:00-05:00',
      authoredAt,
    },
  ],
  staff: [
    {
      actorId: 'syn-actor-test',
      displayName: 'Synthetic RN',
      role: 'registered-nurse',
      synthetic: true,
      documentationStyle: 'concise',
      workload: 'normal',
      correctionBehavior: 'routine',
      accessibleSurfaces: ['care-plan', 'narrative-note'],
    },
  ],
  actorKnowledge: [
    {
      snapshotId: 'syn-knowledge-test',
      actorId: 'syn-actor-test',
      effectiveAt: authoredAt,
      knownFactIds: [fact.factId],
      unreadFactIds: [],
      inaccessibleFactIds: [],
    },
  ],
  clinicalReality: [fact],
  expectedRecordState: {
    stateId: 'syn-record-state-expected-test',
    effectiveAt: authoredAt,
    surfaces: [
      {
        surface: 'care-plan',
        availability: 'available',
        effectiveAt: authoredAt,
        facts: [fact],
        unavailableReason: null,
      },
    ],
  },
};

const record: VariantRecord = {
  variantId: 'syn-variant-test',
  actualRecordState: ledger.expectedRecordState,
  mistakes: [],
  corrections: [],
};

const planOfCare: DocumentAst = {
  schemaVersion: '1.0',
  documentId: 'syn-document-plan-test',
  documentType: 'plan-of-care',
  title: 'Plan of Care',
  status: 'amended',
  patientId: ledger.patient.patientId,
  episodeId: ledger.episode.episodeId,
  encounterId: ledger.encounters[0]!.encounterId,
  authorId: ledger.staff[0]!.actorId,
  authoredAt,
  signedAt: authoredAt,
  synthetic: true,
  watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
  sourceFactIds: [fact.factId],
  sections: [
    {
      sectionId: 'plan-of-care-content',
      heading: 'Plan of Care',
      blocks: [
        {
          type: 'table',
          columns: ['Problem', 'Goal', 'Status'],
          rows: [['Worsening dyspnea', 'Improved breathing', 'Active']],
          evidenceAnchorId: 'anchor-plan-test',
          sourceFactIds: [fact.factId],
        },
      ],
    },
  ],
  addenda: [
    {
      addendumId: 'syn-correction-test',
      authoredAt: '2026-07-10T11:00:00-05:00',
      authorId: ledger.staff[0]!.actorId,
      text: 'Controlled addendum text.',
      evidenceAnchorId: 'anchor-addendum-test',
      sourceFactIds: [fact.factId],
    },
  ],
};

const activeOrders: DocumentAst = {
  ...planOfCare,
  documentId: 'syn-document-orders-test',
  documentType: 'active-orders',
  occurrenceId: 'orders-02',
  occurrenceSequence: 2,
  eventType: 'order-update',
  title: 'Active Orders',
  status: 'final',
  sections: [
    {
      sectionId: 'active-orders-content',
      heading: 'Active Orders',
      blocks: [
        {
          type: 'notice',
          tone: 'information',
          text: 'No active orders in this controlled fixture.',
          evidenceAnchorId: 'anchor-orders-test',
          sourceFactIds: [],
        },
      ],
    },
  ],
  addenda: [],
};

describe('structured export', () => {
  it('emits validated FHIR R4 documents, selected C-CDA, and round-trips document surfaces', async () => {
    const schemas = await SchemaRegistry.load(repositoryRoot);
    const result = new StructuredExportService(schemas, {
      fhirRelease: 'R4',
      ccdaRelease: 'C-CDA R2.1',
      externalCcdaSchematron: 'not-configured',
      proprietaryAdapters: 'disabled-without-authorization',
    }).project({
      ledger,
      record,
      documents: [planOfCare, activeOrders],
      generatedAt: '2026-07-10T12:00:00-05:00',
    });

    expect(result.fhirR4Documents).toHaveLength(2);
    expect(result.ccdaDocuments).toHaveLength(1);
    expect(result.validation.errors).toEqual([]);
    expect(JSON.stringify(result.fhirR4Documents[1])).toContain(
      'documents/pdf/active-orders--orders-02.pdf',
    );
    expect(result.resourceCoverage.emitted).toEqual(
      expect.arrayContaining([
        'CarePlan',
        'Composition',
        'Condition',
        'DocumentReference',
        'Provenance',
      ]),
    );
    expect(
      surfaceSnapshotsAgree(
        documentSnapshot(planOfCare),
        fhirDocumentSnapshot(result.fhirR4Documents[0]!),
      ),
    ).toBe(true);
    expect(
      surfaceSnapshotsAgree(
        documentSnapshot(planOfCare),
        ccdaDocumentSnapshot(result.ccdaDocuments[0]!),
      ),
    ).toBe(true);
    expect(result.proprietaryExport.status).toBe('blocked-awaiting-authorization');
  });

  it('rejects mismatched or expired proprietary export authority', () => {
    const authorization = {
      schemaVersion: '1.0',
      authorizationId: 'syn-export-authorization-test',
      authorityType: 'public-ehi-export-specification',
      product: 'Synthetic Example Product',
      productVersion: '1.0',
      adapterId: 'authorized-example',
      fidelityLevel: 'authorized-mapped',
      sourceArtifactIds: ['syn-public-specification-test'],
      authorizedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2026-06-01T00:00:00Z',
    } as const;
    expect(() =>
      assertProprietaryExportAuthorized(authorization, 'different-adapter', '2026-02-01T00:00:00Z'),
    ).toThrow(/not different-adapter/);
    expect(() =>
      assertProprietaryExportAuthorized(
        authorization,
        'authorized-example',
        '2026-07-01T00:00:00Z',
      ),
    ).toThrow(/expired/);
  });

  it('uses the catalog-aligned LOINC and selected C-CDA document mappings', () => {
    const expected = [
      ['ambulatory-progress-note', '11506-3', '2.16.840.1.113883.10.20.22.1.9'],
      ['ambulatory-consult-note', '34101-6', '2.16.840.1.113883.10.20.22.1.4'],
      ['inpatient-admission-history-physical', '51849-8', '2.16.840.1.113883.10.20.22.1.3'],
      ['inpatient-progress-note', '11506-3', '2.16.840.1.113883.10.20.22.1.9'],
    ] as const;
    for (const [documentType, loinc, templateId] of expected) {
      const mapping = documentExportMapping({ ...activeOrders, documentType });
      expect(mapping.fhirType.code).toBe(loinc);
      expect(mapping.ccda?.templateId).toBe(templateId);
    }
    expect(
      documentExportMapping({ ...activeOrders, documentType: 'diagnostic-imaging-report' }).fhirType
        .code,
    ).toBe('18748-4');
  });
});
