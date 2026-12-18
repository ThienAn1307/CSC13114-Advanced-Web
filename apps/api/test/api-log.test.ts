// A6 review of #61: the API's own warnings and the requests a client abandons go through the
// telemetry logger too. Nest's Logger is off (`logger: false` in app.ts), so a warning written there
// is lost.
import { createHmac, randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { Writable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createLogger } from '../../../packages/telemetry/src/logger.js';
import { createApp } from '../src/app.js';
import { logRequests } from '../src/main.js';
import { FakeSubmissionData, LAB_ID, STUDENT_ID } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

const signingMaterial = randomBytes(32).toString('hex');
const data = new FakeSubmissionData();
const enqueue = vi.fn<(id: string) => Promise<void>>();
const lines: string[] = [];
let app: NestExpressApplication;
let port: number;

function token(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: STUDENT_ID, role: 'student', exp: Date.now() / 1000 + 3600 }),
  ).toString('base64url');
  const value = `${header}.${payload}`;
  return `${value}.${createHmac('sha256', signingMaterial).update(value).digest('base64url')}`;
}

const parsed = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);

beforeAll(async () => {
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
  const log = createLogger('api', sink);
  app = await createApp({
    config: { jwtSecret: signingMaterial, port: 3000 },
    data,
    queue: { enqueue },
    log,
  });
  logRequests(app, log);
  await listenForFetch(app);
  port = Number(new URL(await app.getUrl()).port);
});
afterAll(async () => {
  await app?.close();
});
beforeEach(() => {
  data.reset();
  enqueue.mockReset().mockResolvedValue(undefined);
  lines.length = 0;
});

it('a submission whose queue delivery fails is logged as a warning with its id, not the error', async () => {
  enqueue.mockRejectedValue(new Error('Private queue connection detail.'));
  const response = await fetch(`http://127.0.0.1:${port}/v1/labs/${LAB_ID}/submissions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token()}`,
      'Idempotency-Key': 'deferred-1',
    },
    body: JSON.stringify({ source: 'int main() {}' }),
  });
  expect(response.status).toBe(202);
  const { id } = (await response.json()) as { id: string };

  await vi.waitFor(() => expect(lines.length).toBeGreaterThanOrEqual(2));
  const deferred = parsed().filter((line) => line.msg === 'queue-deferred');
  expect(deferred).toEqual([
    expect.objectContaining({ level: 'warn', service: 'api', submissionId: id }),
  ]);
  expect(lines.join('\n')).not.toContain('Private queue connection detail');
});

it('a request the client abandons is logged as aborted, not 200', async () => {
  // A body announced as 1000 bytes, then the connection is closed after 10.
  await new Promise<void>((resolve) => {
    const request = httpRequest({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: `/v1/labs/${LAB_ID}/submissions`,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': '1000',
        Authorization: `Bearer ${token()}`,
        'Idempotency-Key': 'aborted-1',
      },
    });
    request.on('error', () => resolve());
    request.write('{"source":');
    setTimeout(() => {
      request.destroy();
      resolve();
    }, 100);
  });

  await vi.waitFor(() => expect(lines).toHaveLength(1));
  expect(parsed()[0]).toMatchObject({ msg: 'request', method: 'POST', status: 'aborted' });
});
