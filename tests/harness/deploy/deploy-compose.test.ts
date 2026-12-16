import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

// decisions.md D12, D16. deploy/up.sh pipes `docker compose config` into deploy/check-compose.mjs
// before every start. Here the same check gets the real file, then the real file with one change.
const DEPLOY = join(import.meta.dirname, '../../../deploy');

type Json = Record<string, unknown>;
interface Service extends Json {
  environment: Record<string, string>;
  volumes?: Json[];
  networks: Json;
  build: Json;
}
type Named<K extends string, V> = Record<K, V> & Record<string, V>;
interface Config extends Json {
  services: Named<'api' | 'check' | 'judge' | 'migrate' | 'postgres' | 'web', Service>;
  networks: Named<'db' | 'front', Json>;
  volumes: Named<'pgdata', Json>;
}

let base: string;
let composeProblems: (config: unknown) => string[];

beforeAll(async () => {
  // Made-up values: compose refuses to print the file without them, and the check never reads them.
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    POSTGRES_PASSWORD: 'not-a-password',
    JWT_SECRET: 'not-a-secret',
    SITE_ADDRESS: 'localhost',
    JUDGE_IMAGE: `sha256:${'a'.repeat(64)}`,
    DOCKER_GID: '999',
    GEMINI_API_KEY: 'fake-key',
  };
  // An empty variables file: without it compose would read a real deploy/.env that lies next to
  // the compose file, and a test must never read one.
  const noVariables = join(mkdtempSync(join(tmpdir(), 'compose-check-')), 'empty.env');
  writeFileSync(noVariables, '');
  const file = join(DEPLOY, 'compose.prod.yml');
  base = execFileSync(
    'docker',
    ['compose', '--env-file', noVariables, '--file', file, 'config', '--format', 'json'],
    { env, encoding: 'utf8' },
  );
  const module = (await import(pathToFileURL(join(DEPLOY, 'check-compose.mjs')).href)) as {
    composeProblems: typeof composeProblems;
  };
  composeProblems = module.composeProblems;
});

/** The problems of the real file after one change. */
function after(change: (config: Config) => void): string {
  const config = JSON.parse(base) as Config;
  change(config);
  return composeProblems(config).join('\n');
}

