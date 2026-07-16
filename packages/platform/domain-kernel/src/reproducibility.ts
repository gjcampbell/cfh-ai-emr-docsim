import { createHash } from 'node:crypto';

type JsonPrimitive = boolean | null | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

function normalize(value: unknown): JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError('Non-finite numbers cannot be hashed as canonical JSON.');
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nested]) => nested !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, normalize(nested)]),
    );
  }
  throw new TypeError(`Unsupported canonical JSON value: ${typeof value}`);
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(normalize(value));
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(stableStringify(value), 'utf8').digest('hex');
}

export function deriveSubseed(seed: number, namespace: string): number {
  const digest = sha256({ seed, namespace });
  return Number.parseInt(digest.slice(0, 12), 16);
}

export function syntheticId(namespace: string, source: unknown): string {
  const safeNamespace = namespace.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return `syn-${safeNamespace}-${sha256(source).slice(0, 12)}`;
}

export abstract class Clock {
  abstract now(): string;
}

export class ControlledClock extends Clock {
  public constructor(private readonly instant: string) {
    super();
    if (Number.isNaN(Date.parse(instant))) {
      throw new TypeError(`Invalid controlled clock instant: ${instant}`);
    }
  }

  override now(): string {
    return this.instant;
  }
}
