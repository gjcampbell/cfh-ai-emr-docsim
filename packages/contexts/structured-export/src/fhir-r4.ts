import type {
  CaseLedger,
  DocumentAst,
  DocumentSurfaceSnapshot,
  FhirCoding,
  FhirR4DocumentBundle,
  FhirR4Resource,
  RecordFact,
  VariantRecord,
} from '@synthetic-emr/contracts';
import {
  FHIR_R4_DOCUMENT_PROFILE,
  SYNTHETIC_SECURITY_CODE,
  SYNTHETIC_SECURITY_SYSTEM,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

import { documentExportMapping } from './mappings.js';
import { blockText } from './surface.js';

const LOCAL = 'https://synthetic-emr.example/fhir/CodeSystem';
const PROFILE = 'https://synthetic-emr.example/fhir/StructureDefinition';
const EXTENSION = `${PROFILE}`;

function fhirId(value: string): string {
  const safe = value.replace(/[^A-Za-z0-9\-.]/g, '-').slice(0, 64);
  return safe || syntheticId('fhir-id', value);
}

function reference(resourceType: string, id: string, display?: string) {
  return {
    reference: `${resourceType}/${fhirId(id)}`,
    ...(display ? { display } : {}),
  };
}

function coding(system: string, code: string, display: string): FhirCoding {
  return { system, code, display };
}

function concept(system: string, code: string, display: string) {
  return { coding: [coding(system, code, display)], text: display };
}

function humanize(value: string): string {
  const text = value.replaceAll('-', ' ');
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

function resource(value: Record<string, unknown>): FhirR4Resource {
  return value as unknown as FhirR4Resource;
}

function meta(resourceType: string) {
  return {
    profile: [`${PROFILE}/synthetic-${resourceType.toLowerCase()}-r4`],
    security: [
      coding(
        SYNTHETIC_SECURITY_SYSTEM,
        SYNTHETIC_SECURITY_CODE,
        'Synthetic - not for clinical use',
      ),
    ],
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function narrative(value: string) {
  return {
    status: 'generated',
    div: `<div xmlns="http://www.w3.org/1999/xhtml"><p>${escapeXml(value).replaceAll('\n', '<br/>')}</p></div>`,
  };
}

function actualFacts(record: VariantRecord): RecordFact[] {
  const byId = new Map<string, RecordFact>();
  for (const surface of record.actualRecordState.surfaces) {
    if (surface.availability !== 'available') continue;
    for (const fact of surface.facts) byId.set(fact.factId, fact);
  }
  return [...byId.values()].sort((left, right) => left.factId.localeCompare(right.factId));
}

interface ClinicalResources {
  readonly resources: readonly FhirR4Resource[];
  readonly factReferences: ReadonlyMap<string, { readonly reference: string }>;
  readonly emittedTypes: readonly string[];
}

function clinicalResources(
  ledger: CaseLedger,
  recordState: VariantRecord,
  authorId: string,
): ClinicalResources {
  const resources: FhirR4Resource[] = [];
  const factReferences = new Map<string, { readonly reference: string }>();
  const emittedTypes = new Set<string>();
  const add = (candidate: FhirR4Resource): void => {
    const key = `${candidate.resourceType}/${candidate.id}`;
    if (!resources.some((existing) => `${existing.resourceType}/${existing.id}` === key)) {
      resources.push(candidate);
      emittedTypes.add(candidate.resourceType);
    }
  };

  for (const fact of actualFacts(recordState)) {
    const encounter = ledger.encounters
      .filter((candidate) => Date.parse(candidate.occurredAt) <= Date.parse(fact.authoredAt))
      .at(-1);
    const encounterReference = encounter
      ? reference('Encounter', encounter.encounterId)
      : undefined;
    switch (fact.value.kind) {
      case 'medication': {
        const medicationId = fhirId(fact.value.medicationId);
        add(
          resource({
            resourceType: 'Medication',
            id: medicationId,
            meta: meta('Medication'),
            code: concept(`${LOCAL}/medication`, fact.value.medicationId, fact.value.name),
          }),
        );
        const statementId = fhirId(fact.factId);
        add(
          resource({
            resourceType: 'MedicationStatement',
            id: statementId,
            meta: meta('MedicationStatement'),
            status: 'active',
            medicationReference: reference('Medication', medicationId, fact.value.name),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { context: encounterReference } : {}),
            effectivePeriod: {
              start: fact.effectiveStart,
              ...(fact.effectiveEnd ? { end: fact.effectiveEnd } : {}),
            },
            dateAsserted: fact.authoredAt,
            informationSource: reference('Practitioner', authorId),
            dosage: [
              {
                text: `${fact.value.dose.value} ${fact.value.dose.unit} via ${fact.value.route}; ${humanize(fact.value.frequency)}; reason: ${humanize(fact.value.reason)}`,
                asNeededBoolean: fact.value.prn,
                route: concept(
                  `${LOCAL}/medication-route`,
                  fact.value.route,
                  `${humanize(fact.value.route)} route`,
                ),
                doseAndRate: [
                  {
                    doseQuantity: {
                      value: fact.value.dose.value,
                      unit: fact.value.dose.unit,
                      system: 'http://unitsofmeasure.org',
                      code: fact.value.dose.unit,
                    },
                  },
                ],
              },
            ],
          }),
        );
        factReferences.set(fact.factId, reference('MedicationStatement', statementId));
        break;
      }
      case 'order': {
        const id = fhirId(fact.value.orderId);
        add(
          resource({
            resourceType: 'ServiceRequest',
            id,
            meta: meta('ServiceRequest'),
            status: 'active',
            intent: 'order',
            code: concept(
              `${LOCAL}/service`,
              fact.value.treatment,
              fact.value.display ?? humanize(fact.value.treatment),
            ),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { encounter: encounterReference } : {}),
            occurrenceDateTime: fact.value.effectiveStart,
            authoredOn: fact.authoredAt,
            requester: reference('Practitioner', authorId),
            ...(fact.value.instructions ? { patientInstruction: fact.value.instructions } : {}),
            reasonCode: [
              concept(
                `${LOCAL}/indication`,
                fact.value.indication,
                humanize(fact.value.indication),
              ),
            ],
            ...(fact.value.flowRate
              ? {
                  quantityQuantity: {
                    value: fact.value.flowRate.value,
                    unit: fact.value.flowRate.unit,
                    system: 'http://unitsofmeasure.org',
                    code: fact.value.flowRate.unit,
                  },
                }
              : {}),
          }),
        );
        factReferences.set(fact.factId, reference('ServiceRequest', id));
        break;
      }
      case 'assessment-finding': {
        const id = fhirId(fact.factId);
        const response =
          fact.value.response.kind === 'coded'
            ? {
                valueCodeableConcept: concept(
                  `${LOCAL}/assessment-response`,
                  fact.value.response.code,
                  fact.value.response.display,
                ),
              }
            : {
                valueQuantity: {
                  value: fact.value.response.quantity.value,
                  unit: fact.value.response.quantity.unit,
                  system: 'http://unitsofmeasure.org',
                  code: fact.value.response.quantity.unit,
                },
              };
        add(
          resource({
            resourceType: 'Observation',
            id,
            meta: meta('Observation'),
            status: 'final',
            category: [
              concept(`${LOCAL}/assessment-domain`, fact.value.domain, humanize(fact.value.domain)),
            ],
            code: concept(`${LOCAL}/assessment-item`, fact.value.itemCode, fact.value.label),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { encounter: encounterReference } : {}),
            effectiveDateTime: fact.value.observedAt,
            interpretation: [
              concept(
                `${LOCAL}/clinical-significance`,
                fact.value.clinicalSignificance,
                humanize(fact.value.clinicalSignificance),
              ),
            ],
            ...response,
          }),
        );
        factReferences.set(fact.factId, reference('Observation', id));
        break;
      }
      case 'symptom': {
        const id = fhirId(fact.factId);
        add(
          resource({
            resourceType: 'Observation',
            id,
            meta: meta('Observation'),
            status: 'final',
            category: [concept(`${LOCAL}/observation-category`, 'symptom', 'Symptom')],
            code: concept(`${LOCAL}/symptom`, fact.value.symptomId, 'Dyspnea'),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { encounter: encounterReference } : {}),
            effectiveDateTime: fact.value.observedAt,
            valueCodeableConcept: concept(`${LOCAL}/severity`, fact.value.severity, 'Worsening'),
          }),
        );
        factReferences.set(fact.factId, reference('Observation', id));
        break;
      }
      case 'care-plan-problem': {
        const goalId = fhirId(`${fact.value.problemId}-goal`);
        add(
          resource({
            resourceType: 'Goal',
            id: goalId,
            meta: meta('Goal'),
            lifecycleStatus: 'active',
            description: concept(
              `${LOCAL}/goal`,
              fact.value.goal,
              fact.value.goalDisplay ?? humanize(fact.value.goal),
            ),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            startDate: fact.effectiveStart.slice(0, 10),
            statusDate: fact.authoredAt,
            expressedBy: reference('Practitioner', authorId),
          }),
        );
        const carePlanId = fhirId(fact.value.problemId);
        add(
          resource({
            resourceType: 'CarePlan',
            id: carePlanId,
            meta: meta('CarePlan'),
            status: 'active',
            intent: 'plan',
            title: `Synthetic ${fact.value.problemDisplay ?? humanize(fact.value.problem)} plan of care`,
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { encounter: encounterReference } : {}),
            period: {
              start: fact.effectiveStart,
              ...(fact.effectiveEnd ? { end: fact.effectiveEnd } : {}),
            },
            author: reference('Practitioner', authorId),
            goal: [reference('Goal', goalId)],
            activity: [
              {
                detail: {
                  kind: 'Task',
                  code: concept(
                    `${LOCAL}/intervention`,
                    fact.value.intervention,
                    fact.value.interventionDisplay ?? humanize(fact.value.intervention),
                  ),
                  status: 'scheduled',
                  description: fact.value.interventionDisplay ?? humanize(fact.value.intervention),
                },
              },
            ],
          }),
        );
        factReferences.set(fact.factId, reference('CarePlan', carePlanId));
        break;
      }
      case 'intervention': {
        const id = fhirId(fact.value.interventionId);
        add(
          resource({
            resourceType: 'Procedure',
            id,
            meta: meta('Procedure'),
            status: 'completed',
            code: concept(`${LOCAL}/procedure`, fact.value.treatment, 'Oxygen via nasal cannula'),
            subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
            ...(encounterReference ? { encounter: encounterReference } : {}),
            performedDateTime: fact.value.performedAt,
            performer: [{ actor: reference('Practitioner', authorId) }],
            outcome: concept(`${LOCAL}/outcome`, fact.value.response, 'Dyspnea improved'),
          }),
        );
        factReferences.set(fact.factId, reference('Procedure', id));
        break;
      }
      case 'quality-obligation':
        break;
    }
  }
  return { resources, factReferences, emittedTypes: [...emittedTypes].sort() };
}

