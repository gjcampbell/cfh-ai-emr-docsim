export interface ZipArchiveEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

const utf8Flag = 0x0800;
const storedMethod = 0;
const dosMidnight = 0;
const dosJanuaryFirst1980 = 0x0021;

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const value of bytes) crc = crcTable[(crc ^ value) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function archiveName(value: string): string {
  const normalized = value.replaceAll('\\', '/');
  const segments = normalized.split('/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`ZIP entry path is unsafe: ${value}`);
  }
  return normalized;
}

function localHeader(name: Buffer, bytes: Uint8Array, crc: number): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(utf8Flag, 6);
  header.writeUInt16LE(storedMethod, 8);
  header.writeUInt16LE(dosMidnight, 10);
  header.writeUInt16LE(dosJanuaryFirst1980, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(bytes.byteLength, 18);
  header.writeUInt32LE(bytes.byteLength, 22);
  header.writeUInt16LE(name.byteLength, 26);
  header.writeUInt16LE(0, 28);
  return header;
}

function centralHeader(name: Buffer, bytes: Uint8Array, crc: number, localOffset: number): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(utf8Flag, 8);
  header.writeUInt16LE(storedMethod, 10);
  header.writeUInt16LE(dosMidnight, 12);
  header.writeUInt16LE(dosJanuaryFirst1980, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(bytes.byteLength, 20);
  header.writeUInt32LE(bytes.byteLength, 24);
  header.writeUInt16LE(name.byteLength, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(localOffset, 42);
  return header;
}

export function createZipArchive(entries: readonly ZipArchiveEntry[]): Uint8Array {
  if (entries.length === 0) throw new Error('A ZIP archive requires at least one entry.');
  if (entries.length > 0xffff) throw new Error('ZIP64 archives are not supported.');

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  const names = new Set<string>();
  let localOffset = 0;

  for (const entry of entries) {
    const safeName = archiveName(entry.name);
    if (names.has(safeName)) throw new Error(`ZIP entry path is duplicated: ${safeName}`);
    names.add(safeName);
    const name = Buffer.from(safeName, 'utf8');
    const bytes = Buffer.from(entry.bytes);
    const crc = crc32(bytes);
    const local = localHeader(name, bytes, crc);
    localParts.push(local, name, bytes);
    centralParts.push(centralHeader(name, bytes, crc, localOffset), name);
    localOffset += local.byteLength + name.byteLength + bytes.byteLength;
    if (localOffset > 0xffffffff) throw new Error('ZIP64 archives are not supported.');
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.byteLength, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}
