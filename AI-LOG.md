# AI-LOG

## 2026-12-16 — Published lab results (A2, #66)

- **Tool:** ChatGPT Work and Codex.
- **Asked for:** Show students their published marks and TA-confirmed deductions.
- **Kept:** Student-only access and the same tie-breaking rule used at Publish.
- **Changed:** Commit `d16020f` limits the result query to submissions received by Publish.
- **Rejected:** The AI selected the latest upload, so a later submission could erase a deduction. The HTTP regression test in `78c72cd` expected the original submission ID and a mark of 950 after a new upload.
- **By hand:** I compared the two result screenshots and checked why Bao scored 9.50 while Linh scored 10.00 even though both submissions passed the judge.

## 2026-12-16 — Appeal storage and decision history (A3, #67)

- **Tool:** ChatGPT Work and Codex.
- **Asked for:** Allow one appeal per published deduction within seven days and retain every decision.
- **Kept:** Row locks and an append-only history of TA decisions.
- **Changed:** Commit `54d7d34` applies the same submission cutoff to appeal eligibility and published results.
- **Rejected:** The AI checked the newest upload when a student filed an appeal. The PostgreSQL test in `e15720a` reproduced `not-a-deduction` for a valid appeal on the original submission.
- **By hand:** I checked the three recorded events and confirmed that only acceptance changed the mark from 950 to 1000 hundredths of a point.

## 2026-12-16 — Appeal HTTP routes (A4, #68)

- **Tool:** ChatGPT Work and Codex.
- **Asked for:** Connect four appeal routes to PostgreSQL and verify that refused requests leave data unchanged.
- **Kept:** Role checks and identical 404 responses for unknown and inaccessible submissions.
- **Changed:** Commit `b26930a` explicitly typed the test helpers’ actor parameter as `Actor`, preserving the original assertions.
- **Rejected:** TypeScript reported `TS2345` when the AI-generated fixture inferred a type too narrow to accept a TA from another class.
- **By hand:** I compared the pre-Publish refusal (409) and the cross-student curl response (404) with the appeal contract.

## 2026-12-16 — Student and TA appeal workflow (A5, #69)

- **Tool:** ChatGPT Work and Codex.
- **Asked for:** Let students appeal deductions and see the outcome after a TA rejects, reopens or accepts an appeal.
- **Kept:** Draft preservation, tab-scoped sessions and polling for corrected marks.
- **Changed:** Commit `2e41238` refreshes the queue after HTTP 409 and shows the other TA’s decision without resubmitting.
- **Rejected:** The AI left a decided appeal marked as pending. The regression test in `ee9f999` failed with `Unable to find an element with the text: Accepted` after a conflicting rejection.
- **By hand:** I compared screenshots 05a and 05b to check that Bao saw the rejection reason and that the corrected mark of 10.00 persisted after reload.

Codex also ran the [six-step Chromium walkthrough](https://github.com/ThienAn1307/CSC13114-Advanced-Web/tree/1051c96/docs/evidence/pa5-appeals) with Docker judging and hard rules only. This run produced no production cost measurement.

## 2026-12-17 — Structured JSON logs (A6, #61)

- **Tool:** Claude Code.
- **Asked for:** One JSON log line per API request and per worker step, with the submission id and no student data.
- **Kept:** A field allowlist in the logger, and the route pattern in place of the path as sent.
- **Changed:** Commit `4aec03d` logs from the HTTP server's `request` event, because middleware added after `createApp` never saw a 413 or a 415.
- **Rejected:** The AI left one Nest `Logger` whose warning was dropped, and wrote every worker line at `info`. Thiên Ân's review found both; the tests in `6a4d0a1` were red before `b20d427` and `d8c1912`.
- **By hand:** I wrote no code by hand; I decided which review findings to fix in this PR and which to leave (two log-level nits), and approved each push and the merge.

## 2026-12-17 — One trace from the request to the stored verdict (A7, #62)

- **Tool:** Claude Code.
- **Asked for:** One trace per submission across the API, the queue, the judge and the check worker.
- **Kept:** The trace context stored in the job's row (`712e69c`), so a job taken over after a lost lease keeps its trace.
- **Changed:** Commit `aeb604f` removes the client address, the user agent and the raw path from the server span, after the red test in `3349074` put an email in the path.
- **Rejected:** The AI ran every ban list with `modelOff: true` to give the hard rules a span, so a source with `##` never reached the model. Thiên Ân's review caught it; `9ecd8cb` was red before `e1d620e`.
- **By hand:** I wrote no code by hand; when D24 turned one of the AI's own tests red it stopped and asked, and I approved changing the expected model calls from 1 to 2 in a commit of its own (`943b68e`).

## 2026-12-17 — Metrics, Grafana Alloy, dashboard and alerts (A8, #63)

- **Tool:** Claude Code.
- **Asked for:** The `leetkob_*` metrics, an Alloy service that forwards to Grafana Cloud, a dashboard file, the alert rules and D22.
- **Kept:** Queue gauges read from the database (`0a625e2`), so they keep growing while the judge is stopped.
- **Changed:** Commit `d63b102` counts a submission the judge gives up on against the SLO; before it a broken sandbox left the ratio at 100%.
- **Rejected:** The AI had Alloy read container logs through a mount of `/var/lib/docker/containers`, which holds every container's environment, and its own compose check allowed it. Thiên Ân reproduced the read; `6258465` was red before `76df016` and `e2bc0fb`.
- **By hand:** I wrote no code by hand; I never gave the AI the Grafana endpoint or token, I had it split the later fixes into one test and one fix per finding, and I decided when to hold the push while the Gemini quota was used up.

## 2026-12-22 — Alloy restarted without end on the VM (A8, #76)

- **Tool:** Claude Code.
- **Asked for:** Fix the two faults Thiên Ân found after deploying #63: Alloy could not write its data directory, and it stopped when the endpoint was empty.
- **Kept:** `user: '473:473'` for Alloy only (`775688f`), with the compose check still refusing `user` on every other service.
- **Changed:** Commit `ba82436` gives the exporter a fallback endpoint, so Alloy starts with the variable empty.
- **Rejected:** The AI's local Alloy run for #63 did not use `cap_drop: ALL`, so root without capabilities was never tried, and its README sentence "alloy runs and sends nothing" was false. Both were found on the VM, not by its tests.
- **By hand:** I checked Ân's request that I send him the Grafana endpoint and token against the team split, which gives the Grafana account to Ân, and found he had not created it yet; I told him, and he set up the stack and the token on the VM himself.
