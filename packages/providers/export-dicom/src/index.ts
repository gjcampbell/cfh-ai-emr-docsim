import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas } from '@napi-rs/canvas';

import type { DicomSecondaryCaptureArtifact, DicomWebElement } from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import {
  DicomExportProvider,
  type DicomSecondaryCaptureRequest,
} from '@synthetic-emr/provider-contracts';

const SOP_CLASS_UID = '1.2.840.10008.5.1.4.1.1.7' as const;
const TRANSFER_SYNTAX_UID = '1.2.840.10008.1.2.1' as const;
const IMPLEMENTATION_UID = '2.25.329800735698586629295641978511506172918';
const LONG_VR = new Set([
  'OB',
  'OD',
  'OF',
  'OL',
  'OV',
  'OW',
  'SQ',
  'SV',
  'UC',
  'UR',
  'UT',
  'UV',
  'UN',
]);

function uid(source: unknown): string {
  const hex = sha256(source).slice(0, 32);
  return `2.25.${BigInt(`0x${hex}`).toString(10)}`;
}

function ascii(value: string, vr: string): Buffer {
  const source = Buffer.from(value, 'ascii');
  if (source.length % 2 === 0) return source;
  return Buffer.concat([source, Buffer.from([vr === 'UI' ? 0 : 0x20])]);
}

function uint16(value: number): Buffer {
  const result = Buffer.alloc(2);
  result.writeUInt16LE(value);
  return result;
}

function uint32(value: number): Buffer {
  const result = Buffer.alloc(4);
  result.writeUInt32LE(value);
  return result;
}

function element(group: number, tag: number, vr: string, value: Buffer): Buffer {
  const header = Buffer.alloc(LONG_VR.has(vr) ? 12 : 8);
  header.writeUInt16LE(group, 0);
  header.writeUInt16LE(tag, 2);
  header.write(vr, 4, 2, 'ascii');
  if (LONG_VR.has(vr)) header.writeUInt32LE(value.length, 8);
  else header.writeUInt16LE(value.length, 6);
  return Buffer.concat([header, value]);
}

function textElement(group: number, tag: number, vr: string, value: string): Buffer {
  return element(group, tag, vr, ascii(value, vr));
}

function calibrationPixels(): Buffer {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 256, 256);
  gradient.addColorStop(0, '#1b2632');
  gradient.addColorStop(0.5, '#87919b');
  gradient.addColorStop(1, '#edf0f2');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  context.strokeStyle = 'rgba(255,255,255,0.45)';
  context.lineWidth = 1;
  for (let coordinate = 16; coordinate < 256; coordinate += 16) {
    context.beginPath();
    context.moveTo(coordinate, 0);
    context.lineTo(coordinate, 256);
    context.stroke();
    context.beginPath();
    context.moveTo(0, coordinate);
    context.lineTo(256, coordinate);
    context.stroke();
  }
  context.fillStyle = 'rgba(0,0,0,0.78)';
  context.fillRect(8, 89, 240, 78);
  context.fillStyle = '#ffffff';
  context.textAlign = 'center';
  context.font = 'bold 25px Arial';
  context.fillText('SYNTHETIC', 128, 121);
  context.font = 'bold 17px Arial';
  context.fillText('NOT DIAGNOSTIC', 128, 150);
  const rgba = context.getImageData(0, 0, 256, 256).data;
  const pixels = Buffer.alloc(256 * 256);
  for (let index = 0; index < pixels.length; index += 1) {
    const offset = index * 4;
    pixels[index] = Math.round(
      (rgba[offset] ?? 0) * 0.299 +
        (rgba[offset + 1] ?? 0) * 0.587 +
        (rgba[offset + 2] ?? 0) * 0.114,
    );
  }
  return pixels;
}

function dateTimeParts(value: string): { readonly date: string; readonly time: string } {
  const date = new Date(value);
  const digits = (number: number) => String(number).padStart(2, '0');
  return {
    date: `${date.getUTCFullYear()}${digits(date.getUTCMonth() + 1)}${digits(date.getUTCDate())}`,
    time: `${digits(date.getUTCHours())}${digits(date.getUTCMinutes())}${digits(date.getUTCSeconds())}`,
  };
}

