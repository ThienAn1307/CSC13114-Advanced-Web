import { requireDatabaseUrl } from '../../../packages/db/src/client.js';

export interface CheckConfig {
  databaseUrl: string;
  /** Null with MODEL_OFF=1: no client is created and no connection is opened. */
  gemini: { apiKey: string; model: string } | null;
  maxCallsPerLab: number;
  /** For the whole deployment, in any 24 hours. */
  maxCallsPerDay: number;
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite'; // decisions.md D8
/** 80 submissions with 2 semantic constraints are 160 calls; the free tier has 500 a day (D8). */
const DEFAULT_CAP = '200';
/** One call can be 3 requests (2 retries): 160 × 3 = 480, under the free tier's 500 a day (D8). */
const DEFAULT_DAY_CAP = '160';

/** Checked at startup; no message repeats a value. */
export function checkConfig(env: NodeJS.ProcessEnv): CheckConfig {
  // D12: the process that holds the model key has no access to Docker.
  if (env.DOCKER_HOST !== undefined) throw new Error('The check worker must not have DOCKER_HOST.');
  const cap = env.MAX_MODEL_CALLS_PER_LAB ?? DEFAULT_CAP;
  if (!/^[1-9]\d{0,5}$/.test(cap)) {
    throw new Error('MAX_MODEL_CALLS_PER_LAB must be a whole number above 0.');
  }
  const dayCap = env.MAX_MODEL_CALLS_PER_DAY ?? DEFAULT_DAY_CAP;
  if (!/^[1-9]\d{0,5}$/.test(dayCap)) {
    throw new Error('MAX_MODEL_CALLS_PER_DAY must be a whole number above 0.');
  }
  // Empty is how compose passes an unset variable. Any other value is a mistake, not "on".
  const off = env.MODEL_OFF ?? '';
  if (off !== '' && off !== '1') throw new Error('MODEL_OFF must be 1, or not set.');
  let gemini: CheckConfig['gemini'] = null;
  if (off !== '1') {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new Error('GEMINI_API_KEY is required, or set MODEL_OFF=1.');
    // fetch repeats a header value it cannot send in its error, which the call log keeps: stop here.
    if (!/^[\x21-\x7e]+$/.test(apiKey)) {
      throw new Error('GEMINI_API_KEY has a space, a line break or another character no key has.');
    }
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    // The name becomes part of the request's URL.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model)) {
      throw new Error('GEMINI_MODEL must be a model name: letters, digits, dot, dash, underscore.');
    }
    gemini = { apiKey, model };
  }
  return {
    databaseUrl: requireDatabaseUrl(env),
    gemini,
    maxCallsPerLab: Number(cap),
    maxCallsPerDay: Number(dayCap),
  };
}
