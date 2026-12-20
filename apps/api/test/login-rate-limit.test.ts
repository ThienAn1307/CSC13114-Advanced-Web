import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { FakeSubmissionData, STUDENT_ID } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

let app: NestExpressApplication;
let origin: string;

beforeEach(async () => {
  const passwordHash = await hashPassword('correct horse');
  app = await createApp({
    config: { jwtSecret: randomBytes(32).toString('hex'), port: 3000 },
    data: new FakeSubmissionData(),
    queue: { enqueue: () => Promise.resolve() },
    accounts: {
      findByEmail: (email) =>
        Promise.resolve(
          email === 'student@example.test'
            ? { id: STUDENT_ID, role: 'student', passwordHash }
            : null,
        ),
    },
  });
  await listenForFetch(app);
  origin = await app.getUrl();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await app?.close();
});

function login(email: string, password = 'wrong'): Promise<Response> {
  return fetch(`${origin}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

describe('login rate limiting', () => {
  it('limits a normalized email without disclosing whether the account exists', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await login('student@example.test')).status).toBe(401);
    }
    const blocked = await login('  STUDENT@example.test  ', 'correct horse');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(await blocked.json()).toMatchObject({
      type: 'https://leetkob.example/problems/login-rate-limited',
      status: 429,
    });
    expect((await login('other@example.test')).status).toBe(401);
  });

  it('counts concurrent pending attempts before verifying passwords', async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => login('missing@example.test')),
    );
    expect(responses.filter((response) => response.status === 401)).toHaveLength(5);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
  });

  it('allows attempts after the window expires', async () => {
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await login('student@example.test')).status).toBe(401);
    }
    expect((await login('student@example.test')).status).toBe(429);
    now.mockReturnValue(start + 15 * 60 * 1000);
    expect((await login('student@example.test', 'correct horse')).status).toBe(200);
  });

  it('limits a peer even when every email is different', async () => {
    const responses = await Promise.all(
      Array.from({ length: 101 }, (_, attempt) => login(`missing-${attempt}@example.test`)),
    );
    expect(responses.filter((response) => response.status === 401)).toHaveLength(100);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
  }, 30_000);
  it('does not count successful attempts as failures', async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      expect((await login('student@example.test', 'correct horse')).status).toBe(200);
    }
  });
});
