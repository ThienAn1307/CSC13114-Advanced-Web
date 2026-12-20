// A6 (team-split.md): the API writes one JSON line per request, with no body, no Authorization
// header and no query string, so no name, email, student id, password, token or key can reach it.
import { createHmac, randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createLogger } from '../../../packages/telemetry/src/logger.js';
import { createApp } from '../src/app.js';
import { logRequests } from '../src/main.js';
import { FakeSubmissionData, LAB_ID, STUDENT_ID } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const signingMaterial = randomBytes(32).toString('hex');
const data = new FakeSubmissionData();
const lines: string[] = [];
let app: NestExpressApplication;
let origin: string;

// Fake values only. Each one is sent through a real request and must not come out in a log line.
const MODEL_KEY = `AIzaFAKE${randomBytes(12).toString('hex')}`;
const NAME = 'Nguyen Van Loggable';
const STUDENT_NUMBER = '23120999';
const EMAIL = `${STUDENT_NUMBER}@student.leetkob.test`;
const PASSWORD = `pw-${randomBytes(8).toString('hex')}`;
const PROMPT = 'You are checking a C++ submission against one constraint';
const SOURCE = `// ${NAME}, ${STUDENT_NUMBER}\n// ${PROMPT}\nint main() {}\n`;

function token(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: STUDENT_ID, role: 'student', name: NAME, exp: Date.now() / 1000 + 3600 }),
  ).toString('base64url');
  const value = `${header}.${payload}`;
  return `${value}.${createHmac('sha256', signingMaterial).update(value).digest('base64url')}`;
}

function submit(): Promise<Response> {
  return fetch(`${origin}/v1/labs/${LAB_ID}/submissions?email=${encodeURIComponent(EMAIL)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token()}`,
      'Idempotency-Key': `key-${randomBytes(4).toString('hex')}`,
    },
    body: JSON.stringify({ source: SOURCE }),
  });
}

const parsed = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);

beforeAll(async () => {
  vi.stubEnv('GEMINI_API_KEY', MODEL_KEY);
  app = await createApp({
    config: { jwtSecret: signingMaterial, port: 3000 },
    data,
    queue: { enqueue: () => Promise.resolve() },
  });
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
  logRequests(app, createLogger('api', sink));
  await listenForFetch(app);
  origin = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  data.reset();
  lines.length = 0;
});

it('every line is JSON with level, time, service and the submission id', async () => {
  const response = await submit();
  expect(response.status).toBe(202);
  const { id } = (await response.json()) as { id: string };
  const read = await fetch(`${origin}/v1/submissions/${id}`);
  expect(read.status).toBe(401);

  await vi.waitFor(() => expect(lines).toHaveLength(2));
  const [post, get] = parsed();
  expect(post).toMatchObject({
    level: 'info',
    service: 'api',
    msg: 'request',
    method: 'POST',
    route: '/v1/labs/:labId/submissions',
    status: 202,
    submissionId: id,
  });
  expect(get).toMatchObject({
    service: 'api',
    method: 'GET',
    route: '/v1/submissions/:id',
    status: 401,
    submissionId: id,
  });
  for (const line of [post, get]) {
    expect(line!.time).toMatch(ISO_UTC);
    expect(typeof line!.ms).toBe('number');
  }
});

it("never writes the model key, a student's name, email or id, or the prompt", async () => {
  expect((await submit()).status).toBe(202);
  await fetch(`${origin}/v1/auth/login?email=${encodeURIComponent(EMAIL)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  // An unknown path is logged without the path, which could hold anything.
  const unknown = await fetch(`${origin}/v1/students/${EMAIL}/${encodeURIComponent(NAME)}`, {
    headers: { Authorization: `Bearer ${token()}` },
  });
  expect(unknown.status).toBe(404);

  await vi.waitFor(() => expect(lines).toHaveLength(3));
  expect(parsed().map((line) => line.route)).toEqual([
    '/v1/labs/:labId/submissions',
    '/v1/auth/login',
    'unmatched',
  ]);
  const output = lines.join('\n');
  for (const secret of [
    MODEL_KEY,
    NAME,
    encodeURIComponent(NAME),
    STUDENT_NUMBER,
    EMAIL,
    encodeURIComponent(EMAIL),
    STUDENT_ID,
    PASSWORD,
    PROMPT,
    token().split('.')[1]!,
    'Bearer',
  ]) {
    expect(output).not.toContain(secret);
  }
});
