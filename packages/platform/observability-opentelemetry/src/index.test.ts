import { describe, expect, it } from 'vitest';

import { OtlpHttpTelemetryProvider } from './index.js';

describe('OTLP HTTP telemetry', () => {
  it('exports only the typed operational event envelope', async () => {
    const calls: { readonly input: string | URL | Request; readonly init?: RequestInit }[] = [];
    const send: typeof fetch = async (input, init) => {
      calls.push({ input, ...(init === undefined ? {} : { init }) });
      return new Response('{}', { status: 200 });
    };
    const provider = new OtlpHttpTelemetryProvider(
      'https://telemetry.synthetic.example',
      'synthetic-emr-test',
      send,
    );
    await provider.record({
      eventId: 'syn-telemetry-test',
      tenantId: 'syn-tenant-telemetry-test',
      workspaceId: 'syn-workspace-default',
      operation: 'work-completed',
      occurredAt: '2026-07-16T12:00:00.000Z',
      correlationId: 'syn-run-telemetry-test',
      attributes: { workItemId: 'syn-work-item-telemetry-test', runCount: 6 },
      dataClassification: 'operational-metadata',
    });
    expect(calls).toHaveLength(1);
    const request = calls[0]!;
    expect(request.input).toBe('https://telemetry.synthetic.example/v1/traces');
    const payload = JSON.parse(String(request.init?.body)) as unknown;
    const serialized = JSON.stringify(payload);
    expect(serialized).toContain('synthetic-emr.work-completed');
    expect(serialized).toContain('operational-metadata');
    expect(serialized).not.toContain('patient');
    expect(serialized).not.toContain('scenario');
  });
});
