// docs/contract/get-version.md. No database: the version is known when the API starts.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { validateConfig } from '../src/config.js';
import type { ApiConfig } from '../src/config.js';
import { outboxOnlyQueue } from '../src/outbox-queue.js';
import { FakeSubmissionData } from './fake-submission-data.js';
import { listenForFetch } from './listen.js';

const COMMIT = '26f1ac6f545c94a0c9183948f0b8ab6b5c3af5db';
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
let app: NestExpressApplication | undefined;

async function versionOf(config: ApiConfig, headers: Record<string, string> = {}) {
  app = await createApp({ config, data: new FakeSubmissionData(), queue: outboxOnlyQueue });
  await listenForFetch(app);
  return fetch(`${await app.getUrl()}/v1/version`, { headers });
}

async function stop() {
  await app?.close();
  app = undefined;
}

afterEach(stop);

it('GET /v1/version answers the commit the API was started with, without a token', async () => {
  const config = validateConfig({ JWT_SECRET: 'x'.repeat(32), GIT_SHA: COMMIT });
  const response = await versionOf(config);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toMatch(/^application\/json/);
  const body = (await response.json()) as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(['commit', 'startedAt']);
  expect(body.commit).toBe(COMMIT);
  expect(body.startedAt).toMatch(ISO_UTC);
  // A token, even a broken one, changes nothing.
  await stop();
  const withToken = await versionOf(config, { Authorization: 'Bearer not-a-token' });
  expect(withToken.status).toBe(200);
  expect(((await withToken.json()) as { commit: string }).commit).toBe(COMMIT);
});

it('answers the commit in lowercase when GIT_SHA has uppercase hex digits', async () => {
  const config = validateConfig({ JWT_SECRET: 'x'.repeat(32), GIT_SHA: COMMIT.toUpperCase() });
  expect(((await (await versionOf(config)).json()) as { commit: string }).commit).toBe(COMMIT);
});

it('answers commit "unknown" when GIT_SHA is not set', async () => {
  for (const env of [{}, { GIT_SHA: '' }, { GIT_SHA: '   ' }]) {
    const config = validateConfig({ JWT_SECRET: 'x'.repeat(32), ...env });
    const response = await versionOf(config);
    expect(((await response.json()) as { commit: string }).commit).toBe('unknown');
    await stop();
  }
});

it('answers commit "unknown" and never echoes a GIT_SHA that is not 40 hex digits', async () => {
  for (const given of [COMMIT.slice(0, 7), `${COMMIT}0`, `${COMMIT.slice(0, 39)}g`, 'main']) {
    const config = validateConfig({ JWT_SECRET: 'x'.repeat(32), GIT_SHA: given });
    const body = await (await versionOf(config)).text();
    expect(JSON.parse(body)).toMatchObject({ commit: 'unknown' });
    expect(body).not.toContain(given);
    await stop();
  }
});

it('answers the same startedAt, in UTC with Z, on every call', async () => {
  const before = Date.now();
  const first = (await (await versionOf({ jwtSecret: 'x'.repeat(32), port: 3000 })).json()) as {
    startedAt: string;
  };
  const after = Date.now();
  expect(first.startedAt).toMatch(ISO_UTC);
  expect(Date.parse(first.startedAt)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(first.startedAt)).toBeLessThanOrEqual(after);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = (await (await fetch(`${await app?.getUrl()}/v1/version`)).json()) as {
    startedAt: string;
  };
  expect(second.startedAt).toBe(first.startedAt);
});

it('is not cached', async () => {
  const response = await versionOf({ jwtSecret: 'x'.repeat(32), port: 3000 });
  expect(response.headers.get('cache-control')).toBe('no-store');
});
