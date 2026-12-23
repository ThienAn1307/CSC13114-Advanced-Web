import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  services: Named<'alloy' | 'api' | 'check' | 'judge' | 'migrate' | 'postgres' | 'web', Service>;
  networks: Named<'db' | 'front' | 'telemetry', Json>;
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
    GRAFANA_OTLP_ENDPOINT: 'https://otlp.example.invalid/otlp',
    GRAFANA_OTLP_TOKEN: 'not-a-token',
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
    expect(problems).not.toMatch(/fake-key|not-a-secret|not-a-password|not-a-token/);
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
  // A8 and D22: Grafana Alloy forwards logs, metrics and traces, and holds nothing else.
  it('alloy mounts its config and its own data, and reads no file of the host', () => {
    const config = JSON.parse(base) as Config;
    expect(
      config.services.alloy
        .volumes!.map((mount) => `${String(mount.type)} ${String(mount.target)}`)
        .sort(),
    ).toEqual(['bind /etc/alloy/config.alloy', 'volume /var/lib/alloy/data']);
    const alloy = readFileSync(join(DEPLOY, 'observability/alloy.config'), 'utf8');
    expect(alloy).not.toMatch(/local\.file_match|loki\.source\.file|\/var\/lib\/docker/);
    // Logs arrive over OTLP with the traces and metrics.
    expect(alloy).toMatch(/logs\s*=\s*\[otelcol\.processor\.memory_limiter\.out\.input\]/);
  });

  // 22/12: with the variable empty the exporter had no endpoint, and alloy stopped at start.
  it('gives the exporter an endpoint even when GRAFANA_OTLP_ENDPOINT is empty', () => {
    const alloy = readFileSync(join(DEPLOY, 'observability/alloy.config'), 'utf8');
    const endpoint = /^\s*endpoint\s*=\s*(.*GRAFANA_OTLP_ENDPOINT.*)$/m.exec(alloy)?.[1];
    // coalesce() skips an empty string; the fallback is a port of alloy's own loopback.
    expect(endpoint).toBe('coalesce(sys.env("GRAFANA_OTLP_ENDPOINT"), "http://127.0.0.1:4319")');
  });

  it('runs alloy as the user that owns its data directory, and names no user elsewhere', () => {
    const config = JSON.parse(base) as Config;
    expect(config.services.alloy.user).toBe('473:473');
    for (const [name, service] of Object.entries(config.services))
      if (name !== 'alloy') expect(service.user).toBeUndefined();
  });

  // A9 load test, 20/12: the one serial judge was what saturated first (decisions.md D27).
  it('runs two judge loops on the VM', () => {
    const config = JSON.parse(base) as Config;
    expect(config.services.judge.environment.JUDGE_CONCURRENCY).toBe('2');
  });

  it('sends api, judge and check to alloy, and gives alloy only the Grafana endpoint and token', () => {
    const config = JSON.parse(base) as Config;
    for (const name of ['api', 'judge', 'check'] as const) {
      expect(config.services[name].environment.GRAFANA_OTLP_ENDPOINT).toBe('http://alloy:4318');
      expect(config.services[name].environment).not.toHaveProperty('GRAFANA_OTLP_TOKEN');
    }
    expect(Object.keys(config.services.alloy.environment).sort()).toEqual([
      'GRAFANA_OTLP_ENDPOINT',
      'GRAFANA_OTLP_TOKEN',
    ]);
  });

  it.each<[string, (c: Config) => void, RegExp]>([
    // 22/12: root with every capability dropped cannot write the data directory of uid 473.
    ['alloy as root', (c) => (c.services.alloy.user = '0:0'), /alloy.*user/],
    ['alloy with no user named', (c) => delete c.services.alloy.user, /alloy.*user/],
    ['a user on the judge', (c) => (c.services.judge.user = '473:473'), /judge.*user/],
    [
      'a model key in alloy',
      (c) => (c.services.alloy.environment.GEMINI_API_KEY = 'x'),
      /alloy.*GEMINI_API_KEY/,
    ],
    [
      'a database URL in alloy',
      (c) => (c.services.alloy.environment.DATABASE_URL = 'x'),
      /alloy.*DATABASE_URL/,
    ],
    [
      'the Docker socket in alloy',
      (c) => c.services.alloy.volumes!.push(c.services.judge.volumes![0]!),
      /alloy.*mount/,
    ],
    [
      'the Docker socket in alloy, read-only',
      (c) => c.services.alloy.volumes!.push({ ...c.services.judge.volumes![0]!, read_only: true }),
      /alloy.*mount/,
    ],
    [
      'the container logs writable',
      (c) => {
        for (const mount of c.services.alloy.volumes!) delete mount.read_only;
      },
      /alloy.*mount/,
    ],
    [
      // Review of #63: its config.v2.json files hold every container's environment.
      'the container directory in alloy, read-only',
      (c) =>
        c.services.alloy.volumes!.push({
          type: 'bind',
          source: '/var/lib/docker/containers',
          target: '/var/lib/docker/containers',
          read_only: true,
        }),
      /alloy binds \/var\/lib\/docker/,
    ],
    [
      'anything under /var/lib/docker in api',
      (c) =>
        (c.services.api.volumes = [
          { type: 'bind', source: '/var/lib/docker', target: '/host', read_only: true },
        ]),
      /\/var\/lib\/docker/,
    ],
    [
      'the Grafana token in api',
      (c) => (c.services.api.environment.GRAFANA_OTLP_TOKEN = 'x'),
      /api.*GRAFANA_OTLP_TOKEN/,
    ],
    [
      'the Grafana token in check',
      (c) => (c.services.check.environment.GRAFANA_OTLP_TOKEN = 'x'),
      /check.*GRAFANA_OTLP_TOKEN/,
    ],
    ['alloy on db', (c) => (c.services.alloy.networks.db = null), /alloy.*network/],
    ['telemetry not internal', (c) => delete c.networks.telemetry.internal, /telemetry.*internal/],
    [
      'an unpinned alloy image',
      (c) => (c.services.alloy.image = 'grafana/alloy:latest'),
      /alloy.*image/,
    ],
    ['alloy not read-only', (c) => (c.services.alloy.read_only = false), /alloy.*read-only/],
    ['alloy with a port', (c) => (c.services.alloy.ports = [{ published: '4318' }]), /alloy.*port/],
  ])('refuses %s', (_name, change, problem) => {
    expect(after(change)).toMatch(problem);
  });
});
