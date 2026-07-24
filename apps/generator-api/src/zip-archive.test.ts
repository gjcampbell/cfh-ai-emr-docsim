import { describe, expect, it } from 'vitest';

import { createZipArchive } from './zip-archive.js';

describe('createZipArchive', () => {
  it('creates a deterministic stored ZIP with safe named entries', () => {
    const archive = Buffer.from(
      createZipArchive([
        { name: 'documents/pdf/one.pdf', bytes: Buffer.from('one') },
        { name: 'documents/pdf/two.pdf', bytes: Buffer.from('two') },
      ]),
    );

    expect(archive.readUInt32LE(0)).toBe(0x04034b50);
    expect(archive.includes(Buffer.from('documents/pdf/one.pdf'))).toBe(true);
    expect(archive.includes(Buffer.from('documents/pdf/two.pdf'))).toBe(true);
    expect(archive.readUInt32LE(archive.byteLength - 22)).toBe(0x06054b50);
    expect(archive.readUInt16LE(archive.byteLength - 12)).toBe(2);
    expect(
      createZipArchive([{ name: 'documents/pdf/one.pdf', bytes: Buffer.from('one') }]),
    ).toEqual(createZipArchive([{ name: 'documents/pdf/one.pdf', bytes: Buffer.from('one') }]));
  });

  it('rejects traversal and duplicate paths', () => {
    expect(() => createZipArchive([{ name: '../outside.pdf', bytes: Buffer.from('no') }])).toThrow(
      'unsafe',
    );
    expect(() =>
      createZipArchive([
        { name: 'documents/one.pdf', bytes: Buffer.from('one') },
        { name: 'documents/one.pdf', bytes: Buffer.from('two') },
      ]),
    ).toThrow('duplicated');
  });
});
