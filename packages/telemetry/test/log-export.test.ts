// Review of #63 (D22): the services send their own log lines over OTLP, so Grafana Alloy reads no
// file of the host. What is exported is what the logger's allowlist lets through, nothing else.
import { Writable } from 'node:stream';
import { SeverityNumber } from '@opentelemetry/api';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createLogger } from '../src/logger.ts';
import type { LogFields } from '../src/logger.ts';
import { inSpan } from '../src/tracing.ts';
import { memoryLogs } from './memory-logs.ts';
import type { MemoryLogs } from './memory-logs.ts';
import { memoryTracing } from './memory-tracing.ts';
import type { MemoryTracing } from './memory-tracing.ts';

const SUBMISSION = '3f1c2a8e-5b7d-4e9f-a0b1-c2d3e4f5a6b7';
const EMAIL = '23120998@student.leetkob.test';
let exported: MemoryLogs;
let tracing: MemoryTracing;
const sink = () => new Writable({ write: (_chunk, _encoding, done) => done() });

beforeAll(() => {
  exported = memoryLogs();
  tracing = memoryTracing();
});
afterAll(async () => {
  await exported.stop();
  await tracing.stop();
});

it('each line is also a log record with its level, its fields and the service', () => {
  const log = createLogger('judge', sink());
  log.info('judged', { submissionId: SUBMISSION, status: 'AC' });
  log.warn('lease lost', { submissionId: SUBMISSION });
  log.error('sandbox-error', { submissionId: SUBMISSION, attempt: 3 });

  const records = exported.records().slice(-3);
  expect(
    records.map((record) => [record.body, record.severityText, record.severityNumber]),
  ).toEqual([
    ['judged', 'info', SeverityNumber.INFO],
    ['lease lost', 'warn', SeverityNumber.WARN],
    ['sandbox-error', 'error', SeverityNumber.ERROR],
  ]);
  expect(records[0]!.attributes).toEqual({
    service: 'judge',
    submissionId: SUBMISSION,
    status: 'AC',
  });
  expect(records[2]!.attributes).toEqual({
    service: 'judge',
    submissionId: SUBMISSION,
    attempt: 3,
  });
});

it('a field the allowlist drops is not exported either', () => {
  const log = createLogger('api', sink());
  log.info('request', { route: '/v1/version', email: EMAIL, source: 'int main() {}' } as LogFields);

  const record = exported.records().at(-1)!;
  expect(record.attributes).toEqual({ service: 'api', route: '/v1/version' });
  expect(JSON.stringify([record.body, record.attributes])).not.toContain(EMAIL);
});

it('a line written inside a span carries that span, so a log opens its trace', async () => {
  const log = createLogger('check', sink());
  let traceId = '';
  await inSpan('model.call', {}, (span) => {
    traceId = span.spanContext().traceId;
    log.info('checked', { submissionId: SUBMISSION });
    return Promise.resolve();
  });

  expect(exported.records().at(-1)!.spanContext?.traceId).toBe(traceId);
});
