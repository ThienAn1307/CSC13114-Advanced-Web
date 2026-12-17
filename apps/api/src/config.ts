import { isIP } from 'node:net';

export interface ApiConfig {
  jwtSecret: string;
  port: number;
  trustedProxyIp?: string;
  /** docs/contract/get-version.md: 40 lowercase hex characters, or "unknown". */
  commit?: string;
}

/**
 * Turns GIT_SHA (set by deploy/up.sh from `git rev-parse HEAD`) into the `commit` that
 * GET /v1/version answers. Contract: missing, blank or not 40 hex characters gives "unknown";
 * uppercase hex is answered in lowercase; the value given is never echoed.
 */
export function commitFrom(gitSha: string | undefined): string {
  const value = gitSha?.trim() ?? '';
  return /^[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : 'unknown';
}

/** Reads only the supplied environment; invalid values are never echoed. */
export function validateConfig(env: NodeJS.ProcessEnv): ApiConfig {
  if (!env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET is required.');
  // A blank PORT (`.env.example` ships `PORT=`) means unset, so the default applies.
  const rawPort = env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3000;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  const trustedProxyIp = env.TRUST_PROXY_IP?.trim();
  if (trustedProxyIp && !isIP(trustedProxyIp)) {
    throw new Error('TRUST_PROXY_IP must be a single IP address.');
  }
  return {
    jwtSecret: env.JWT_SECRET,
    port,
    ...(trustedProxyIp ? { trustedProxyIp } : {}),
    commit: commitFrom(env.GIT_SHA),
  };
}

export const API_CONFIG = Symbol('API_CONFIG');
