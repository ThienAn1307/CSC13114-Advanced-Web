// Traces (A7, team-split.md): one trace from the HTTP request through the queue, the sandbox, the
// hard rules and each model call to the stored verdict. The context crosses the queue as a W3C
// `traceparent` string in the job's row, so a job that another worker takes over keeps its trace.
//
// No span attribute may hold source code, a prompt, a constraint's text or anything that names a
// student: only ids, codes, counts, the model's name, tokens and cost.
import { context, propagation, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Attributes, Context, Span } from '@opentelemetry/api';
import type { HttpInstrumentationConfig } from '@opentelemetry/instrumentation-http';
import type { Service } from './logger.js';

const tracer = () => trace.getTracer('leetkob');

/** The `traceparent` of the active span, to store with a job; null when nothing is traced. */
export function currentTraceParent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
}

/** The context a worker continues from a stored `traceparent`; a fresh one when there is none. */
export function contextFrom(traceParent: string | null | undefined): Context {
  if (!traceParent) return ROOT_CONTEXT;
  return propagation.extract(ROOT_CONTEXT, { traceparent: traceParent });
}

/**
 * Runs `work` inside a span that is the active one while it runs. A failure marks the span as an
 * error without its message, which may quote source code or a prompt.
 */
export async function inSpan<T>(
  name: string,
  attributes: Attributes,
  work: (span: Span) => Promise<T>,
): Promise<T> {
  return tracer().startActiveSpan(name, { attributes }, async (span) => {
    try {
      return await work(span);
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

/** A span that already happened: the time a job waited in the queue, from `since` to now. */
export function recordWait(name: string, parent: Context, since: Date | undefined): void {
  if (!since) return;
  tracer().startSpan(name, { startTime: since }, parent).end();
}

const SAFE_SEGMENT =
  /^(?:[a-z]+(?:-[a-z]+)*|v\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * The URL attributes of an incoming request's span: the path with every segment that is not a word
 * or a UUID replaced by `:param`, and no query string. A path or a query could hold an email.
 */
export function incomingUrlAttributes(url: string | undefined): Attributes {
  const path = (url ?? '/').split('?')[0]!;
  const scrubbed = path
    .split('/')
    .map((segment) => (segment === '' || SAFE_SEGMENT.test(segment) ? segment : ':param'))
    .join('/');
  return { 'url.path': scrubbed, 'url.query': undefined };
}

/**
 * How the http instrumentation runs in production, and in the API's trace test: no headers or
 * bodies (the defaults), the path and query scrubbed, and neither the client's address (the first
 * X-Forwarded-For entry, which behind Caddy is the student's own) nor the user agent.
 */
export const httpConfig: HttpInstrumentationConfig = {
  startIncomingSpanHook: (request) => ({
    ...incomingUrlAttributes(request.url),
    'client.address': undefined,
    'user_agent.original': undefined,
  }),
};

let stop: (() => Promise<void>) | undefined;

/**
 * Sends the spans and metrics still in memory, then stops the SDK. Does nothing when tracing was
 * never started. Called on the way out: `beforeExit` alone is not enough, because Nest ends the
 * API by signalling itself after its shutdown hooks, and that event then never fires.
 */
export async function stopTracing(): Promise<void> {
  const stopping = stop;
  stop = undefined;
  await stopping?.().catch(() => undefined);
}

/**
 * Starts the OpenTelemetry Node SDK for one service: http and pg instrumentation, spans,
 * metrics and logs exported over OTLP/HTTP to `GRAFANA_OTLP_ENDPOINT` (Grafana Alloy on the VM, A8). Without that variable
 * nothing is started and nothing fails; the helpers above then do nothing.
 *
 * Call it before the app's own modules are imported (entry files import them dynamically after),
 * so the ESM hook can instrument `node:http` and `pg` as they load.
 */
export async function startTracing(
  service: Service,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const endpoint = env.GRAFANA_OTLP_ENDPOINT?.trim();
  if (!endpoint) return;
  const { register } = await import('node:module');
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  const [
    { NodeSDK },
    { OTLPTraceExporter },
    { OTLPMetricExporter },
    { PeriodicExportingMetricReader },
    { OTLPLogExporter },
    { BatchLogRecordProcessor },
    { HttpInstrumentation },
    { PgInstrumentation },
  ] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/exporter-trace-otlp-proto'),
    import('@opentelemetry/exporter-metrics-otlp-proto'),
    import('@opentelemetry/sdk-metrics'),
    import('@opentelemetry/exporter-logs-otlp-proto'),
    import('@opentelemetry/sdk-logs'),
    import('@opentelemetry/instrumentation-http'),
    import('@opentelemetry/instrumentation-pg'),
  ]);
  const base = endpoint.replace(/\/+$/, '');
  const sdk = new NodeSDK({
    serviceName: `leetkob-${service}`,
    traceExporter: new OTLPTraceExporter({ url: `${base}/v1/traces` }),
    // The leetkob_* metrics (metrics.ts) and the HTTP server metrics, every 15 s (A8).
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }),
        exportIntervalMillis: 15_000,
      }),
    ],
    // The lines createLogger() writes (logger.ts), so Alloy reads no log file of the host (D22).
    logRecordProcessors: [
      new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${base}/v1/logs` }) }),
    ],
    instrumentations: [
      new HttpInstrumentation(httpConfig),
      // No SQL values: a statement's parameters can be a student's source or email.
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
    ],
  });
  sdk.start();
  stop = () => sdk.shutdown();
  // The services call stopTracing() as they shut down; this is for an exit that skips that.
  process.once('beforeExit', () => void stopTracing());
}
