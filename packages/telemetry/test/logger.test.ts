// A6 (team-split.md): one JSON object per line, on stdout, that Grafana Alloy reads from Docker.
import { Writable } from 'node:stream';
import { expect, it } from 'vitest';
import { createLogger } from '../src/logger.ts';
import type { LogFields, Service } from '../src/logger.ts';

const SUBMISSION = '3f1c2a8e-5b7d-4e9f-a0b1-c2d3e4f5a6b7';
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Every line the logger writes, in order. */
function capture() {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
  return { lines, sink };
}

it.each<Service>(['api', 'judge', 'check'])(
  'every line is JSON with level, time, service and the submission id (%s)',
  (service) => {
    const { lines, sink } = capture();
    const log = createLogger(service, sink);
    log.info('judged', { submissionId: SUBMISSION, traceId: TRACE });
    log.warn('lease lost', { submissionId: SUBMISSION });
    log.error('step failed');

    expect(lines).toHaveLength(3);
    const [info, warn, error] = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(info).toMatchObject({
      level: 'info',
      service,
      msg: 'judged',
      submissionId: SUBMISSION,
      traceId: TRACE,
    });
    expect(info!.time).toMatch(ISO_UTC);
    expect(warn).toMatchObject({ level: 'warn', service, msg: 'lease lost' });
    expect(warn!.submissionId).toBe(SUBMISSION);
    // Without a submission there is no submissionId key, not an empty one.
    expect(error).toMatchObject({ level: 'error', service, msg: 'step failed' });
    expect(error).not.toHaveProperty('submissionId');
    for (const line of [info, warn, error]) expect(line!.time).toMatch(ISO_UTC);
  },
);

it('writes only the fields it knows, so a caller cannot slip a student or a prompt in', () => {
  const { lines, sink } = capture();
  const fields = {
    submissionId: SUBMISSION,
    email: '23120999@student.leetkob.test',
    name: 'Nguyen Van A',
    prompt: 'You are checking a C++ submission',
    source: 'int main() {}',
    err: new Error('GEMINI key AIzaFAKE'),
  } as unknown as LogFields;
  createLogger('check', sink).info('checked', fields);

  const line = JSON.parse(lines[0]!) as Record<string, unknown>;
  expect(Object.keys(line).sort()).toEqual(['level', 'msg', 'service', 'submissionId', 'time']);
});
