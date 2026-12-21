// Entry point. Tracing starts first (A7): its hook must be in place before `node:http`, Express and
// `pg` are loaded, so the rest of the API is imported only after it.
import { startTracing } from '../../../packages/telemetry/src/tracing.js';

await startTracing('api');
await import('./serve.js');