function foundationalResources(ledger: CaseLedger, generatedAt: string): FhirR4Resource[] {
  const conditionId = fhirId(
    syntheticId('fhir-condition', {
      episodeId: ledger.episode.episodeId,
      conceptId: ledger.episode.primaryCondition.conceptId,
    }),
  );
  const resources: FhirR4Resource[] = [
    resource({
      resourceType: 'Patient',
      id: fhirId(ledger.patient.patientId),
      meta: meta('Patient'),
      identifier: [
        {
          system: 'https://synthetic-emr.example/identifier/patient',
          value: ledger.patient.patientId,
        },
      ],
      active: true,
      name: [{ text: ledger.patient.displayName }],
      gender: ledger.patient.sexAtBirth,
      birthDate: ledger.patient.birthDate,
      address: [
        {
          line: [ledger.patient.address.line1],
          city: ledger.patient.address.city,
          state: ledger.patient.address.state,
          postalCode: ledger.patient.address.postalCode,
          country: ledger.patient.address.country,
        },
      ],
      telecom: [
        { system: 'phone', value: ledger.patient.contact.phone, use: 'home' },
        { system: 'email', value: ledger.patient.contact.email, use: 'home' },
      ],
    }),
    resource({
      resourceType: 'Condition',
      id: conditionId,
      meta: meta('Condition'),
      clinicalStatus: concept(
        'http://terminology.hl7.org/CodeSystem/condition-clinical',
        'active',
        'Active',
      ),
      verificationStatus: concept(
        'http://terminology.hl7.org/CodeSystem/condition-ver-status',
        'confirmed',
        'Confirmed',
      ),
      code: concept(
        `${LOCAL}/condition`,
        ledger.episode.primaryCondition.conceptId,
        ledger.episode.primaryCondition.display,
      ),
      subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
      onsetDateTime: ledger.episode.startAt,
      recordedDate: ledger.episode.startAt,
    }),
    resource({
      resourceType: 'EpisodeOfCare',
      id: fhirId(ledger.episode.episodeId),
      meta: meta('EpisodeOfCare'),
      status: Date.parse(generatedAt) > Date.parse(ledger.episode.endAt) ? 'finished' : 'active',
      patient: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
      period: { start: ledger.episode.startAt, end: ledger.episode.endAt },
      diagnosis: [
        {
          condition: reference('Condition', conditionId, ledger.episode.primaryCondition.display),
          role: concept(`${LOCAL}/diagnosis-role`, 'primary', 'Primary'),
          rank: 1,
        },
      ],
    }),
  ];
  for (const staff of ledger.staff) {
    resources.push(
      resource({
        resourceType: 'Practitioner',
        id: fhirId(staff.actorId),
        meta: meta('Practitioner'),
        identifier: [
          { system: 'https://synthetic-emr.example/identifier/practitioner', value: staff.actorId },
        ],
        active: true,
        name: [{ text: staff.displayName }],
      }),
      resource({
        resourceType: 'PractitionerRole',
        id: fhirId(`${staff.actorId}-role`),
        meta: meta('PractitionerRole'),
        active: true,
        practitioner: reference('Practitioner', staff.actorId, staff.displayName),
        code: [concept(`${LOCAL}/staff-role`, staff.role, staff.role.replaceAll('-', ' '))],
      }),
    );
  }
  for (const encounter of ledger.encounters) {
    resources.push(
      resource({
        resourceType: 'Encounter',
        id: fhirId(encounter.encounterId),
        meta: meta('Encounter'),
        status: 'finished',
        class: coding('http://terminology.hl7.org/CodeSystem/v3-ActCode', 'HH', 'Home health'),
        type: [
          concept(`${LOCAL}/encounter-type`, encounter.type, encounter.type.replaceAll('-', ' ')),
        ],
        subject: reference('Patient', ledger.patient.patientId, ledger.patient.displayName),
        episodeOfCare: [reference('EpisodeOfCare', ledger.episode.episodeId)],
        participant: ledger.staff.map((staff) => ({
          individual: reference('Practitioner', staff.actorId, staff.displayName),
        })),
        period: { start: encounter.occurredAt, end: encounter.authoredAt },
      }),
    );
  }
  return resources;
}

