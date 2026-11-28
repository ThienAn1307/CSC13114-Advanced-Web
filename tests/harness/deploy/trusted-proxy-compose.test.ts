import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';

type Json = Record<string, unknown>;
type Service = { environment: Record<string, string>; networks: Record<string, Json | null> };
type Config = { services: Record<string, Service>; networks: Record<string, Json> };
const deploy = join(import.meta.dirname, '../../../deploy');
const emptyVariables = join(tmpdir(), `compose-variables-${randomUUID()}`);
let base: Config;
let composeProblems: (config: unknown) => string[];

beforeAll(async () => {
  await writeFile(emptyVariables, '');
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'USERPROFILE', 'SYSTEMROOT', 'ProgramFiles', 'ProgramData']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  Object.assign(env, {
    POSTGRES_PASSWORD: 'example',
    JWT_SECRET: 'example',
    SITE_ADDRESS: 'localhost',
    JUDGE_IMAGE: `sha256:${'a'.repeat(64)}`,
    DOCKER_GID: '999',
  });
  const json = execFileSync(
    'docker',
    [
      'compose',
      '--env-file',
      emptyVariables,
      '--file',
      join(deploy, 'compose.prod.yml'),
      'config',
      '--format',
      'json',
    ],
    { env, encoding: 'utf8' },
  );
  base = JSON.parse(json) as Config;
  const module = (await import(pathToFileURL(join(deploy, 'check-compose.mjs')).href)) as {
    composeProblems: typeof composeProblems;
  };
  composeProblems = module.composeProblems;
});

afterAll(async () => {
  await unlink(emptyVariables);
});

function after(change: (config: Config) => void): string {
  const config = structuredClone(base);
  change(config);
  return composeProblems(config).join('\n');
}

it('accepts the real trusted proxy configuration', () => {
  expect(composeProblems(base)).toEqual([]);
});

it('rejects a trusted IP that does not match the proxy', () => {
  expect(
    after((c) => {
      c.services.api!.environment.TRUST_PROXY_IP = '172.31.251.3';
    }),
  ).toMatch(/api: unexpected trusted proxy IP/);
});

it('rejects a missing trusted proxy IP', () => {
  expect(
    after((c) => {
      delete c.services.api!.environment.TRUST_PROXY_IP;
    }),
  ).toMatch(/api: unexpected trusted proxy IP/);
});

it('rejects another static address for Caddy', () => {
  expect(
    after((c) => {
      c.services.web!.networks.front = { ipv4_address: '172.31.251.3' };
    }),
  ).toMatch(/web: unexpected proxy IP/);
});

it('rejects a dynamic pool that overlaps the trusted proxy', () => {
  expect(
    after((c) => {
      c.networks.front!.ipam = {
        config: [{ subnet: '172.31.251.0/24', ip_range: '172.31.251.0/25' }],
      };
    }),
  ).toMatch(/front: unexpected IP allocation/);
});

it('rejects a static front address on another service', () => {
  expect(
    after((c) => {
      c.services.api!.networks.front = { ipv4_address: '172.31.251.3' };
    }),
  ).toMatch(/api: unexpected options on network front/);
});
