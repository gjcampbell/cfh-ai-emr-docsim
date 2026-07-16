import { createHash } from 'node:crypto';

import type {
  CaseLedger,
  CcdaDocumentExport,
  DocumentAst,
  DocumentSurfaceSnapshot,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';

import { documentExportMapping } from './mappings.js';
import { blockText } from './surface.js';

const SYNTHETIC_ID_ROOT = `2.25.${BigInt(`0x${sha256('synthetic-emr-factory-id-root').slice(0, 30)}`).toString(10)}`;
const LOINC_OID = '2.16.840.1.113883.6.1';
const US_REALM_HEADER = '2.16.840.1.113883.10.20.22.1.1';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function paragraph(value: string): string {
  return `<paragraph>${escapeXml(value).replaceAll('\n', '<br/>')}</paragraph>`;
}

function cdaTime(value: string): string {
  const matched =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!matched) throw new Error(`C-CDA requires an ISO date-time with offset: ${value}.`);
  const [, year, month, day, hour, minute, second, zone] = matched;
  const normalizedZone = zone === 'Z' ? '+0000' : zone!.replace(':', '');
  return `${year}${month}${day}${hour}${minute}${second}${normalizedZone}`;
}

function isoTime(value: string): string {
  const matched = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})([+-]\d{2})(\d{2})$/.exec(value);
  if (!matched) return '';
  const [, year, month, day, hour, minute, second, offsetHour, offsetMinute] = matched;
  return `${year}-${month}-${day}T${hour}:${minute}:${second}${offsetHour}:${offsetMinute}`;
}

function assignedAuthor(actorId: string, displayName: string): string {
  return `<assignedAuthor><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(actorId)}"/><assignedPerson><name><given>${escapeXml(displayName)}</given></name></assignedPerson></assignedAuthor>`;
}

function assignedEntity(actorId: string, displayName: string): string {
  return `<assignedEntity><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(actorId)}"/><assignedPerson><name><given>${escapeXml(displayName)}</given></name></assignedPerson></assignedEntity>`;
}

function sectionXml(document: DocumentAst): string {
  const sections = document.sections.map(
    (section) =>
      `<component><section><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(section.sectionId)}"/><code nullFlavor="UNK"/><title>${escapeXml(section.heading)}</title><text>${paragraph(section.blocks.map(blockText).join('\n'))}</text></section></component>`,
  );
  const addenda = document.addenda.map(
    (addendum) =>
      `<component><section><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(addendum.addendumId)}"/><code nullFlavor="UNK"/><title>Addendum</title><text>${paragraph(addendum.text)}</text><entry><act classCode="ACT" moodCode="EVN"><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(addendum.addendumId)}"/><code nullFlavor="UNK"/><effectiveTime value="${cdaTime(addendum.authoredAt)}"/><author><time value="${cdaTime(addendum.authoredAt)}"/>${assignedAuthor(addendum.authorId, addendum.authorId)}</author></act></entry></section></component>`,
  );
  const syntheticNotice = `<component><section><id root="${SYNTHETIC_ID_ROOT}" extension="synthetic-data-notice"/><code nullFlavor="UNK"/><title>Synthetic Data Notice</title><text>${paragraph(document.watermark)}</text></section></component>`;
  return [syntheticNotice, ...sections, ...addenda].join('');
}

