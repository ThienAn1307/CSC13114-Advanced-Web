import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { ModelCallLog } from '../src/model-calls.js';
import type { CallStart } from '../src/model-calls.js';
import { labConstraints, labs, modelCalls, submissions } from '../src/schema.js';
import { SEED, seed } from '../src/seed.js';
import { readModelSpend } from '../src/telemetry-readings.js';
import { createTestDatabase } from './test-database.js';
import type { TestDatabase } from './test-database.js';

// decisions.md D28: a lab may have a cap of its own, below the cap every lab has (D8).
let database: TestDatabase;
let log: ModelCallLog;
const constraints = { open: randomUUID(), closed: randomUUID() };
const DAY = 1000;

beforeAll(async () => {
  database = await createTestDatabase();
  log = new ModelCallLog(database.db);
  await seed(database.db, new Date());
  for (const lab of ['open', 'closed'] as const) {
    await database.db.insert(labConstraints).values({
      id: constraints[lab],
      labId: SEED.labs[lab],
      text: 'Use recursion.',
      deductionHundredths: 100,
      position: 1,
    });
  }
});

afterAll(async () => {
  await database?.drop();
});

beforeEach(async () => {
  await database.db.delete(modelCalls);
  await database.db.delete(submissions);
  await database.db.update(labs).set({ maxModelCalls: null });
});

const capOf = (lab: 'open' | 'closed', maxModelCalls: number | null) =>
  database.db.update(labs).set({ maxModelCalls }).where(eq(labs.id, SEED.labs[lab]));

async function call(lab: 'open' | 'closed' = 'open'): Promise<CallStart> {
  const submissionId = randomUUID();
  await database.db.insert(submissions).values({
    id: submissionId,
    labId: SEED.labs[lab],
    studentId: SEED.users.student,
    source: 'int main() {}',
    sizeBytes: 13,
    receivedAt: new Date(),
  });
  return {
    submissionId,
    labId: SEED.labs[lab],
    constraintId: constraints[lab],
    attempt: 1,
    model: 'fake-model',
    prompt: 'the prompt',
  };
}

it("a lab's own cap stops its calls, and no other lab's", async () => {
  await capOf('open', 1);
  expect(await log.start(await call(), 100, DAY)).not.toBeNull();
  expect(await log.start(await call(), 100, DAY)).toBeNull();
  expect(await log.start(await call('closed'), 100, DAY)).not.toBeNull();
  expect(await log.start(await call('closed'), 100, DAY)).not.toBeNull();
});

it('a lab cannot raise the cap every lab has', async () => {
  await capOf('open', 100);
  expect(await log.start(await call(), 1, DAY)).not.toBeNull();
  expect(await log.start(await call(), 1, DAY)).toBeNull();
});

it('a lab with no cap of its own keeps the cap every lab has', async () => {
  expect(await log.start(await call(), 2, DAY)).not.toBeNull();
  expect(await log.start(await call(), 2, DAY)).not.toBeNull();
  expect(await log.start(await call(), 2, DAY)).toBeNull();
});

it.each([0, -1, 1001])('the database refuses a cap of %i', async (cap) => {
  await expect(capOf('open', cap)).rejects.toMatchObject({
    cause: { constraint: 'labs_max_model_calls_check' },
  });
});

it("the dashboard's reading carries the lab's own cap, or none", async () => {
  await capOf('open', 5);
  await log.start(await call(), 100, DAY);
  await log.start(await call('closed'), 100, DAY);
  const readings = new Map((await readModelSpend(database.db)).map((lab) => [lab.labId, lab]));
  expect(readings.get(SEED.labs.open)).toMatchObject({ calls: 1, ownCap: 5 });
  expect(readings.get(SEED.labs.closed)).toMatchObject({ calls: 1, ownCap: null });
});