interface ParsedElement {
  readonly vr: string;
  readonly value: Buffer;
}

function parseExplicitVr(bytes: Buffer): ReadonlyMap<string, ParsedElement> {
  const elements = new Map<string, ParsedElement>();
  let offset = 132;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) throw new Error('Truncated DICOM element header.');
    const group = bytes.readUInt16LE(offset);
    const tag = bytes.readUInt16LE(offset + 2);
    const vr = bytes.subarray(offset + 4, offset + 6).toString('ascii');
    const long = LONG_VR.has(vr);
    const headerLength = long ? 12 : 8;
    if (offset + headerLength > bytes.length) throw new Error('Truncated DICOM VR header.');
    const valueLength = long ? bytes.readUInt32LE(offset + 8) : bytes.readUInt16LE(offset + 6);
    const valueStart = offset + headerLength;
    const valueEnd = valueStart + valueLength;
    if (valueEnd > bytes.length) throw new Error('DICOM element value exceeds the file boundary.');
    const key =
      `${group.toString(16).padStart(4, '0')}${tag.toString(16).padStart(4, '0')}`.toUpperCase();
    elements.set(key, { vr, value: bytes.subarray(valueStart, valueEnd) });
    offset = valueEnd;
  }
  return elements;
}

function decodedText(elementValue: ParsedElement | undefined): string {
  return elementValue?.value.toString('ascii').replace(/[\0 ]+$/g, '') ?? '';
}