export function projectCcdaDocument(
  ledger: CaseLedger,
  document: DocumentAst,
): CcdaDocumentExport | null {
  const mapping = documentExportMapping(document).ccda;
  if (!mapping) return null;
  const author = ledger.staff.find((candidate) => candidate.actorId === document.authorId);
  const encounter = ledger.encounters.find(
    (candidate) => candidate.encounterId === document.encounterId,
  );
  if (!author || !encounter) {
    throw new Error(`C-CDA source references do not resolve for ${document.documentId}.`);
  }
  const gender =
    ledger.patient.sexAtBirth === 'female'
      ? { code: 'F', display: 'Female' }
      : ledger.patient.sexAtBirth === 'male'
        ? { code: 'M', display: 'Male' }
        : { code: 'UN', display: 'Undifferentiated' };
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ClinicalDocument xmlns="urn:hl7-org:v3">
  <realmCode code="US"/>
  <typeId root="2.16.840.1.113883.1.3" extension="POCD_HD000040"/>
  <templateId root="${US_REALM_HEADER}" extension="2015-08-01"/>
  <templateId root="${mapping.templateId}" extension="2015-08-01"/>
  <id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(document.documentId)}"/>
  <code code="${mapping.loincCode}" codeSystem="${LOINC_OID}" codeSystemName="LOINC" displayName="${escapeXml(mapping.display)}"/>
  <title>${escapeXml(document.title)}</title>
  <effectiveTime value="${cdaTime(document.authoredAt)}"/>
  <confidentialityCode code="N" codeSystem="2.16.840.1.113883.5.25" displayName="Normal"/>
  <languageCode code="en-US"/>
  <setId root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(document.documentId)}-set"/>
  <versionNumber value="${document.status === 'amended' ? '2' : '1'}"/>
  <recordTarget><patientRole>
    <id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(ledger.patient.patientId)}"/>
    <addr use="HP"><streetAddressLine>${escapeXml(ledger.patient.address.line1)}</streetAddressLine><city>${escapeXml(ledger.patient.address.city)}</city><state>${escapeXml(ledger.patient.address.state)}</state><postalCode>${escapeXml(ledger.patient.address.postalCode)}</postalCode><country>US</country></addr>
    <telecom use="HP" value="tel:${escapeXml(ledger.patient.contact.phone)}"/>
    <patient><name><given>${escapeXml(ledger.patient.displayName)}</given></name><administrativeGenderCode code="${gender.code}" codeSystem="2.16.840.1.113883.5.1" displayName="${gender.display}"/><birthTime value="${ledger.patient.birthDate.replaceAll('-', '')}"/></patient>
  </patientRole></recordTarget>
  <author><time value="${cdaTime(document.authoredAt)}"/>${assignedAuthor(author.actorId, author.displayName)}</author>
  <custodian><assignedCustodian><representedCustodianOrganization><id root="${SYNTHETIC_ID_ROOT}" extension="synthetic-emr-factory"/><name>Synthetic EMR Factory</name></representedCustodianOrganization></assignedCustodian></custodian>
  <documentationOf><serviceEvent classCode="PCPR"><effectiveTime><low value="${cdaTime(encounter.occurredAt)}"/><high value="${cdaTime(encounter.authoredAt)}"/></effectiveTime><performer typeCode="PRF">${assignedEntity(author.actorId, author.displayName)}</performer></serviceEvent></documentationOf>
  <componentOf><encompassingEncounter><id root="${SYNTHETIC_ID_ROOT}" extension="${escapeXml(encounter.encounterId)}"/><effectiveTime value="${cdaTime(encounter.occurredAt)}"/></encompassingEncounter></componentOf>
  <component><structuredBody>${sectionXml(document)}</structuredBody></component>
