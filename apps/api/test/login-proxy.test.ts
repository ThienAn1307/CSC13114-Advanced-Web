import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { FakeSubmissionData, STUDENT_ID } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

let app: NestExpressApplication;
let origin: string;

afterEach(async () => {
  await app?.close();
});

async function start(trustedProxyIp?: string): Promise<void> {
  const passwordHash = await hashPassword('correct horse');
  app = await createApp({
    config: { jwtSecret: randomBytes(32).toString('hex'), port: 3000, trustedProxyIp },
    data: new FakeSubmissionData(),
    queue: { enqueue: () => Promise.resolve() },
    accounts: {
      findByEmail: () => Promise.resolve({ id: STUDENT_ID, role: 'student', passwordHash }),
    },
  });
  await listenForFetch(app);
  origin = await app.getUrl();
}

async function login(forwarded: string, password = 'wrong'): Promise<Response> {
  return fetch(`${origin}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': forwarded },
    body: JSON.stringify({ email: 'student@example.test', password }),
  });
}

it('does not let untrusted clients evade limits by changing forwarded headers', async () => {
  await start();
  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await login(`198.51.100.${attempt + 1}`)).status).toBe(401);
  }
  expect((await login('198.51.100.6', 'correct horse')).status).toBe(429);
});

it('isolates email limits by client behind an explicitly trusted proxy', async () => {
  await start('127.0.0.1');
  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await login('198.51.100.1')).status).toBe(401);
  }
  expect((await login('198.51.100.1', 'correct horse')).status).toBe(429);
  expect((await login('198.51.100.2', 'correct horse')).status).toBe(200);
});

it('ignores spoofed addresses before the immediate client when one proxy is trusted', async () => {
  await start('127.0.0.1');
  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await login(`203.0.113.${attempt + 1}, 198.51.100.1`)).status).toBe(401);
  }
  expect((await login('203.0.113.6, 198.51.100.1', 'correct horse')).status).toBe(429);
});
