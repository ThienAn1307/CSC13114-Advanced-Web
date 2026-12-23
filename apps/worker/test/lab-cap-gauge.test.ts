import { afterAll, beforeAll, expect, it } from 'vitest';
import { observeModelSpend } from '../../../packages/telemetry/src/metrics.ts';
import { memoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';
import type { MemoryMetrics } from '../../../packages/telemetry/test/memory-metrics.ts';

// decisions.md D28: the dashboard shows the cap that applies, the smaller of the lab's and D8's.
let meters: MemoryMetrics;
beforeAll(() => {
  meters = memoryMetrics();
  const lab = (labId: string, ownCap: number | null) => ({ labId, calls: 1, spendUsd: 0, ownCap });
  observeModelSpend(
    () => Promise.resolve([lab('lower', 5), lab('higher', 500), lab('none', null)]),
    200,
  );
});
afterAll(async () => {
  await meters?.stop();
});

it('the cap gauge shows the cap that applies to each lab', async () => {
  const points = await meters.named('leetkob_model_cap_calls');
  const caps = points.filter((point) => point.attributes.kind === 'cap');
  expect(Object.fromEntries(caps.map((p) => [p.attributes.lab as string, p.value]))).toEqual({
    lower: 5,
    higher: 200,
    none: 200,
  });
});
