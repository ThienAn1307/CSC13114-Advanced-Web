/**
 * The telemetry logger of the API (A6). Nest's own Logger is off (`logger: false` in app.ts), so a
 * line written there is lost: inject this one instead.
 */
export const API_LOG = Symbol('API_LOG');
export type { Logger as ApiLog } from '../../../packages/telemetry/src/logger.js';
