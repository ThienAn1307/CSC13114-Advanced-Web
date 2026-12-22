// Reads `docker compose config --format json` on stdin and stops when the deployment has more
// than D12 and D16 allow. deploy/up.sh runs it before every start. It never prints a value.
//
// It is a list of what is allowed, not of what is forbidden: a service option, a variable, a
// mount, a network or a capability that is not named here is a problem, whatever it is.
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

const SOCKET = '/var/run/docker.sock';
// Docker's own directory: containers/<id>/config.v2.json holds each container's environment.
const DOCKER_DATA = '/var/lib/docker';
// Bind sources are absolute after `docker compose config`; the Alloy config lies in deploy/.
const ALLOY_CONFIG = 'observability/alloy.config';
// D22: the only address api, judge and check may send telemetry to.
const ALLOY = 'http://alloy:4318';
// Pulled, not built: each pinned by sha256.
const PULLED = new Set(['postgres', 'alloy']);

// D12: `check` alone has the model key, `judge` alone has the Docker socket, `api` alone signs
// tokens. D16: `web` alone is reachable from outside, and only `check`, `web` and `alloy` can reach
// out. D22: `alloy` alone has the Grafana token, and mounts nothing of the host but its own config.
const SERVICES = {
  postgres: {
    env: ['POSTGRES_DB', 'POSTGRES_PASSWORD', 'POSTGRES_USER'],
    networks: ['db'],
    mounts: ['volume pgdata /var/lib/postgresql/data'],
  },
  migrate: { env: ['DATABASE_URL'], networks: ['db'] },
  api: {
    env: ['DATABASE_URL', 'GIT_SHA', 'GRAFANA_OTLP_ENDPOINT', 'JWT_SECRET', 'TRUST_PROXY_IP'],
    networks: ['db', 'front', 'telemetry'],
  },
  judge: {
    env: ['DATABASE_URL', 'GRAFANA_OTLP_ENDPOINT', 'JUDGE_CONCURRENCY', 'JUDGE_IMAGE'],
    networks: ['db', 'telemetry'],
    mounts: [`bind ${SOCKET} ${SOCKET}`],
    groupAdd: true,
  },
  check: {
    env: [
      'DATABASE_URL',
      'GEMINI_API_KEY',
      'GEMINI_MODEL',
      'GRAFANA_OTLP_ENDPOINT',
      'MAX_MODEL_CALLS_PER_LAB',
      'MAX_MODEL_CALLS_PER_DAY',
      'MODEL_OFF',
    ],
    networks: ['db', 'egress', 'telemetry'],
  },
  web: {
    env: ['SITE_ADDRESS'],
    networks: ['front', 'public'],
    mounts: ['volume caddy-config /config', 'volume caddy-data /data'],
    ports: ['443', '80'],
    capAdd: ['NET_BIND_SERVICE'],
  },
  alloy: {
    env: ['GRAFANA_OTLP_ENDPOINT', 'GRAFANA_OTLP_TOKEN'],
    networks: ['egress', 'telemetry'],
    mounts: [
      `bind ${ALLOY_CONFIG} /etc/alloy/config.alloy ro`,
      'volume alloy-data /var/lib/alloy/data',
    ],
    // The owner of /var/lib/alloy/data in the image: root with cap_drop ALL cannot write there.
    user: '473:473',
  },
};
// The apps send telemetry to alloy and nowhere else.
const SENDS_TO_ALLOY = new Set(['api', 'judge', 'check']);
// Everything else a service could set (pid, ipc, userns_mode, devices, secrets, configs,
// volumes_from, privileged, env_file, network_mode, sysctls, ...) is refused by name. `user` is
// checked apart: alloy must name its own, and no other service may name one.
// prettier-ignore
const SERVICE_OPTIONS = new Set([
  'build', 'cap_add', 'cap_drop', 'command', 'depends_on', 'entrypoint', 'environment',
  'group_add', 'healthcheck', 'image', 'init', 'logging', 'mem_limit', 'networks', 'ports',
  'read_only', 'restart', 'security_opt', 'stop_grace_period', 'tmpfs', 'volumes',
]);
const BUILD_OPTIONS = new Set(['context', 'dockerfile', 'target']);
const NETWORKS = { db: true, front: true, public: false, egress: false, telemetry: true }; // true: internal
const NETWORK_OPTIONS = new Set(['name', 'ipam', 'internal']);
const TOP_LEVEL = new Set(['name', 'services', 'networks', 'volumes']);

const same = (actual, expected) =>
  [...(actual ?? [])].sort().join() === [...expected].sort().join();
const extra = (object, allowed) => Object.keys(object ?? {}).filter((key) => !allowed.has(key));