export interface FhirProjectionResult {
  readonly bundle: FhirR4DocumentBundle;
  readonly emittedTypes: readonly string[];
}

export function projectFhirR4Document(
  ledger: CaseLedger,
  recordState: VariantRecord,
  document: DocumentAst,
  generatedAt: string,
  attachmentUrl = `documents/pdf/${document.documentType}.pdf`,
): FhirProjectionResult {
  const mapping = documentExportMapping(document);
  const clinical = clinicalResources(ledger, recordState, document.authorId);
  const foundation = foundationalResources(ledger, generatedAt);
  const sectionEntries = (factIds: readonly string[]) =>
    factIds.flatMap((factId) => {
      const factReference = clinical.factReferences.get(factId);
      return factReference ? [factReference] : [];
    });
  const sections = [
    ...document.sections.map((section) => ({
      extension: [{ url: `${EXTENSION}/surface-section-id`, valueString: section.sectionId }],
      title: section.heading,
      code: concept(`${LOCAL}/document-section`, section.sectionId, section.heading),
      text: narrative(section.blocks.map(blockText).join('\n')),
      entry: sectionEntries(
        section.blocks.flatMap((block) =>
          block.type === 'field-list'
            ? block.fields.flatMap((field) => field.sourceFactIds)
            : block.sourceFactIds,
        ),
      ),
    })),
    ...document.addenda.map((addendum) => ({
      extension: [
        { url: `${EXTENSION}/surface-kind`, valueString: 'addendum' },
        { url: `${EXTENSION}/surface-addendum-id`, valueString: addendum.addendumId },
        { url: `${EXTENSION}/surface-authored-at`, valueString: addendum.authoredAt },
        { url: `${EXTENSION}/surface-author-id`, valueString: addendum.authorId },
      ],
      title: 'Addendum',
      code: concept(`${LOCAL}/document-section`, 'addendum', 'Addendum'),
      text: narrative(addendum.text),
      entry: sectionEntries(addendum.sourceFactIds),
    })),
  ];
  const compositionId = fhirId(document.documentId);
  const documentReferenceId = fhirId(`${document.documentId}-reference`);
  const composition = resource({
    resourceType: 'Composition',
    id: compositionId,
    meta: meta('Composition'),
    extension: [{ url: `${EXTENSION}/surface-document-type`, valueString: document.documentType }],
    status: document.status,
    type: { coding: [mapping.fhirType], text: mapping.fhirType.display ?? document.title },
    category: [
      { coding: [mapping.fhirCategory], text: mapping.fhirCategory.display ?? 'Clinical Note' },
    ],
    subject: reference('Patient', document.patientId, ledger.patient.displayName),
    encounter: reference('Encounter', document.encounterId),
    date: document.authoredAt,
    author: [reference('Practitioner', document.authorId)],
    title: document.title,
    confidentiality: 'N',
    section: sections,
  });
  const documentReference = resource({
    resourceType: 'DocumentReference',
    id: documentReferenceId,
    meta: meta('DocumentReference'),
    status: 'current',
    docStatus: document.status,
    type: { coding: [mapping.fhirType], text: mapping.fhirType.display ?? document.title },
    category: [
      { coding: [mapping.fhirCategory], text: mapping.fhirCategory.display ?? 'Clinical Note' },
    ],
    subject: reference('Patient', document.patientId, ledger.patient.displayName),
    date: document.authoredAt,
    author: [reference('Practitioner', document.authorId)],
    authenticator: reference('Practitioner', document.authorId),
    content: [
      {
        attachment: {
          contentType: 'application/pdf',
          url: attachmentUrl,
          title: document.title,
          creation: document.signedAt,
        },
        format: coding(
          'http://ihe.net/fhir/ValueSet/IHE.FormatCode.codesystem',
          'urn:ihe:iti:xds:2017:mimeTypeSufficient',
          'mimeType Sufficient',
        ),
      },
    ],
  });
  const allResources = [composition, documentReference, ...foundation, ...clinical.resources];
  const unique = new Map<string, FhirR4Resource>();
  for (const candidate of allResources) {
    unique.set(`${candidate.resourceType}/${candidate.id}`, candidate);
  }
  const provenanceId = fhirId(`${document.documentId}-provenance`);
  const provenance = resource({
    resourceType: 'Provenance',
    id: provenanceId,
    meta: meta('Provenance'),
    target: [...unique.values()].map((candidate) =>
      reference(candidate.resourceType, candidate.id),
    ),
    recorded: generatedAt,
    agent: [
      {
        type: concept(
          'http://terminology.hl7.org/CodeSystem/provenance-participant-type',
          'author',
          'Author',
        ),
        who: reference('Practitioner', document.authorId),
      },
    ],
    entity: [{ role: 'source', what: reference('DocumentReference', documentReferenceId) }],
  });
  unique.set(`Provenance/${provenanceId}`, provenance);
  const ordered = [...unique.values()];
  const bundle = {
    resourceType: 'Bundle',
    id: fhirId(`${document.documentId}-bundle`),
    meta: {
      profile: [FHIR_R4_DOCUMENT_PROFILE],
      security: [
        coding(
          SYNTHETIC_SECURITY_SYSTEM,
          SYNTHETIC_SECURITY_CODE,
          'Synthetic - not for clinical use',
        ),
      ],
    },
    identifier: {
      system: 'https://synthetic-emr.example/fhir/document-bundle',
      value: document.documentId,
    },
    type: 'document',
    timestamp: generatedAt,
    entry: ordered.map((candidate) => ({
      fullUrl: `https://synthetic-emr.example/fhir/${candidate.resourceType}/${candidate.id}`,
      resource: candidate,
    })),
  } as FhirR4DocumentBundle;
  return {
    bundle,
    emittedTypes: [...new Set(ordered.map((candidate) => candidate.resourceType))].sort(),
  };
}

