// Reads `docker compose config --format json` on stdin and stops when the deployment has more
// than D12 and D16 allow. deploy/up.sh runs it before every start. It never prints a value.
//
// It is a list of what is allowed, not of what is forbidden: a service option, a variable, a
// mount, a network or a capability that is not named here is a problem, whatever it is.
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

const SOCKET = '/var/run/docker.sock';

// D12: `check` alone has the model key, `judge` alone has the Docker socket, `api` alone signs
// tokens. D16: `web` alone is reachable from outside, and only `check` and `web` can reach out.
const SERVICES = {
  postgres: {
    env: ['POSTGRES_DB', 'POSTGRES_PASSWORD', 'POSTGRES_USER'],
    networks: ['db'],
    mounts: ['volume pgdata /var/lib/postgresql/data'],
  },
  migrate: { env: ['DATABASE_URL'], networks: ['db'] },
  api: {
    env: ['DATABASE_URL', 'GIT_SHA', 'JWT_SECRET', 'TRUST_PROXY_IP'],
    networks: ['db', 'front'],
  },
  judge: {
    env: ['DATABASE_URL', 'JUDGE_IMAGE'],
    networks: ['db'],
    mounts: [`bind ${SOCKET} ${SOCKET}`],
    groupAdd: true,
  },
  check: {
    env: [
      'DATABASE_URL',
      'GEMINI_API_KEY',
      'GEMINI_MODEL',
      'MAX_MODEL_CALLS_PER_LAB',
      'MAX_MODEL_CALLS_PER_DAY',
      'MODEL_OFF',
    ],
    networks: ['db', 'egress'],
  },
  web: {
    env: ['SITE_ADDRESS'],
    networks: ['front', 'public'],
    mounts: ['volume caddy-config /config', 'volume caddy-data /data'],
    ports: ['443', '80'],
    capAdd: ['NET_BIND_SERVICE'],
  },
};
// Everything else a service could set (pid, ipc, userns_mode, devices, secrets, configs,
// volumes_from, privileged, env_file, network_mode, user, sysctls, ...) is refused by name.
// prettier-ignore
const SERVICE_OPTIONS = new Set([
  'build', 'cap_add', 'cap_drop', 'command', 'depends_on', 'entrypoint', 'environment',
  'group_add', 'healthcheck', 'image', 'init', 'logging', 'mem_limit', 'networks', 'ports',
  'read_only', 'restart', 'security_opt', 'stop_grace_period', 'tmpfs', 'volumes',
]);
const BUILD_OPTIONS = new Set(['context', 'dockerfile', 'target']);
const NETWORKS = { db: true, front: true, public: false, egress: false }; // true: internal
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
    for (const option of extra(service, SERVICE_OPTIONS)) must(false, `${name} sets ${option}`);

    for (const key of Object.keys(service.environment ?? {})) {
      must(allowed.env.includes(key), `${name} has the variable ${key}`);
    }
    must(
      same(Object.keys(service.networks ?? {}), allowed.networks),
      `${name} must be on the networks ${allowed.networks} only`,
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

    // A mount is a named volume of this file or, for the judge alone, the Docker socket.
    const mounts = (service.volumes ?? []).map((m) => `${m.type} ${m.source} ${m.target}`);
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
    if (name === 'postgres') {
      // The official image starts as root and needs a writable root; it is on `db` only.
      must(
        /@sha256:[0-9a-f]{64}$/.test(service.image ?? ''),
        'postgres: the image must be pinned by sha256',
      );
      must(service.build === undefined, 'postgres must not be built here');
    } else {
      must(service.read_only === true, `${name} must be read-only`);
      must(same(service.cap_drop, ['ALL']), `${name}: cap_drop must be ALL`);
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