/** What is wrong with the output of `docker compose config --format json`; names only, no values. */
export function composeProblems(config) {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const services = config?.services ?? {};

  must(
    same(Object.keys(services), Object.keys(SERVICES)),
    `services must be ${Object.keys(SERVICES)}`,
  );
  // `x-...` keys are only YAML anchors.
  for (const key of extra(config, TOP_LEVEL)) must(key.startsWith('x-'), `the file sets ${key}`);

  for (const [name, service] of Object.entries(services)) {
    const allowed = SERVICES[name];
    if (!allowed) continue;
    for (const option of extra(service, SERVICE_OPTIONS))
      must(option === 'user', `${name} sets ${option}`);
    must(
      service.user === allowed.user,
      allowed.user ? `${name}: user must be ${allowed.user}` : `${name} sets user`,
    );

    for (const key of Object.keys(service.environment ?? {})) {
      must(allowed.env.includes(key), `${name} has the variable ${key}`);
    }
    must(
      same(Object.keys(service.networks ?? {}), allowed.networks),
      `${name} must be on the networks ${allowed.networks} only`,
    );
    if (SENDS_TO_ALLOY.has(name))
      must(
        service.environment?.GRAFANA_OTLP_ENDPOINT === ALLOY,
        `${name}: telemetry must go to alloy`,
      );
    if (name === 'api')
      must(
        service.environment?.TRUST_PROXY_IP === '172.31.251.2',
        'api: unexpected trusted proxy IP',
      );
    for (const [network, options] of Object.entries(service.networks ?? {})) {
      if (name === 'web' && network === 'front') {
        must(
          options?.ipv4_address === '172.31.251.2' &&
            extra(options, new Set(['ipv4_address'])).length === 0,
          'web: unexpected proxy IP',
        );
      } else {
        must(
          Object.keys(options ?? {}).length === 0,
          `${name}: unexpected options on network ${network}`,
        );
      }
    }
    const ports = (service.ports ?? []).map((port) => String(port.published));
    must(same(ports, allowed.ports ?? []), `${name} publishes the ports ${ports}`);

    // A mount is a named volume of this file, the Docker socket for the judge alone, or for alloy
    // alone its config, read-only. Nothing binds Docker's own directory, read-only or not: any root
    // in a container that sees it reads the secrets of every other container (D22).
    for (const m of service.volumes ?? []) {
      const source = String(m.source ?? '');
      must(
        !(m.type === 'bind' && (source === DOCKER_DATA || source.startsWith(`${DOCKER_DATA}/`))),
        `${name} binds ${source}: ${DOCKER_DATA} holds every container's environment`,
      );
    }
    const mounts = (service.volumes ?? []).map((m) => {
      const source =
        m.type === 'bind' && String(m.source).endsWith(`/deploy/${ALLOY_CONFIG}`)
          ? ALLOY_CONFIG
          : m.source;
      return `${m.type} ${source} ${m.target}${m.read_only === true ? ' ro' : ''}`;
    });
    must(same(mounts, allowed.mounts ?? []), `${name} has a mount it must not have, or lacks one`);
    must(same(service.tmpfs, service.tmpfs ? ['/tmp'] : []), `${name} has a tmpfs other than /tmp`);

    must(
      same(service.security_opt, ['no-new-privileges:true']),
      `${name}: security_opt must be no-new-privileges only`,
    );
    must(
      same(service.cap_add, allowed.capAdd ?? []),
      `${name}: cap_add must be ${allowed.capAdd ?? 'empty'}`,
    );
    must(allowed.groupAdd || service.group_add === undefined, `${name} sets group_add`);
    if (PULLED.has(name)) {
      must(
        /@sha256:[0-9a-f]{64}$/.test(service.image ?? ''),
        `${name}: the image must be pinned by sha256`,
      );
      must(service.build === undefined, `${name} must not be built here`);
    }
    if (name !== 'postgres') {
      // The official PostgreSQL image starts as root and needs a writable root; it is on `db` only.
      must(service.read_only === true, `${name} must be read-only`);
      must(same(service.cap_drop, ['ALL']), `${name}: cap_drop must be ALL`);
    }
    if (!PULLED.has(name)) {
      must(service.image === undefined, `${name} must be built from this repository, not pulled`);
      // No args and no secrets: a value given at build time stays in the image.
      const options = extra(service.build, BUILD_OPTIONS);
      must(service.build && options.length === 0, `${name}: build sets ${options}`);
    }
  }

  // The database and the API are on networks with no way out.
  must(
    same(Object.keys(config?.networks ?? {}), Object.keys(NETWORKS)),
    `networks must be ${Object.keys(NETWORKS)}`,
  );
  for (const [name, network] of Object.entries(config?.networks ?? {})) {
    const options = extra(network, NETWORK_OPTIONS);
    must(options.length === 0, `the network ${name} sets ${options}`);
    must(
      (network?.internal === true) === (NETWORKS[name] === true),
      `the network ${name} must ${NETWORKS[name] ? '' : 'not '}be internal`,
    );
    if (name === 'front') {
      const ipam = network?.ipam;
      must(
        ipam?.config?.length === 1 &&
          ipam.config[0].subnet === '172.31.251.0/24' &&
          ipam.config[0].ip_range === '172.31.251.128/25',
        'front: unexpected IP allocation',
      );
    }
  }
  // A named volume with driver options can be a host path under another name.
  for (const [name, volume] of Object.entries(config?.volumes ?? {})) {
    const options = extra(volume, new Set(['name']));
    must(options.length === 0, `the volume ${name} sets ${options}`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = composeProblems(JSON.parse(await text(process.stdin)));
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`compose: ${problem}\n`);
    process.exit(1);
  }
  process.stdout.write('compose: ok\n');
}
