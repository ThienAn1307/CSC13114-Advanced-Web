import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { classMembers, classes, labConstraints, labTestCases, labs, users } from './schema.js';
import type { Database } from './submission-data.js';

const DAY = 24 * 60 * 60 * 1000;
/**
 * How long the load lab stays open after a seed. Long enough that a grader who runs the load
 * container weeks after we seeded still finds it open (a closed lab answers 409, which run.mjs
 * does not retry). Seeding again moves the deadline to this many days after the new seed.
 */
export const LOAD_LAB_OPEN_DAYS = 90;
const scrypt = promisify(scryptCallback);

/** Fixed ids of the load test's class and lab (load/run.mjs takes the lab as LAB_ID). */
export const LOAD = {
  class: '00000000-0000-4000-8000-0000000c1a57',
  lab: '00000000-0000-4000-8000-0000000005ab',
} as const;

/** The lab load/run.mjs submits to: two integers in, their sum out. */
const CASES = [
  { input: '1 2\n', expectedOutput: '3\n' },
  { input: '-7 7\n', expectedOutput: '0\n' },
  { input: '1000000000 1000000000\n', expectedOutput: '2000000000\n' },
];

/**
 * One constraint for each path of the checker, so the run measures both: a ban list that the hard
 * rules decide from the tokens (packages/checker/src/hard-rules.ts), and one only the model can
 * decide, so each submission needs a model call (counted against the D8 caps, per lab and per
 * day: a call over a cap is not made, and the verdict is `unsure` with the cause `cost-cap`).
 */
const CONSTRAINTS = [
  { text: 'Do not use `std::sort`.', deductionHundredths: 50 },
  {
    text: 'Store a and b in a type wide enough to hold their sum without overflow.',
    deductionHundredths: 50,
  },
];

const pad = (n: number) => String(n).padStart(3, '0');

/** `--load-students 80` or `--load-students=80`; null when the flag is absent. */
export function loadStudentsFlag(argv: string[]): number | null {
  const index = argv.findIndex((arg) => arg.split('=')[0] === '--load-students');
  if (index === -1) return null;
  const arg = argv[index]!;
  const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[index + 1];
  if (!value || !/^\d{1,3}$/.test(value) || Number(value) < 1) {
    throw new Error('--load-students takes a whole number from 1 to 999.');
  }
  return Number(value);
}

// The same format as apps/api/src/auth/password.ts (the test checks it with that verifyPassword).
// packages/db cannot import from apps/api, which depends on it.
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${key.toString('hex')}`;
}

/**
 * load-001..load-NNN, students of the load class only, so the load never touches the seed's
 * classes. Safe to run again: the password is replaced and the lab window moves with `now`.
 * The password is never logged or stored in clear; it comes from the caller (LOAD_PASSWORD).
 */
export async function seedLoadStudents(
  db: Database,
  now: Date,
  count: number,
  password: string,
): Promise<void> {
  if (password.length < 12 || password.length > 1024) {
    throw new Error('LOAD_PASSWORD must be 12 to 1024 characters.');
  }
  const rows = await Promise.all(
    Array.from({ length: count }, async (_, i) => ({
      id: `00000000-0000-4000-8000-0000000d0${pad(i + 1)}`,
      email: `load-${pad(i + 1)}@leetkob.test`,
      displayName: `Load ${pad(i + 1)}`,
      role: 'student' as const,
      passwordHash: await hashPassword(password),
    })),
  );

  await db.transaction(async (tx) => {
    await tx
      .insert(classes)
      .values({ id: LOAD.class, code: 'LOAD-TEST', name: 'Load test (not a real class)' })
      .onConflictDoNothing();
    for (const row of rows) {
      await tx
        .insert(users)
        .values(row)
        .onConflictDoUpdate({ target: users.id, set: { passwordHash: row.passwordHash } });
    }
    await tx
      .insert(classMembers)
      .values(rows.map((row) => ({ classId: LOAD.class, userId: row.id })))
      .onConflictDoNothing();

    const window = {
      opensAt: new Date(now.getTime() - DAY),
      deadlineAt: new Date(now.getTime() + LOAD_LAB_OPEN_DAYS * DAY),
    };
    await tx
      .insert(labs)
      .values({
        id: LOAD.lab,
        classId: LOAD.class,
        title: 'Load test: sum of two integers',
        statement: 'Read two integers a and b and print a + b.',
        ...window,
      })
      .onConflictDoUpdate({ target: labs.id, set: window });
    await tx
      .insert(labTestCases)
      .values(
        CASES.map((c, i) => ({
          id: `00000000-0000-4000-8000-0000000e0${pad(i + 1)}`,
          labId: LOAD.lab,
          position: i + 1,
          ...c,
        })),
      )
      .onConflictDoNothing();
    await tx
      .insert(labConstraints)
      .values(
        CONSTRAINTS.map((c, i) => ({
          id: `00000000-0000-4000-8000-0000000e1${pad(i + 1)}`,
          labId: LOAD.lab,
          position: i,
          ...c,
        })),
      )
      .onConflictDoNothing();
  });
}
