// Structured logs (A6, team-split.md): one JSON object per line on stdout, and the same line as an
// OTLP log record for Grafana Alloy (D22). A line carries ids, codes and numbers only. Never a name, an email, a student id,
// source code, a prompt, a header, a body or a key: no field below can hold one, and any other field
// a caller passes is dropped.
import { logs, SeverityNumber } from '@opentelemetry/api';
import pino from 'pino';
import type { DestinationStream } from 'pino';

export type Service = 'api' | 'judge' | 'check';

export interface LogFields {
  /** Submission UUID. */
  submissionId?: string;
  /** W3C trace id (32 hex), once tracing knows it (A7). */
  traceId?: string;
  /** HTTP method. */
  method?: string;
  /** The matched route pattern, such as `/v1/submissions/:id`; never the path as sent. */
  route?: string;
  /** HTTP status, `aborted`, or a judge or queue status such as `AC` or `retry`. */
  status?: number | string;
  /** Duration in milliseconds. */
  ms?: number;
  /** A fixed cause code, such as `sandbox-error`. Never an error's text. */
  cause?: string;
  attempt?: number;
  /** How many: verdicts stored, sandboxes removed. */
  count?: number;
  /** The model's name, such as `gemini-2.5-flash-lite`. */
  model?: string;
}

const FIELDS: readonly (keyof LogFields)[] = [
  'submissionId',
  'traceId',
  'method',
  'route',
  'status',
  'ms',
  'cause',
  'attempt',
  'count',
  'model',
];

/**
 * `msg` is a fixed word or phrase written in the code, such as `request` or `queue-deferred`: never
 * a template string, an error's text or anything read from a request, a row or the environment. The
 * allowlist checks field names, not values, so the same holds for `cause`, `status` and `model`:
 * a code, a status or a configured name only. A value that varies goes in a field.
 */
export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

export type Level = keyof Logger;

/** What the workers take: one function, `info` unless the call says otherwise. */
export type LogLine = (msg: string, fields?: LogFields, level?: Level) => void;

/** A retry is `warn` and a failure `error`, so that an alert on the level can fire. */
export function logLine(logger: Logger): LogLine {
  return (msg, fields, level = 'info') => logger[level](msg, fields);
}

const SEVERITY: Record<Level, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

/** Copies the known fields only, and only as strings or finite numbers. */
function pick(fields: LogFields | undefined): LogFields {
  const kept: Record<string, string | number> = {};
  if (!fields) return kept;
  for (const key of FIELDS) {
    const value: unknown = fields[key];
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
      kept[key] = value;
    }
  }
  return kept;
}

/**
 * A logger for one service. Lines go to stdout, written synchronously so that a line written just
 * before `process.exit` is not lost; tests pass their own `destination`.
 */
export function createLogger(service: Service, destination?: DestinationStream): Logger {
  const base = pino(
    {
      base: { service },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    destination ?? pino.destination({ dest: 1, sync: true }),
  );
  // The same line twice: on stdout for `docker logs` on the VM, and as an OTLP log record that
  // Grafana Alloy forwards (D22). Without startTracing() the second is a no-op. The record takes
  // the active span, so a line written while handling a submission opens its trace.
  const write = (level: Level, msg: string, fields: LogFields | undefined) => {
    const kept = pick(fields);
    base[level](kept, msg);
    logs.getLogger('leetkob').emit({
      severityText: level,
      severityNumber: SEVERITY[level],
      body: msg,
      attributes: { service, ...kept },
    });
  };
  return {
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
  };
}