describe('deploy/check-compose.mjs', () => {
  it('accepts deploy/compose.prod.yml as it is', () => {
    expect(composeProblems(JSON.parse(base))).toEqual([]);
  });

  it('gives the check service the cap of the deployment, 160 unless deploy/.env sets another', () => {
    const config = JSON.parse(base) as Config;
    expect(config.services.check.environment.MAX_MODEL_CALLS_PER_DAY).toBe('160');
  });

  it('never repeats a value in a problem', () => {
    const problems = after((c) => {
      c.services.api.environment.GEMINI_API_KEY = 'fake-key';
      c.services.web.environment.OTHER = 'not-a-secret';
    });
    expect(problems).not.toBe('');
    expect(problems).not.toMatch(/fake-key|not-a-secret|not-a-password/);
  });

  // What the first version already refused.
  it.each<[string, (c: Config) => void, RegExp]>([
    ['a model key in api', (c) => (c.services.api.environment.GEMINI_API_KEY = 'x'), /api.*GEMINI/],
    ['a model key in judge', (c) => (c.services.judge.environment.GOOGLE_API_KEY = 'x'), /judge/],
    ['the socket in check', (c) => (c.services.check.volumes = c.services.judge.volumes), /check/],
    ['privileged', (c) => (c.services.judge.privileged = true), /judge.*privileged/],
    ['env_file', (c) => (c.services.api.env_file = [{ path: '.env' }]), /api.*env_file/],
    ['network_mode', (c) => (c.services.judge.network_mode = 'host'), /judge.*network_mode/],
    ['a port on api', (c) => (c.services.api.ports = [{ published: '3000' }]), /api.*port/],
    ['postgres on egress', (c) => (c.services.postgres.networks.egress = null), /postgres/],
    ['db not internal', (c) => delete c.networks.db.internal, /db.*internal/],
  ])('refuses %s', (_name, change, problem) => {
    expect(after(change)).toMatch(problem);
  });

  // Review of #30: each of these was accepted.
  it.each<[string, (c: Config) => void, RegExp]>([
    ['volumes_from', (c) => (c.services.check.volumes_from = ['judge']), /check.*volumes_from/],
    [
      'a named volume over /var/run',
      (c) =>
        (c.services.check.volumes = [{ type: 'volume', source: 'pgdata', target: '/var/run' }]),
      /check.*mount/,
    ],
    [
      'a named volume that is a host path',
      (c) => (c.volumes.pgdata.driver_opts = { type: 'none', o: 'bind', device: '/var/run' }),
      /volume pgdata/,
    ],
    ['an external volume', (c) => (c.volumes.pgdata.external = true), /volume pgdata/],
    ['cap_add', (c) => (c.services.judge.cap_add = ['SYS_ADMIN']), /judge.*cap_add/],
    [
      'one more capability on web',
      (c) => (c.services.web.cap_add = ['NET_BIND_SERVICE', 'NET_ADMIN']),
      /web.*cap_add/,
    ],
    ['cap_drop removed', (c) => delete c.services.api.cap_drop, /api.*cap_drop/],
    ['pid: host', (c) => (c.services.judge.pid = 'host'), /judge.*pid/],
    ['ipc: host', (c) => (c.services.judge.ipc = 'host'), /judge.*ipc/],
    ['userns_mode: host', (c) => (c.services.judge.userns_mode = 'host'), /judge.*userns_mode/],
    ['devices', (c) => (c.services.judge.devices = ['/dev/sda:/dev/sda']), /judge.*devices/],
    [
      'seccomp off',
      (c) => (c.services.api.security_opt = ['no-new-privileges:true', 'seccomp=unconfined']),
      /api.*security_opt/,
    ],
    ['secrets', (c) => (c.services.judge.secrets = [{ source: 'key' }]), /judge.*secrets/],
    ['top-level secrets', (c) => (c.secrets = { key: { file: './key' } }), /secrets/],
    ['configs', (c) => (c.services.judge.configs = [{ source: 'key' }]), /judge.*configs/],
    ['a key as a build arg', (c) => (c.services.judge.build.args = { K: 'x' }), /judge.*build/],
    ['a build secret', (c) => (c.services.api.build.secrets = [{ source: 'k' }]), /api.*build/],
    [
      'a key under another name',
      (c) => (c.services.judge.environment.MODEL_TOKEN = 'x'),
      /judge.*MODEL_TOKEN/,
    ],
    ['JWT_SECRET in web', (c) => (c.services.web.environment.JWT_SECRET = 'x'), /web.*JWT_SECRET/],
    ['GIT_SHA in judge', (c) => (c.services.judge.environment.GIT_SHA = 'x'), /judge.*GIT_SHA/],
    ['api on egress', (c) => (c.services.api.networks.egress = null), /api.*network/],
    ['judge on egress', (c) => (c.services.judge.networks.egress = null), /judge.*network/],
    ['web on db', (c) => (c.services.web.networks.db = null), /web.*network/],
    ['front not internal', (c) => (c.networks.front.internal = false), /front.*internal/],
    ['an external network', (c) => (c.networks.db.external = true), /network db/],
    ['web not read-only', (c) => (c.services.web.read_only = false), /web.*read-only/],
    ['read_only removed', (c) => delete c.services.check.read_only, /check.*read-only/],
    ['group_add on check', (c) => (c.services.check.group_add = ['999']), /check.*group_add/],
    ['a writable host path', (c) => (c.services.api.tmpfs = ['/tmp', '/app']), /api.*tmpfs/],
    ['user root named', (c) => (c.services.api.user = '0:0'), /api.*user/],
    ['an unpinned image', (c) => (c.services.postgres.image = 'postgres:16'), /postgres.*image/],
    ['one more service', (c) => (c.services.shell = c.services.judge), /services/],
  ])('refuses %s', (_name, change, problem) => {
    expect(after(change)).toMatch(problem);
  });
});
