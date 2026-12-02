import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll } from 'vitest';
import { labConstraints, labs, judgeResults, submissions, users } from '../src/schema.js';
import { SEED, seed } from '../src/seed.js';
import { createTestDatabase } from './test-database.js';
import type { TestDatabase } from './test-database.js';

export const SOURCE = 'int main() {}';

let current: TestDatabase | undefined;
/** The database of the running test file; call `useTestDatabase()` once at the top of the file. */
export const database = {
  get db() {
    return current!.db;
  },
};

export function useTestDatabase(): void {
  beforeAll(async () => {
    current = await createTestDatabase();
    await seed(current.db, new Date());
  });
  afterAll(async () => {
    await current?.drop();
  });
}

/** mulberry32: a small seeded generator, so a seed always gives the same floats in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function newLab(constraintCount = 1) {
  const labId = randomUUID();
  const now = Date.now();
  await database.db.insert(labs).values({
    id: labId,
    classId: SEED.classes.sorting,
    title: `Lab ${labId}`,
    opensAt: new Date(now - 86_400_000),
    deadlineAt: new Date(now + 86_400_000),
  });
  const constraintIds = Array.from({ length: constraintCount }, () => randomUUID());
  await database.db.insert(labConstraints).values(
    constraintIds.map((id, position) => ({
      id,
      labId,
      text: `Constraint ${position}`,
      deductionHundredths: 100,
      position,
    })),
  );
  return { labId, constraintIds };
}

/** An Accepted submission of a new student, received `agoMs` ago. */
export async function submit(labId: string, agoMs = 0, studentId?: string): Promise<string> {
  let student = studentId;
  if (student === undefined) {
    student = randomUUID();
    await database.db.insert(users).values({
      id: student,
      email: `${student}@example.test`,
      displayName: 'Student',
      role: 'student',
    });
  }
  const id = randomUUID();
  await database.db.insert(submissions).values({
    id,
    labId,
    studentId: student,
    source: SOURCE,
    sizeBytes: SOURCE.length,
    receivedAt: new Date(Date.now() - agoMs),
    status: 'judged',
  });
  await database.db
    .insert(judgeResults)
    .values({ submissionId: id, status: 'AC', finishedAt: new Date() });
  return id;
}
