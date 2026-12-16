// Load test for PA#5 criterion 4: 80 students submit to one lab at once, and every submission is
// followed until the judge has a final result. Needs only the network; it reads no file.
//
//   BASE_URL       the deployment, e.g. https://leetkob.example (required)
//   LAB_ID         the load lab that `seed --load-students` printed (required)
//   LOAD_PASSWORD  the password of load-001..load-NNN (required; never printed)
//   LOAD_STUDENTS  how many students, default 80
//   POLL_MS        time between two GETs of one submission, default 2000
//   TIME_LIMIT_S   when polling stops, counted from the start, default 840 (14 min: the grader
//                  stops the container at 15 min, and the summary must be printed before that)
//
// Exit code 0 only when every submission was judged, none was created twice and no 5xx came back.
/* global fetch, AbortSignal, Headers -- web APIs that Node 24 provides as globals */
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { clearInterval, setInterval } from 'node:timers';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';
import { formatSummary, summarize } from './report.mjs';

const env = process.env;
for (const name of ['BASE_URL', 'LAB_ID', 'LOAD_PASSWORD']) {
  if (!env[name]) {
    console.error(`${name} is required.`);
    process.exit(2);
  }
}
const BASE_URL = env.BASE_URL.replace(/\/+$/, '');
const LAB_ID = env.LAB_ID.toLowerCase();
const STUDENTS = Number(env.LOAD_STUDENTS ?? 80);
if (!Number.isInteger(STUDENTS) || STUDENTS < 1 || STUDENTS > 999) {
  console.error('LOAD_STUDENTS must be a whole number from 1 to 999.');
  process.exit(2);
}
const POLL_MS = Number(env.POLL_MS ?? 2000);
const started = Date.now();
const deadline = started + Number(env.TIME_LIMIT_S ?? 840) * 1000;

// The load lab: read two integers, print their sum (packages/db/src/load-seed.ts).
const source = (student) =>
  `// ${student}\n#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b << "\\n";\n}\n`;

const events = [];
const log = (event) => events.push({ ...event, at: event.at ?? Date.now() });
const left = () => deadline - Date.now();

/** One HTTP request. A request that gets no response returns status 0, never throws. */
async function call(method, path, { token, key, body } = {}) {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (key) headers['idempotency-key'] = key;
  if (body !== undefined) headers['content-type'] = 'application/json';
  try {
    const response = await fetch(new URL(path, `${BASE_URL}/`), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(Math.max(1000, Math.min(30_000, left()))),
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // A proxy error page is not JSON; the status is what counts.
    }
    return { status: response.status, json, headers: response.headers };
  } catch {
    return { status: 0, json: null, headers: new Headers() };
  }
}

/** Wait before a retry: Retry-After when the server sends one, else 1, 2, 4 s up to 10 s. */
function backoff(attempt, headers) {
  const retryAfter = Number(headers.get('retry-after'));
  const ms = retryAfter > 0 ? retryAfter * 1000 : Math.min(10_000, 1000 * 2 ** attempt);
  return sleep(Math.min(ms + Math.random() * 250, Math.max(0, left())));
}

const retryable = (status) => status === 0 || status === 429 || status >= 500;

async function login(student) {
  for (let attempt = 0; left() > 0; attempt++) {
    const r = await call('POST', '/v1/auth/login', {
      body: { email: `${student}@leetkob.test`, password: env.LOAD_PASSWORD },
    });
    log({ type: 'login', student, status: r.status });
    if (r.status === 200 && r.json?.accessToken) return r.json.accessToken;
    if (!retryable(r.status)) return null;
    await backoff(attempt, r.headers);
  }
  return null;
}

