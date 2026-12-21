// Turns the event log of one load run (load/run.mjs) into its summary. Pure: no clock, no I/O.
//
// Events, `at` in epoch milliseconds, `status` always the HTTP status (0 when no response came):
//   { type: 'login', student, at, status }                         every login attempt
//   { type: 'send',  student, key, at, status, id?, receivedAt? }   every POST attempt, `at` when the
//                                                                   client sent it; on a 202, id and
//                                                                   the server's receivedAt (ISO)
//   { type: 'poll',  student, key, id, at, status, state? }         a GET whose state changed, or not a 200
//   { type: 'list',  student, at, status, extraIds?, verdict? }     the student's list after the run

const FINAL = new Set(['judged', 'failed']);

/** Nearest rank: the smallest value with at least p% of the values at or below it. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());

export function summarize(events) {
  const keys = new Map();
  const keyOf = (event) => {
    if (!keys.has(event.key)) {
      keys.set(event.key, { student: event.student, sends: [], ids: new Set(), state: null });
    }
    return keys.get(event.key);
  };
  const verdicts = {};
  let serverErrors = 0;
  let noResponse = 0;
  let extraOnServer = 0;
  let listsRead = 0;
  const loggedIn = new Set();
  const lastLogin = new Map();
  const sent = new Set();

  for (const event of events) {
    if (event.status >= 500) serverErrors++;
    if (event.status === 0) noResponse++;
    if (event.type === 'login') {
      lastLogin.set(event.student, event.status);
      if (event.status === 200) loggedIn.add(event.student);
    } else if (event.type === 'send') {
      sent.add(event.student);
      const entry = keyOf(event);
      entry.sends.push(event);
      if (event.status === 202 && event.id) entry.ids.add(event.id);
    } else if (event.type === 'poll') {
      const entry = keyOf(event);
      entry.lastPoll = event.status;
      if (!event.state) continue;
      entry.state = event.state;
      if (FINAL.has(event.state) && entry.finalAt === undefined) entry.finalAt = event.at;
    } else if (event.type === 'list' && event.status === 200) {
      listsRead++;
      extraOnServer += event.extraIds?.length ?? 0;
      if (event.verdict) verdicts[event.verdict] = (verdicts[event.verdict] ?? 0) + 1;
    }
  }

  const failures = {};
  const fail = (reason) => (failures[reason] = (failures[reason] ?? 0) + 1);
  const firstSends = [];
  // Server receivedAt of the keys accepted on their first attempt: when the burst reached the
  // server. A key accepted only on a retry arrived after a backoff, so it is left out.
  const firstReceived = [];
  const times = [];
  let accepted = 0;
  let final = 0;
  let judged = 0;
  let createdTwice = extraOnServer;
  let retried429 = 0;
  let lastFinalAt = null;

  for (const [student, status] of lastLogin) {
    if (!loggedIn.has(student) && !sent.has(student)) fail(`login http ${status}`);
  }

  for (const entry of keys.values()) {
    if (entry.sends.length === 0) continue;
    const firstAt = Math.min(...entry.sends.map((send) => send.at));
    firstSends.push(firstAt);
    const first = entry.sends.find((send) => send.at === firstAt);
    const receivedAt = first.status === 202 ? Date.parse(first.receivedAt) : NaN;
    if (Number.isFinite(receivedAt)) firstReceived.push(receivedAt);
    if (entry.sends.some((send) => send.status === 429)) retried429++;
    if (entry.ids.size > 1) createdTwice += entry.ids.size - 1;
    if (entry.ids.size === 0) {
      const last = entry.sends.at(-1);
      fail(last.status === 0 ? 'no response' : `http ${last.status}`);
      continue;
    }
    accepted++;
    if (entry.finalAt === undefined) {
      fail(
        entry.lastPoll !== undefined && entry.lastPoll !== 200
          ? `poll http ${entry.lastPoll}`
          : `still ${entry.state ?? 'queued'}`,
      );
      continue;
    }
    final++;
    times.push(entry.finalAt - firstAt);
    lastFinalAt = Math.max(lastFinalAt ?? 0, entry.finalAt);
    if (entry.state === 'judged') judged++;
    else fail(`state ${entry.state}`);
  }

  const firstSendAt = firstSends.length ? Math.min(...firstSends) : null;
  const lastSendAt = firstSends.length ? Math.max(...firstSends) : null;
  const firstReceivedAt = firstReceived.length ? Math.min(...firstReceived) : null;
  // Every 202, retries too, as run.mjs's duplicate check: the run's first submission, with 10 s
  // of margin, is where the server-side count of model calls starts.
  const allReceived = events
    .filter((e) => e.type === 'send' && e.status === 202)
    .map((e) => Date.parse(e.receivedAt))
    .filter(Number.isFinite);
  const usageSince = allReceived.length ? Math.min(...allReceived) - 10_000 : null;
  const lastReceivedAt = firstReceived.length ? Math.max(...firstReceived) : null;
  return {
    loggedIn: loggedIn.size,
    submissions: firstSends.length,
    accepted,
    final,
    judged,
    failures,
    createdTwice,
    serverErrors,
    noResponse,
    listsRead,
    retried429,
    verdicts,
    p50Ms: percentile(times, 50),
    p95Ms: percentile(times, 95),
    // The queue is drained only when every accepted submission reached a final state.
    drainMs: final === accepted && accepted > 0 ? lastFinalAt - firstSendAt : null,
    firstSendAt: iso(firstSendAt),
    lastSendAt: iso(lastSendAt),
    sendSpreadMs: firstSendAt === null ? null : lastSendAt - firstSendAt,
    firstReceivedAt: iso(firstReceivedAt),
    lastReceivedAt: iso(lastReceivedAt),
    receivedSpreadMs: firstReceivedAt === null ? null : lastReceivedAt - firstReceivedAt,
    modelUsageSince: iso(usageSince),
  };
}

const seconds = (ms) => (ms === null ? 'n/a' : `${(ms / 1000).toFixed(1)} s`);
const counts = (map) =>
  Object.keys(map).length === 0
    ? 'none'
    : Object.entries(map)
        .map(([name, n]) => `${name}: ${n}`)
        .join(', ');

/** The summary as the lines run.mjs prints; RESULT.md quotes them unchanged. */
export function formatSummary(summary) {
  return [
    `logged in:               ${summary.loggedIn}`,
    `submissions sent:        ${summary.submissions}`,
    `accepted (202):          ${summary.accepted}`,
    `final (judged/failed):   ${summary.final}`,
    `judged:                  ${summary.judged}`,
    `not judged, by status:   ${counts(summary.failures)}`,
    `created twice:           ${summary.createdTwice}`,
    `duplicate check:         ${summary.listsRead} of ${summary.loggedIn} lists read`,
    `5xx responses:           ${summary.serverErrors}`,
    `no response (retried):   ${summary.noResponse}`,
    `keys retried after 429:  ${summary.retried429}`,
    `verdicts:                ${counts(summary.verdicts)}`,
    `submit-to-result p50:    ${seconds(summary.p50Ms)} (of the ${summary.final} final)`,
    `submit-to-result p95:    ${seconds(summary.p95Ms)} (of the ${summary.final} final)`,
    `time to drain the queue: ${summary.drainMs === null ? 'not drained' : seconds(summary.drainMs)}`,
    `first send, client-side: ${summary.firstSendAt ?? 'n/a'}`,
    `last send, client-side:  ${summary.lastSendAt ?? 'n/a'} (spread ${summary.sendSpreadMs ?? 'n/a'} ms)`,
    `first received, server-side (first-attempt 202s): ${summary.firstReceivedAt ?? 'n/a'}`,
    `last received, server-side (first-attempt 202s):  ${summary.lastReceivedAt ?? 'n/a'} (spread ${summary.receivedSpreadMs ?? 'n/a'} ms)`,
    // A student cannot see whether a check reached the model or its cost; the call log can.
    // Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
    summary.modelUsageSince === null
      ? 'reached the model, cost: n/a (no submission accepted)'
      : `reached the model, cost: not visible to a student; on the server run\n  npm run load-usage --workspace @leetkob/db -- --since ${summary.modelUsageSince}`,
  ].join('\n');
}
