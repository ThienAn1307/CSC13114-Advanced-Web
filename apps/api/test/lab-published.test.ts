import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { labs } from '../../../packages/db/src/schema.js';
import { SEED, seed } from '../../../packages/db/src/seed.js';
import { createTestDatabase } from '../../../packages/db/test/test-database.js';
import type { TestDatabase } from '../../../packages/db/test/test-database.js';
import { PostgresLabs } from '../src/classes/postgres-labs.js';

let database: TestDatabase;
beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, new Date());
});
afterAll(async () => {
  await database?.drop();
});

it('the list of labs tells the TA, not a student, which lab is published', async () => {
  const classId = SEED.classes.sorting;
  const list = (id: string, role: 'ta' | 'student') =>
    new PostgresLabs(database.db).list({ id, role }, classId);
  const first = (await list(SEED.users.ta, 'ta'))![0]!;
  expect(first).not.toHaveProperty('publishedAt');

  const publishedAt = new Date('2026-12-31T02:20:21.000Z');
  await database.db
    .update(labs)
    .set({ publishedAt })
    .where(and(eq(labs.classId, classId), eq(labs.id, first.id)));

  const find = (rows: { id: string }[] | null) => rows!.find((row) => row.id === first.id);
  expect(find(await list(SEED.users.ta, 'ta'))).toMatchObject({ publishedAt });
  expect(find(await list(SEED.users.student, 'student'))).not.toHaveProperty('publishedAt');
});
