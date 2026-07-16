import { randomBytes } from 'node:crypto';

import type { ServiceTelemetryEvent } from '@synthetic-emr/contracts';
import { TelemetryProvider } from '@synthetic-emr/provider-contracts';

function attribute(value: boolean | number | string): Record<string, unknown> {
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  return { stringValue: value };
}

function unixNano(instant: string): string {
  return String(BigInt(Date.parse(instant)) * 1_000_000n);
}

export class OtlpHttpTelemetryProvider extends TelemetryProvider {
  private readonly tracesUrl: string;
  private lastFailure: string | null = null;

  public constructor(
    endpoint: string,
    private readonly serviceName: string,
    private readonly fetchImplementation: typeof fetch = fetch,
  ) {
    super();
    this.tracesUrl = `${endpoint.replace(/\/$/, '')}/v1/traces`;
  }

  override async record(event: ServiceTelemetryEvent): Promise<void> {
    const attributes = {
      'synthetic.event.id': event.eventId,
      'synthetic.tenant.id': event.tenantId,
      'synthetic.workspace.id': event.workspaceId,
      'synthetic.correlation.id': event.correlationId,
      'synthetic.data_classification': event.dataClassification,
      ...Object.fromEntries(
        Object.entries(event.attributes).map(([key, value]) => [`synthetic.${key}`, value]),
      ),
    };
    const time = unixNano(event.occurredAt);
    const payload = {
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: this.serviceName } },
              { key: 'service.version', value: { stringValue: '0.7.0' } },
              {
                key: 'synthetic.data_classification',
                value: { stringValue: 'operational-metadata' },
              },
            ],
          },
          scopeSpans: [
            {
              scope: { name: 'synthetic-emr-service', version: '0.7.0' },
              spans: [
                {
                  traceId: randomBytes(16).toString('hex'),
                  spanId: randomBytes(8).toString('hex'),
                  name: `synthetic-emr.${event.operation}`,
                  kind: 1,
                  startTimeUnixNano: time,
                  endTimeUnixNano: time,
                  attributes: Object.entries(attributes).map(([key, value]) => ({
                    key,
                    value: attribute(value),
                  })),
                  status: { code: 1 },
                },
              ],
            },
          ],
        },
      ],
    };
    try {
      const response = await this.fetchImplementation(this.tracesUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5_000),
      });
      this.lastFailure = response.ok
        ? null
        : `OpenTelemetry collector rejected a span with HTTP ${response.status}.`;
    } catch (error) {
      this.lastFailure = error instanceof Error ? error.message : String(error);
    }
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    if (this.lastFailure) return { healthy: false, detail: this.lastFailure };
    return {
      healthy: true,
      detail: `OTLP/HTTP JSON telemetry is configured for ${this.tracesUrl}.`,
    };
  }
}
