import { createDb, requireDatabaseUrl } from './client.js';
import { LOAD, loadStudentsFlag, seedLoadStudents } from './load-seed.js';
import { seed } from './seed.js';

// `--load-students 80` also writes the load test's class, lab and students (load/run.mjs).
// Their password comes from LOAD_PASSWORD only, so it is never in code or on the command line.
const loadStudents = loadStudentsFlag(process.argv.slice(2));
const loadPassword = process.env.LOAD_PASSWORD ?? '';
if (loadStudents !== null && loadPassword.length < 12) {
  console.error('--load-students needs LOAD_PASSWORD, at least 12 characters.');
  process.exit(1);
}

const handle = createDb(requireDatabaseUrl());
try {
  const now = new Date();
  await seed(handle.db, now);
  console.log('Seed data written.');
  if (loadStudents !== null) {
    await seedLoadStudents(handle.db, now, loadStudents, loadPassword);
    const last = String(loadStudents).padStart(3, '0');
    console.log(`Load students load-001..load-${last} written. LAB_ID=${LOAD.lab}`);
  }
} finally {
  await handle.close();
}
