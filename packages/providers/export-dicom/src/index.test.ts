import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { CaseLedger } from '@synthetic-emr/contracts';

import { ExplicitVrLittleEndianDicomProvider, validateSecondaryCapturePart10 } from './index.js';

const directory = path.join(tmpdir(), `synthetic-emr-dicom-${process.pid}`);

const ledger: CaseLedger = {
  ledgerId: 'syn-ledger-test',
  scenarioId: 'SYNTHETIC-DICOM-TEST',
  seed: 42,
  synthetic: true,
  patient: {
    patientId: 'syn-patient-test',
    synthetic: true,
    displayName: 'Synthetic Patient',
    birthDate: '1950-01-01',
    sexAtBirth: 'female',
    address: {
      line1: '100 Synthetic Way',
      city: 'Example',
      state: 'IL',
      postalCode: '60000',
      country: 'US',
    },
    contact: { phone: '+1-555-0100', email: 'synthetic@patient.example' },
  },
  episode: {
    episodeId: 'syn-episode-test',
    program: 'home-health',
    careSetting: 'home',
    startAt: '2026-01-01T00:00:00.000Z',
    endAt: '2026-02-01T00:00:00.000Z',
    primaryCondition: { conceptId: 'synthetic', display: 'Synthetic condition' },
  },
  encounters: [
    {
      encounterId: 'syn-encounter-test',
      episodeId: 'syn-episode-test',
      type: 'documentation-event',
      occurredAt: '2026-01-02T00:00:00.000Z',
      authoredAt: '2026-01-02T00:00:00.000Z',
    },
  ],
  staff: [],
  actorKnowledge: [],
  clinicalReality: [],
  expectedRecordState: {
    stateId: 'syn-state-test',
    effectiveAt: '2026-01-02T00:00:00.000Z',
    surfaces: [],
  },
};

afterEach(async () => rm(directory, { recursive: true, force: true }));

describe('ExplicitVrLittleEndianDicomProvider', () => {
  it('writes a deterministic, internally valid, non-diagnostic Secondary Capture file', async () => {
    const provider = new ExplicitVrLittleEndianDicomProvider();
    const request = {
      ledger,
      encounterId: 'syn-encounter-test',
      generatedAt: '2026-01-02T12:34:56.000Z',
      seed: 1234,
      relativePath: 'imaging/synthetic-calibration.dcm',
    } as const;
    const first = await provider.generate({
      ...request,
      outputPath: path.join(directory, 'first.dcm'),
    });
    const second = await provider.generate({
      ...request,
      outputPath: path.join(directory, 'second.dcm'),
    });
    const firstBytes = await readFile(path.join(directory, 'first.dcm'));
    const secondBytes = await readFile(path.join(directory, 'second.dcm'));

    expect(firstBytes).toEqual(secondBytes);
    expect(validateSecondaryCapturePart10(firstBytes)).toEqual([]);
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      sopClassUid: '1.2.840.10008.5.1.4.1.1.7',
      transferSyntaxUid: '1.2.840.10008.1.2.1',
      modality: 'OT',
      conversionType: 'SYN',
      diagnosticUse: false,
      burnedInAnnotation: 'YES',
      synthetic: true,
    });
    expect(first.dicomWebMetadata['7FE00010']?.BulkDataURI).toContain(first.sopInstanceUid);
  });
});
