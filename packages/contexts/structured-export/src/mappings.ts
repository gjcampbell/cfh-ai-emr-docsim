import type { CcdaTemplateName, DocumentAst, FhirCoding } from '@synthetic-emr/contracts';

export interface DocumentExportMapping {
  readonly fhirType: FhirCoding;
  readonly fhirCategory: FhirCoding;
  readonly ccda: {
    readonly templateId: string;
    readonly templateName: CcdaTemplateName;
    readonly loincCode: string;
    readonly display: string;
  } | null;
}

const loinc = (code: string, display: string): FhirCoding => ({
  system: 'http://loinc.org',
  code,
  display,
});

const category: FhirCoding = {
  system: 'http://hl7.org/fhir/us/core/CodeSystem/us-core-documentreference-category',
  code: 'clinical-note',
  display: 'Clinical Note',
};

const mappings: Readonly<Record<string, Omit<DocumentExportMapping, 'fhirCategory'>>> = {
  'plan-of-care': {
    fhirType: loinc('18776-5', 'Plan of care note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.15',
      templateName: 'Care Plan',
      loincCode: '18776-5',
      display: 'Plan of care note',
    },
  },
  'rn-visit-note': {
    fhirType: loinc('11506-3', 'Subsequent evaluation note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.9',
      templateName: 'Progress Note',
      loincCode: '11506-3',
      display: 'Subsequent evaluation note',
    },
  },
  'ambulatory-progress-note': {
    fhirType: loinc('11506-3', 'Progress note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.9',
      templateName: 'Progress Note',
      loincCode: '11506-3',
      display: 'Progress note',
    },
  },
  'ambulatory-consult-note': {
    fhirType: loinc('34101-6', 'General medicine Outpatient Consult note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.4',
      templateName: 'Consultation Note',
      loincCode: '34101-6',
      display: 'General medicine Outpatient Consult note',
    },
  },
  'inpatient-admission-history-physical': {
    fhirType: loinc('51849-8', 'Admission history and physical note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.3',
      templateName: 'History and Physical',
      loincCode: '51849-8',
      display: 'Admission history and physical note',
    },
  },
  'inpatient-progress-note': {
    fhirType: loinc('11506-3', 'Progress note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.9',
      templateName: 'Progress Note',
      loincCode: '11506-3',
      display: 'Progress note',
    },
  },
  'physical-therapy-progress-note': {
    fhirType: loinc('100519-8', 'Physical therapy Outpatient Progress note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.9',
      templateName: 'Progress Note',
      loincCode: '100519-8',
      display: 'Physical therapy Outpatient Progress note',
    },
  },
  'mental-health-progress-note': {
    fhirType: loinc('34904-3', 'Mental health progress note'),
    ccda: {
      templateId: '2.16.840.1.113883.10.20.22.1.9',
      templateName: 'Progress Note',
      loincCode: '34904-3',
      display: 'Mental health progress note',
    },
  },
  'emergency-department-note': {
    fhirType: loinc('34111-5', 'Emergency department Note'),
    ccda: null,
  },
  'procedure-note': {
    fhirType: loinc('28570-0', 'Procedure note'),
    ccda: null,
  },
  'operative-note': {
    fhirType: loinc('11504-8', 'Surgical operation note'),
    ccda: null,
  },
  'laboratory-report': {
    fhirType: loinc('11502-2', 'Laboratory report'),
    ccda: null,
  },
  'diagnostic-imaging-report': {
    fhirType: loinc('18748-4', 'Diagnostic imaging study'),
    ccda: null,
  },
  'physical-therapy-evaluation': {
    fhirType: loinc('34825-0', 'Physical therapy Evaluation note'),
    ccda: null,
  },
  'psychiatry-initial-evaluation': {
    fhirType: loinc('28635-1', 'Psychiatry Initial evaluation note'),
    ccda: null,
  },
};

export function documentExportMapping(document: DocumentAst): DocumentExportMapping {
  const mapped = mappings[document.documentType];
  return {
    fhirType: mapped?.fhirType ?? {
      system: 'https://synthetic-emr.example/fhir/CodeSystem/document-type',
      code: document.documentType,
      display: document.title,
    },
    fhirCategory: category,
    ccda: mapped?.ccda ?? null,
  };
}
