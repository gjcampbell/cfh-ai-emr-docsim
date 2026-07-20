import type { DocumentOccurrenceEvent } from './scenario.js';

export interface DocumentAst {
  readonly schemaVersion: '1.0';
  readonly documentId: string;
  readonly documentType: string;
  readonly occurrenceId?: string;
  readonly occurrenceSequence?: number;
  readonly eventType?: DocumentOccurrenceEvent;
  readonly title: string;
  readonly status: 'amended' | 'final';
  readonly patientId: string;
  readonly episodeId: string;
  readonly encounterId: string;
  readonly authorId: string;
  readonly authoredAt: string;
  readonly signedAt: string;
  readonly synthetic: true;
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly sourceFactIds: readonly string[];
  readonly sections: readonly DocumentSection[];
  readonly addenda: readonly DocumentAddendum[];
}

export interface DocumentSection {
  readonly sectionId: string;
  readonly heading: string;
  readonly blocks: readonly DocumentBlock[];
}

export type DocumentBlock = FieldListBlock | NarrativeBlock | NoticeBlock | TableBlock;

export interface FieldListBlock {
  readonly type: 'field-list';
  readonly fields: readonly DocumentField[];
}

export interface DocumentField {
  readonly label: string;
  readonly value: string;
  readonly state: 'intentional-blank' | 'populated' | 'unavailable';
  readonly evidenceAnchorId: string;
  readonly sourceFactIds: readonly string[];
}

export interface NarrativeBlock {
  readonly type: 'narrative';
  readonly text: string;
  readonly evidenceAnchorId: string;
  readonly sourceFactIds: readonly string[];
}

export interface NoticeBlock {
  readonly type: 'notice';
  readonly tone: 'information' | 'warning';
  readonly text: string;
  readonly evidenceAnchorId: string;
  readonly sourceFactIds: readonly string[];
}

export interface TableBlock {
  readonly type: 'table';
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly evidenceAnchorId: string;
  readonly sourceFactIds: readonly string[];
}

export interface DocumentAddendum {
  readonly addendumId: string;
  readonly authoredAt: string;
  readonly authorId: string;
  readonly text: string;
  readonly evidenceAnchorId: string;
  readonly sourceFactIds: readonly string[];
}
