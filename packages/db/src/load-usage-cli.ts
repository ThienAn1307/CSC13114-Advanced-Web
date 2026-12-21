import { createDb, requireDatabaseUrl } from './client.js';
import { LOAD } from './load-seed.js';
import { formatModelUsage, modelUsage, sinceFlag } from './load-usage.js';

// `npm run load-usage --workspace @leetkob/db -- --since <time>`: how many submissions of a load
// run reached the model and what the calls cost, read from the deployment's call log. Read-only.
let since: Date;
try {
  since = sinceFlag(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}

const handle = createDb(requireDatabaseUrl());
try {
  console.log(formatModelUsage(await modelUsage(handle.db, LOAD.lab, since)));
} finally {
  await handle.close();
}