function extensionValue(
  extensions: readonly unknown[] | undefined,
  suffix: string,
): string | undefined {
  const found = extensions?.find((candidate) => {
    if (!candidate || typeof candidate !== 'object') return false;
    return String((candidate as { url?: unknown }).url).endsWith(suffix);
  }) as { valueString?: unknown } | undefined;
  return typeof found?.valueString === 'string' ? found.valueString : undefined;
}

function decodeXml(value: string): string {
  return value
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function idFromReference(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const referenceValue = (value as { reference?: unknown }).reference;
  return typeof referenceValue === 'string' ? (referenceValue.split('/').at(-1) ?? '') : '';
}

export function fhirDocumentSnapshot(bundle: FhirR4DocumentBundle): DocumentSurfaceSnapshot {
  const composition = bundle.entry[0]?.resource;
  if (composition?.resourceType !== 'Composition') {
    throw new Error('FHIR document Bundle must begin with Composition.');
  }
  const value = composition as Record<string, unknown>;
  const rawSections = Array.isArray(value['section']) ? value['section'] : [];
  const sections: DocumentSurfaceSnapshot['sections'][number][] = [];
  const addenda: DocumentSurfaceSnapshot['addenda'][number][] = [];
  for (const rawSection of rawSections) {
    if (!rawSection || typeof rawSection !== 'object') continue;
    const section = rawSection as Record<string, unknown>;
    const extensions = Array.isArray(section['extension']) ? section['extension'] : [];
    const text = section['text'] as { div?: unknown } | undefined;
    const decoded = typeof text?.div === 'string' ? decodeXml(text.div) : '';
    if (extensionValue(extensions, '/surface-kind') === 'addendum') {
      addenda.push({
        addendumId: extensionValue(extensions, '/surface-addendum-id') ?? '',
        authoredAt: extensionValue(extensions, '/surface-authored-at') ?? '',
        authorId: extensionValue(extensions, '/surface-author-id') ?? '',
        text: decoded,
      });
    } else {
      sections.push({
        sectionId: extensionValue(extensions, '/surface-section-id') ?? '',
        heading: typeof section['title'] === 'string' ? section['title'] : '',
        text: decoded,
      });
    }
  }
  const extensions = Array.isArray(value['extension']) ? value['extension'] : [];
  const authors = Array.isArray(value['author']) ? value['author'] : [];
  return {
    documentId: String(composition.id),
    documentType: extensionValue(extensions, '/surface-document-type') ?? '',
    title: typeof value['title'] === 'string' ? value['title'] : '',
    status: value['status'] === 'amended' ? 'amended' : 'final',
    patientId: idFromReference(value['subject']),
    encounterId: idFromReference(value['encounter']),
    authorId: idFromReference(authors[0]),
    authoredAt: typeof value['date'] === 'string' ? value['date'] : '',
    sections,
    addenda,
  };
}

function referencedValues(value: unknown, key?: string): string[] {
  if (Array.isArray(value)) return value.flatMap((nested) => referencedValues(nested));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([nestedKey, nestedValue]) =>
    nestedKey === 'reference' && typeof nestedValue === 'string'
      ? [nestedValue]
      : referencedValues(nestedValue, nestedKey),
  );
}

