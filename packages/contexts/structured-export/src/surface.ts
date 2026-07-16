import type { DocumentAst, DocumentBlock, DocumentSurfaceSnapshot } from '@synthetic-emr/contracts';

export function normalizeSurfaceText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function sameInstant(left: string, right: string): boolean {
  return Date.parse(left) === Date.parse(right);
}

export function blockText(block: DocumentBlock): string {
  switch (block.type) {
    case 'field-list':
      return block.fields.map((field) => `${field.label}: ${field.value}`).join('\n');
    case 'narrative':
    case 'notice':
      return block.text;
    case 'table':
      return [block.columns.join(' | '), ...block.rows.map((row) => row.join(' | '))].join('\n');
  }
}

export function documentSnapshot(document: DocumentAst): DocumentSurfaceSnapshot {
  return {
    documentId: document.documentId,
    documentType: document.documentType,
    title: document.title,
    status: document.status,
    patientId: document.patientId,
    encounterId: document.encounterId,
    authorId: document.authorId,
    authoredAt: document.authoredAt,
    sections: document.sections.map((section) => ({
      sectionId: section.sectionId,
      heading: section.heading,
      text: section.blocks.map(blockText).join('\n'),
    })),
    addenda: document.addenda.map((addendum) => ({
      addendumId: addendum.addendumId,
      authoredAt: addendum.authoredAt,
      authorId: addendum.authorId,
      text: addendum.text,
    })),
  };
}

export function surfaceSnapshotsAgree(
  left: DocumentSurfaceSnapshot,
  right: DocumentSurfaceSnapshot,
): boolean {
  return (
    left.documentId === right.documentId &&
    left.documentType === right.documentType &&
    left.title === right.title &&
    left.status === right.status &&
    left.patientId === right.patientId &&
    left.encounterId === right.encounterId &&
    left.authorId === right.authorId &&
    sameInstant(left.authoredAt, right.authoredAt) &&
    left.sections.length === right.sections.length &&
    left.sections.every((section, index) => {
      const candidate = right.sections[index];
      return (
        candidate !== undefined &&
        section.sectionId === candidate.sectionId &&
        section.heading === candidate.heading &&
        normalizeSurfaceText(section.text) === normalizeSurfaceText(candidate.text)
      );
    }) &&
    left.addenda.length === right.addenda.length &&
    left.addenda.every((addendum, index) => {
      const candidate = right.addenda[index];
      return (
        candidate !== undefined &&
        addendum.addendumId === candidate.addendumId &&
        sameInstant(addendum.authoredAt, candidate.authoredAt) &&
        addendum.authorId === candidate.authorId &&
        normalizeSurfaceText(addendum.text) === normalizeSurfaceText(candidate.text)
      );
    })
  );
}
