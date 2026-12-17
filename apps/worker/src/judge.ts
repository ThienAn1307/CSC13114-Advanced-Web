// Entry point. Tracing starts first (A7): its hook must be in place before `pg` is loaded, so the
// worker itself is imported only after it.
import { startTracing } from '../../../packages/telemetry/src/tracing.ts';

await startTracing('judge');
await import('./judge-main.ts');
