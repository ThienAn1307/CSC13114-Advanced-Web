import { and, eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyPassword } from '../../../apps/api/src/auth/password.js';
import { LOAD, loadStudentsFlag, seedLoadStudents } from '../src/load-seed.js';
import { classMembers, labConstraints, labTestCases, labs, users } from '../src/schema.js';
import { SEED, seed } from '../src/seed.js';
import { createTestDatabase } from './test-database.js';
import type { TestDatabase } from './test-database.js';

const NOW = new Date('2026-12-16T10:00:00.000Z');
// Made up for the test; the real one comes from LOAD_PASSWORD and is never in code.
const PASSWORD = 'test-only-password-1';
const DAY = 24 * 60 * 60 * 1000;

let database: TestDatabase;

beforeAll(async () => {
  database = await createTestDatabase();
  await seed(database.db, NOW);
});

afterAll(async () => {
  await database?.drop();
});

const loadUsers = () =>
  database.db
    .select({ id: users.id, email: users.email, role: users.role, hash: users.passwordHash })
    .from(users)
    .where(like(users.email, 'load-%'))
    .orderBy(users.email);

describe('seed --load-students', () => {
  it('reads the number of load students from the arguments', () => {
    expect(loadStudentsFlag([])).toBeNull();
    expect(loadStudentsFlag(['--load-students', '80'])).toBe(80);
    expect(loadStudentsFlag(['--load-students=5'])).toBe(5);
    for (const bad of [['--load-students'], ['--load-students', '0'], ['--load-students', '8x']]) {
      expect(() => loadStudentsFlag(bad)).toThrow();
    }
  });

  it('refuses a password shorter than 12 characters and writes nothing', async () => {
    await expect(seedLoadStudents(database.db, NOW, 3, 'short')).rejects.toThrow();
    expect(await loadUsers()).toEqual([]);
  });

  it('creates load-001..load-NNN in their own class, with an open lab that has tests', async () => {
    await seedLoadStudents(database.db, NOW, 3, PASSWORD);

    const created = await loadUsers();
    expect(created.map((u) => u.email)).toEqual([
      'load-001@leetkob.test',
      'load-002@leetkob.test',
      'load-003@leetkob.test',
    ]);
    expect(created.every((u) => u.role === 'student')).toBe(true);
    for (const u of created) expect(await verifyPassword(PASSWORD, u.hash!)).toBe(true);

    const members = await database.db
      .select({ classId: classMembers.classId })
      .from(classMembers)
      .innerJoin(users, eq(users.id, classMembers.userId))
      .where(like(users.email, 'load-%'));
    expect(members).toEqual(created.map(() => ({ classId: LOAD.class })));
    expect(Object.values(SEED.classes)).not.toContain(LOAD.class);

    const [lab] = await database.db.select().from(labs).where(eq(labs.id, LOAD.lab));
    expect(lab?.classId).toBe(LOAD.class);
    expect(lab!.opensAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    expect(lab!.deadlineAt.getTime()).toBeGreaterThan(NOW.getTime());
    const cases = await database.db
      .select()
      .from(labTestCases)
      .where(eq(labTestCases.labId, LOAD.lab));
    expect(cases.length).toBeGreaterThan(0);
  });

  it('can run again, and the new password replaces the old one', async () => {
    const later = new Date(NOW.getTime() + 3 * 24 * 60 * 60 * 1000);
    await seedLoadStudents(database.db, later, 3, `${PASSWORD}-new`);

    const created = await loadUsers();
    expect(created).toHaveLength(3);
    expect(await verifyPassword(`${PASSWORD}-new`, created[0]!.hash!)).toBe(true);
    expect(await verifyPassword(PASSWORD, created[0]!.hash!)).toBe(false);
    const [lab] = await database.db
      .select()
      .from(labs)
      .where(and(eq(labs.id, LOAD.lab), eq(labs.classId, LOAD.class)));
    expect(lab!.deadlineAt.getTime()).toBeGreaterThan(later.getTime());
  });

  it('gives the load lab one hard-rule constraint and one that only the model can check', async () => {
    await seedLoadStudents(database.db, NOW, 3, PASSWORD);
    await seedLoadStudents(database.db, NOW, 3, PASSWORD);

    const constraints = await database.db
      .select({ text: labConstraints.text, position: labConstraints.position })
      .from(labConstraints)
      .where(eq(labConstraints.labId, LOAD.lab))
      .orderBy(labConstraints.position);
    // Seeding twice writes them once.
    expect(constraints).toHaveLength(2);
    // packages/checker/src/hard-rules.ts: "Do not use" with names in backticks is a ban list,
    // decided from the tokens without the model.
    expect(constraints[0]!.text).toBe('Do not use `std::sort`.');
    // Any other constraint goes to the model, so the load run makes model calls.
    expect(constraints[1]!.text).not.toMatch(/^do not (use|call)\b/i);
  });

  it('keeps the load lab open for at least 60 days, so a run weeks after seeding is not 409', async () => {
    await seedLoadStudents(database.db, NOW, 3, PASSWORD);

    const [lab] = await database.db.select().from(labs).where(eq(labs.id, LOAD.lab));
    expect(lab!.deadlineAt.getTime()).toBeGreaterThanOrEqual(NOW.getTime() + 60 * DAY);
  });
});