</ClinicalDocument>
`;
  return {
    schemaVersion: '1.0',
    documentId: document.documentId,
    documentType: document.documentType,
    mediaType: 'application/xml',
    targetRelease: 'C-CDA R2.1',
    usRealmHeaderTemplateId: US_REALM_HEADER,
    templateId: mapping.templateId,
    templateExtension: '2015-08-01',
    templateName: mapping.templateName,
    loincCode: mapping.loincCode,
    xml,
    xmlContentHash: createHash('sha256').update(xml, 'utf8').digest('hex'),
    synthetic: true,
    watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
  };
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

function capture(value: string, expression: RegExp): string {
  return decodeXml(expression.exec(value)?.[1] ?? '');
}

function rawCapture(value: string, expression: RegExp): string {
  return expression.exec(value)?.[1] ?? '';
}

export function ccdaDocumentSnapshot(value: CcdaDocumentExport): DocumentSurfaceSnapshot {
  const xml = value.xml;
  const headerBeforePatient = xml.slice(0, xml.indexOf('<recordTarget>'));
  const patientBlock = rawCapture(xml, /<recordTarget>([\s\S]*?)<\/recordTarget>/);
  const authorBlock = rawCapture(xml, /<author>([\s\S]*?)<\/author>/);
  const encounterBlock = rawCapture(xml, /<componentOf>([\s\S]*?)<\/componentOf>/);
  const version = capture(headerBeforePatient, /<versionNumber value="([^"]+)"\/>/);
  const sections: DocumentSurfaceSnapshot['sections'][number][] = [];
  const addenda: DocumentSurfaceSnapshot['addenda'][number][] = [];
  const structuredBody = /<structuredBody>([\s\S]*?)<\/structuredBody>/.exec(xml)?.[1] ?? '';
  for (const matched of structuredBody.matchAll(/<section>([\s\S]*?)<\/section>/g)) {
    const section = matched[1] ?? '';
    const sectionId = capture(section, /<id[^>]+extension="([^"]+)"\/>/);
    const title = capture(section, /<title>([\s\S]*?)<\/title>/);
    const text = capture(section, /<text>([\s\S]*?)<\/text>/);
    if (sectionId === 'synthetic-data-notice') continue;
    if (title === 'Addendum') {
      const entry = /<entry>([\s\S]*?)<\/entry>/.exec(section)?.[1] ?? '';
      addenda.push({
        addendumId: sectionId,
        authoredAt: isoTime(capture(entry, /<effectiveTime value="([^"]+)"\/>/)),
        authorId: capture(entry, /<assignedAuthor><id[^>]+extension="([^"]+)"\/>/),
        text,
      });
    } else {
      sections.push({ sectionId, heading: title, text });
    }
  }
  return {
    documentId: capture(headerBeforePatient, /<id[^>]+extension="([^"]+)"\/>/),
    documentType: value.documentType,
    title: capture(headerBeforePatient, /<title>([\s\S]*?)<\/title>/),
    status: version === '2' ? 'amended' : 'final',
    patientId: capture(patientBlock, /<id[^>]+extension="([^"]+)"\/>/),
    encounterId: capture(encounterBlock, /<id[^>]+extension="([^"]+)"\/>/),
    authorId: capture(authorBlock, /<assignedAuthor><id[^>]+extension="([^"]+)"\/>/),
    authoredAt: isoTime(capture(headerBeforePatient, /<effectiveTime value="([^"]+)"\/>/)),
    sections,
    addenda,
  };
}

function wellFormedXml(xml: string): boolean {
  const stack: string[] = [];
  const withoutDeclaration = xml.replace(/^<\?xml[^?]+\?>/, '');
  for (const match of withoutDeclaration.matchAll(/<([^>]+)>/g)) {
    const token = match[1]?.trim() ?? '';
    if (!token || token.startsWith('!') || token.endsWith('/')) continue;
    if (token.startsWith('/')) {
      const expected = token.slice(1).trim();
      if (stack.pop() !== expected) return false;
    } else {
      stack.push(token.split(/\s+/)[0] ?? '');
    }
  }
  return stack.length === 0;
}

export function validateCcdaDocumentProfile(value: CcdaDocumentExport): readonly string[] {
  const errors: string[] = [];
  const xml = value.xml;
  if (!wellFormedXml(xml)) errors.push('C-CDA XML is not well formed.');
  const requiredFragments = [
    '<ClinicalDocument xmlns="urn:hl7-org:v3">',
    `<templateId root="${US_REALM_HEADER}" extension="2015-08-01"/>`,
    `<templateId root="${value.templateId}" extension="${value.templateExtension}"/>`,
    `<code code="${value.loincCode}" codeSystem="${LOINC_OID}"`,
    `<id root="${SYNTHETIC_ID_ROOT}" extension="${value.documentId}"/>`,
    '<recordTarget>',
    '<author>',
    '<custodian>',
    '<component><structuredBody>',
    'SYNTHETIC - NOT FOR CLINICAL USE',
  ];
  for (const fragment of requiredFragments) {
    if (!xml.includes(fragment))
      errors.push(`C-CDA required profile fragment is missing: ${fragment}`);
  }
  const actualHash = createHash('sha256').update(xml, 'utf8').digest('hex');
  if (actualHash !== value.xmlContentHash) errors.push('C-CDA XML content hash does not match.');
  return errors;
}