export function validateSecondaryCapturePart10(bytes: Buffer): readonly string[] {
  const errors: string[] = [];
  if (bytes.length < 132 || bytes.subarray(128, 132).toString('ascii') !== 'DICM') {
    return ['Missing DICOM Part 10 preamble.'];
  }
  let elements: ReadonlyMap<string, ParsedElement>;
  try {
    elements = parseExplicitVr(bytes);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  const expectedText: Readonly<Record<string, string>> = {
    '00020002': SOP_CLASS_UID,
    '00020010': TRANSFER_SYNTAX_UID,
    '00080016': SOP_CLASS_UID,
    '00080060': 'OT',
    '00080064': 'SYN',
    '00280004': 'MONOCHROME2',
    '00280301': 'YES',
  };
  for (const [tag, expected] of Object.entries(expectedText)) {
    if (decodedText(elements.get(tag)) !== expected) errors.push(`${tag} must equal ${expected}.`);
  }
  for (const tag of ['00020003', '00080018', '0020000D', '0020000E']) {
    if (!/^2\.25\.[0-9]+$/.test(decodedText(elements.get(tag)))) {
      errors.push(`${tag} must contain a deterministic 2.25 UID.`);
    }
  }
  const expectedUnsignedShorts: Readonly<Record<string, number>> = {
    '00280002': 1,
    '00280010': 256,
    '00280011': 256,
    '00280100': 8,
    '00280101': 8,
    '00280102': 7,
    '00280103': 0,
  };
  for (const [tag, expected] of Object.entries(expectedUnsignedShorts)) {
    const value = elements.get(tag)?.value;
    if (!value || value.length !== 2 || value.readUInt16LE(0) !== expected) {
      errors.push(`${tag} must contain US ${expected}.`);
    }
  }
  const pixelData = elements.get('7FE00010');
  if (pixelData?.vr !== 'OB' || pixelData.value.length !== 256 * 256) {
    errors.push('7FE00010 must contain 256x256 8-bit OB Pixel Data.');
  }
  if (decodedText(elements.get('00020003')) !== decodedText(elements.get('00080018'))) {
    errors.push('File Meta and dataset SOP Instance UIDs must agree.');
  }
  return errors;
}

export class ExplicitVrLittleEndianDicomProvider extends DicomExportProvider {
  override async generate(
    request: DicomSecondaryCaptureRequest,
  ): Promise<DicomSecondaryCaptureArtifact> {
    const encounter = request.ledger.encounters.find(
      (candidate) => candidate.encounterId === request.encounterId,
    );
    if (!encounter) throw new Error(`Unknown encounter ${request.encounterId}.`);
    const sourceLedgerContentHash = sha256(request.ledger);
    const identity = {
      ledgerId: request.ledger.ledgerId,
      encounterId: request.encounterId,
      seed: request.seed,
    };
    const studyInstanceUid = uid({ ...identity, level: 'study' });
    const seriesInstanceUid = uid({ ...identity, level: 'series' });
    const sopInstanceUid = uid({ ...identity, level: 'instance' });
    const { date, time } = dateTimeParts(request.generatedAt);
    const birthDate = request.ledger.patient.birthDate.replaceAll('-', '');
    const sex =
      request.ledger.patient.sexAtBirth === 'female'
        ? 'F'
        : request.ledger.patient.sexAtBirth === 'male'
          ? 'M'
          : 'O';

    const fileMetaElements = [
      element(0x0002, 0x0001, 'OB', Buffer.from([0, 1])),
      textElement(0x0002, 0x0002, 'UI', SOP_CLASS_UID),
      textElement(0x0002, 0x0003, 'UI', sopInstanceUid),
      textElement(0x0002, 0x0010, 'UI', TRANSFER_SYNTAX_UID),
      textElement(0x0002, 0x0012, 'UI', IMPLEMENTATION_UID),
      textElement(0x0002, 0x0013, 'SH', 'SYNEMR_010'),
    ];
    const pixels = calibrationPixels();
    const datasetElements = [
      textElement(0x0008, 0x0008, 'CS', 'DERIVED\\SECONDARY'),
      textElement(0x0008, 0x0012, 'DA', date),
      textElement(0x0008, 0x0013, 'TM', time),
      textElement(0x0008, 0x0016, 'UI', SOP_CLASS_UID),
      textElement(0x0008, 0x0018, 'UI', sopInstanceUid),
      textElement(0x0008, 0x0020, 'DA', date),
      textElement(0x0008, 0x0023, 'DA', date),
      textElement(0x0008, 0x0030, 'TM', time),
      textElement(0x0008, 0x0033, 'TM', time),
      textElement(0x0008, 0x0050, 'SH', `SYN-${request.seed}`.slice(0, 16)),
      textElement(0x0008, 0x0060, 'CS', 'OT'),
      textElement(0x0008, 0x0064, 'CS', 'SYN'),
      textElement(0x0008, 0x0070, 'LO', 'Synthetic EMR Factory'),
      textElement(0x0008, 0x0090, 'PN', ''),
      textElement(0x0008, 0x1030, 'LO', 'SYNTHETIC CALIBRATION - NOT DIAGNOSTIC'),
      textElement(0x0008, 0x103e, 'LO', 'SYNTHETIC SECONDARY CAPTURE'),
      textElement(
        0x0008,
        0x2111,
        'ST',
        'Generated calibration image. No diagnostic interpretation or real patient data.',
      ),
      textElement(0x0010, 0x0010, 'PN', 'SYNTHETIC^PATIENT'),
      textElement(0x0010, 0x0020, 'LO', request.ledger.patient.patientId),
      textElement(0x0010, 0x0030, 'DA', birthDate),
      textElement(0x0010, 0x0040, 'CS', sex),
      textElement(0x0020, 0x000d, 'UI', studyInstanceUid),
      textElement(0x0020, 0x000e, 'UI', seriesInstanceUid),
      textElement(0x0020, 0x0010, 'SH', 'SYNTHETIC'),
      textElement(0x0020, 0x0011, 'IS', '1'),
      textElement(0x0020, 0x0013, 'IS', '1'),
      textElement(0x0020, 0x0020, 'CS', ''),
      element(0x0028, 0x0002, 'US', uint16(1)),
      textElement(0x0028, 0x0004, 'CS', 'MONOCHROME2'),
      element(0x0028, 0x0010, 'US', uint16(256)),
      element(0x0028, 0x0011, 'US', uint16(256)),
      element(0x0028, 0x0100, 'US', uint16(8)),
      element(0x0028, 0x0101, 'US', uint16(8)),
      element(0x0028, 0x0102, 'US', uint16(7)),
      element(0x0028, 0x0103, 'US', uint16(0)),
      textElement(0x0028, 0x0301, 'CS', 'YES'),
      element(0x7fe0, 0x0010, 'OB', pixels),
    ];
    const fileMetaLength = fileMetaElements.reduce((sum, value) => sum + value.length, 0);
    const preamble = Buffer.alloc(132);
    preamble.write('DICM', 128, 4, 'ascii');
    const bytes = Buffer.concat([
      preamble,
      element(0x0002, 0x0000, 'UL', uint32(fileMetaLength)),
      ...fileMetaElements,
      ...datasetElements,
    ]);
    const dicomErrors = validateSecondaryCapturePart10(bytes);
    if (dicomErrors.length)
      throw new Error(`DICOM profile validation failed: ${dicomErrors.join(' ')}`);
    await mkdir(path.dirname(request.outputPath), { recursive: true });
    await writeFile(request.outputPath, bytes);

    const bulkDataUri = `urn:synthetic-emr:dicom:${sopInstanceUid}:pixel-data`;
    const dicomWebMetadata: Readonly<Record<string, DicomWebElement>> = {
      '00080008': { vr: 'CS', Value: ['DERIVED', 'SECONDARY'] },
      '00080016': { vr: 'UI', Value: [SOP_CLASS_UID] },
      '00080018': { vr: 'UI', Value: [sopInstanceUid] },
      '00080012': { vr: 'DA', Value: [date] },
      '00080013': { vr: 'TM', Value: [time] },
      '00080020': { vr: 'DA', Value: [date] },
      '00080030': { vr: 'TM', Value: [time] },
      '00080023': { vr: 'DA', Value: [date] },
      '00080033': { vr: 'TM', Value: [time] },
      '00080060': { vr: 'CS', Value: ['OT'] },
      '00080064': { vr: 'CS', Value: ['SYN'] },
      '00080070': { vr: 'LO', Value: ['Synthetic EMR Factory'] },
      '00100010': { vr: 'PN', Value: [{ Alphabetic: 'SYNTHETIC^PATIENT' }] },
      '00100020': { vr: 'LO', Value: [request.ledger.patient.patientId] },
      '0020000D': { vr: 'UI', Value: [studyInstanceUid] },
      '0020000E': { vr: 'UI', Value: [seriesInstanceUid] },
      '00200010': { vr: 'SH', Value: ['SYNTHETIC'] },
      '00280002': { vr: 'US', Value: [1] },
      '00280004': { vr: 'CS', Value: ['MONOCHROME2'] },
      '00280010': { vr: 'US', Value: [256] },
      '00280011': { vr: 'US', Value: [256] },
      '00280100': { vr: 'US', Value: [8] },
      '00280301': { vr: 'CS', Value: ['YES'] },
      '7FE00010': { vr: 'OB', BulkDataURI: bulkDataUri },
    };
    return {
      artifactId: syntheticId('artifact', { ...identity, type: 'dicom-secondary-capture' }),
      relativePath: request.relativePath,
      contentHash: createHash('sha256').update(bytes).digest('hex'),
      sopClassUid: SOP_CLASS_UID,
      transferSyntaxUid: TRANSFER_SYNTAX_UID,
      studyInstanceUid,
      seriesInstanceUid,
      sopInstanceUid,
      modality: 'OT',
      conversionType: 'SYN',
      rows: 256,
      columns: 256,
      bitsAllocated: 8,
      photometricInterpretation: 'MONOCHROME2',
      patientId: request.ledger.patient.patientId,
      episodeId: request.ledger.episode.episodeId,
      encounterId: encounter.encounterId,
      sourceLedgerContentHash,
      generatedAt: request.generatedAt,
      synthetic: true,
      diagnosticUse: false,
      burnedInAnnotation: 'YES',
      syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE',
      fhirLinks: {
        imagingStudyId: syntheticId('imaging-study', identity),
        diagnosticReportId: syntheticId('diagnostic-report', identity),
        documentReferenceId: syntheticId('dicom-document-reference', identity),
      },
      dicomWebMetadata,
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      calibrationPixels();
      return { healthy: true, detail: 'Explicit VR Little Endian DICOM export is available.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