/** POST until a 202; a 429, a 5xx or no response is retried with the SAME key and body. */
async function submit(student, token, key) {
  for (let attempt = 0; left() > 0; attempt++) {
    const r = await call('POST', `/v1/labs/${encodeURIComponent(LAB_ID)}/submissions`, {
      token,
      key,
      body: { source: source(student) },
    });
    const id = r.status === 202 ? r.json?.id : undefined;
    log({ type: 'send', student, key, status: r.status, ...(id ? { id } : {}) });
    if (id) return { id, location: r.headers.get('location'), receivedAt: r.json.receivedAt };
    if (!retryable(r.status)) return null;
    await backoff(attempt, r.headers);
  }
  return null;
}

let finals = 0;
async function follow(student, token, key, receipt) {
  let state = null;
  while (left() > 0) {
    await sleep(Math.min(POLL_MS, Math.max(0, left())));
    const r = await call('GET', receipt.location ?? `/v1/submissions/${receipt.id}`, { token });
    const next = r.status === 200 ? r.json?.status : undefined;
    if (r.status !== 200 || next !== state) {
      log({ type: 'poll', student, key, id: receipt.id, status: r.status, state: next });
    }
    if (next) state = next;
    if (state === 'judged' || state === 'failed') {
      finals++;
      return;
    }
  }
}

/** After the run: any other submission of this student to the load lab since the run began. */
async function check(student, token, receipt, since) {
  const r = await call('GET', '/v1/submissions', { token });
  if (r.status !== 200 || !Array.isArray(r.json))
    return log({ type: 'list', student, status: r.status });
  const mine = r.json.filter(
    (s) => s.labId === LAB_ID && Date.parse(s.receivedAt) >= since && s.id !== receipt?.id,
  );
  const verdict = r.json.find((s) => s.id === receipt?.id)?.status;
  log({ type: 'list', student, status: 200, extraIds: mine.map((s) => s.id), verdict });
}

const names = Array.from({ length: STUDENTS }, (_, i) => `load-${String(i + 1).padStart(3, '0')}`);
const iso = (ms) => new Date(ms).toISOString();
console.log(`load run: ${iso(started)}, ${BASE_URL}, lab ${LAB_ID}, ${STUDENTS} students`);

// 1. Log every student in before the first submission, so login time is not submission time.
const tokens = await Promise.all(names.map(login));
console.log(`logged in: ${tokens.filter(Boolean).length}/${STUDENTS} at ${iso(Date.now())}`);

// 2. All submissions at once, each student following their own until it is final.
const progress = setInterval(() => {
  const accepted = new Set(events.filter((e) => e.type === 'send' && e.id).map((e) => e.key));
  console.log(
    `t+${Math.round((Date.now() - started) / 1000)}s accepted ${accepted.size}, final ${finals}`,
  );
}, 30_000);
const receipts = await Promise.all(
  names.map(async (student, i) => {
    if (!tokens[i]) return null;
    const key = randomUUID();
    const receipt = await submit(student, tokens[i], key);
    if (receipt) await follow(student, tokens[i], key, receipt);
    return receipt;
  }),
);
clearInterval(progress);

// 3. Duplicates the client cannot see: more than one submission per student since the run began.
// Times are the server's own receivedAt; 10 s of margin before the first one.
const firstReceived = Math.min(...receipts.filter(Boolean).map((r) => Date.parse(r.receivedAt)));
if (Number.isFinite(firstReceived)) {
  await Promise.all(
    names.map(
      (student, i) => tokens[i] && check(student, tokens[i], receipts[i], firstReceived - 10_000),
    ),
  );
}

const summary = summarize(events);
console.log(`\nfinished: ${iso(Date.now())}\n${formatSummary(summary)}`);
for (const [i, student] of names.entries()) {
  const last = events.findLast((e) => e.student === student && e.type !== 'list');
  if (receipts[i] && last?.state === 'judged') continue;
  console.log(
    `not judged: ${student} last ${last?.type ?? 'none'} http ${last?.status ?? '-'} ${last?.state ?? ''}`,
  );
}
const ok = summary.judged === STUDENTS && summary.createdTwice === 0 && summary.serverErrors === 0;
process.exit(ok ? 0 : 1);