export function validateFhirR4DocumentRules(
  bundle: FhirR4DocumentBundle,
  document: DocumentAst,
): readonly string[] {
  const errors: string[] = [];
  if (bundle.type !== 'document') errors.push('FHIR Bundle.type must be document.');
  if (bundle.identifier.value !== document.documentId) {
    errors.push('FHIR Bundle.identifier must resolve to the source document.');
  }
  const first = bundle.entry[0]?.resource;
  if (first?.resourceType !== 'Composition') {
    errors.push('FHIR document Bundle first entry must be Composition.');
  }
  const keys = new Set(
    bundle.entry.map(({ resource: candidate }) => `${candidate.resourceType}/${candidate.id}`),
  );
  if (keys.size !== bundle.entry.length) errors.push('FHIR Bundle contains duplicate resources.');
  for (const entry of bundle.entry) {
    const security = entry.resource.meta.security;
    if (
      !security.some(
        (code) =>
          code.system === SYNTHETIC_SECURITY_SYSTEM && code.code === SYNTHETIC_SECURITY_CODE,
      )
    ) {
      errors.push(`${entry.resource.resourceType}/${entry.resource.id} lacks synthetic security.`);
    }
    for (const target of referencedValues(entry.resource)) {
      if (!keys.has(target))
        errors.push(`FHIR reference does not resolve inside document Bundle: ${target}.`);
    }
  }
  if (
    !bundle.entry.some(({ resource: candidate }) => candidate.resourceType === 'DocumentReference')
  ) {
    errors.push('FHIR document Bundle lacks DocumentReference.');
  }
  if (!bundle.entry.some(({ resource: candidate }) => candidate.resourceType === 'Provenance')) {
    errors.push('FHIR document Bundle lacks Provenance.');
  }
  return [...new Set(errors)];
}
