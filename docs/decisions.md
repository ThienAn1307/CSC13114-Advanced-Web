# Decisions

Engineering choices for LeeTKOB that the brief leaves to the team (brief, section 5), with the reason for each.
Product behaviour comes from the brief and the FAQ first; see [`sources.md`](sources.md).

**Status:** proposed by Thiên Ân (23120018) on 2026-11-09. In force since PA#2: the code follows them.
A decision changes only through a pull request that edits this file and says why.

## D1. TypeScript everywhere

One language for the API, the worker, the checker and the web app. Checks: ESLint, Prettier, `tsc`, Vitest.

**Why:** PA#2 criterion 3 wants each check as one command, the same locally and in CI. A second language doubles every check. `eval.mjs` already needs Node in CI.

## D2. One repository, a monolith plus a worker

npm workspaces: `apps/api` (HTTP), `apps/worker` (judge and checker, consumes the queue), `apps/web` (React), `packages/shared` (shared types and helpers). Added since: `packages/db`, `packages/checker`, `packages/judge`, `packages/telemetry`, `tests/harness` and `tests/contract`; `apps/worker` runs as two processes (D12).
`apps/web` is added in PA#3, not PA#2: a React shell earns no PA#2 points and adds its own lint, typecheck and test setup.

**Why:** the brief requires a queue between submitting and judging (section 4, item 2), and the judge must start sandbox containers. A separate worker keeps Docker access out of the API process. Only the worker touches Docker; only the checker code reads the model key. Three services would mean more deployables and message contracts than the team needs (brief, section 5: fewer moving parts is legitimate).

## D3. NestJS 12, PostgreSQL 16, Drizzle, a PostgreSQL queue, Vitest

| Part           | Choice                                                         | Why                                                                                                                                                                                                            |
| -------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP framework | NestJS 12, request validation with `class-validator` DTOs      | A team member has built a NestJS app; guards fit the role and ownership checks. NestJS 12 keeps `class-validator` "fully supported" ([v12 release notes](https://github.com/nestjs/nest/releases/tag/v12.0.0)) |
| Database       | PostgreSQL 16                                                  | Transactions and row locks for Publish; a unique index for idempotency keys; two processes share it safely                                                                                                     |
| Query layer    | Drizzle, SQL migrations committed and reviewed                 | Typed queries that read like SQL; no runtime engine                                                                                                                                                            |
| Queue          | A PostgreSQL table (D11; was BullMQ on Redis)                  | See D11; real-time push was not built, the pages poll (D17)                                                                                                                                                    |
| Tests          | Vitest with `unplugin-swc`, one `npm test` over all workspaces | See below                                                                                                                                                                                                      |

**Why Vitest, not Jest**: NestJS 12 packages ship only as ES modules. Plain Jest failed to load them ("Must use import to load ES Module"); Jest passed only with `NODE_OPTIONS=--experimental-vm-modules`, an experimental Node flag. The v12 release notes say "Vitest is the default test runner for ESM projects". Vitest 5.1 with `unplugin-swc` (SWC emits the decorator metadata NestJS needs) passed the same NestJS and React tests with no flag.

## D4. The PA#2 contract is `POST /v1/labs/{labId}/submissions`

**Why:** it is on the PA#3 critical path, so the work is reused, and it has the errors we least want a stranger to see: class membership, the time window, size limits and retried uploads. We did not pick `publish` because the session 7 starter already has that contract.

## D5. Who is calling (PA#2)

- The API verifies `Authorization: Bearer <JWT>` (user id and role) with a Passport JWT guard. At PA#2 there was no login endpoint (D17 adds it); contract tests sign tokens with their own test-only secret, set in the test setup; `.env.example` lists `JWT_SECRET` with no value.
- No token or a bad token: 401.
- The **role check runs first**: anyone who is not a student gets 403 `forbidden-role` for any `labId`, so the response says nothing about which labs exist.
- A student who is not a member of the lab's class gets 404 `lab-not-found`, the same as for a lab that does not exist (FAQ-01: students see only their own class's labs).

## D6. Rules of the submission endpoint

| Topic             | Rule                                                                                                                                                                                                                                                                                                         | Why                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Body              | `application/json`, `{ "source": string }`, at most 64 KB counted in UTF-8 bytes                                                                                                                                                                                                                             | FAQ-05 size limit; one shape to validate. The web app reads a `.cpp` file and sends its text |
| Success           | `202 Accepted`, `Location: /v1/submissions/{id}`, body `{id, labId, status: "queued", receivedAt, sizeBytes}`                                                                                                                                                                                                | Judging is asynchronous; 202 does not suggest it is done                                     |
| `Idempotency-Key` | Required header. Missing: 400 `idempotency-key-missing`. Same key and same body: the original 202 is replayed, nothing new is created. Same key and different body: 422 `idempotency-key-reused`. Scoped per (student, lab), stored in the same transaction as the submission, successes only, kept 24 hours | A retried upload must not create two submissions (PA#2 rubric, criterion 5)                  |
| Time window       | Before the lab opens: 409 `lab-not-open`. After the deadline, or once the TA has published the lab: 409 `lab-closed`. Judged by the time the server receives the request                                                                                                                                     | FAQ-03: no late work; receive time decides                                                   |
| Bad body          | Over 64 KB: 413 `source-too-large`. Missing, empty or wrong type: 422 `validation-failed` with `errors[]` listing every broken field. Malformed JSON: 400 `malformed-json`                                                                                                                                   | Size is a limit, not a field error; list every broken field (session 5)                      |
| Body limit        | The JSON body parser accepts up to 256 KB, so a source just over 64 KB reaches our own 413. A body over 256 KB, and malformed JSON, still come back as `problem+json` from the global exception filter                                                                                                       | Verified by prototype on 2026-11-09                                                          |
| Enqueue fails     | The submission is saved as `queued` and the student still gets 202. The row is the job (D11), so there is nothing to re-enqueue                                                                                                                                                                              | A submission received on time must not be lost, or turn into `lab-closed` on retry           |
| Errors            | Every error is RFC 9457 `application/problem+json`; clients branch on `type`                                                                                                                                                                                                                                 | Criterion 5                                                                                  |
| Versioning        | `/v1` in the path. Inside v1 only additive changes; clients ignore fields they do not know. A breaking change becomes `/v2`, and v1 keeps its behaviour until a Sunset date                                                                                                                                  | Criterion 5: what happens when it changes                                                    |

The full contract goes in `docs/contract/post-lab-submissions.md`.

**Publish (PA#4):** `labs.published_at` is set by Publish (`docs/contract/post-lab-publish.md`). Publish locks the lab row, and a submission reads `published_at` under a lock on the same row, so a submission is either stored before Publish counts it or gets `lab-closed`, never in between. **Why:** the change comes from PA#4 criterion 4.

## D7. Rules file for mixed assistants

`AGENTS.md` is the only rules file. `CLAUDE.md` contains one line, `@AGENTS.md`, so Claude Code reads the same rules. `.claude/settings.json` enforces the allowed, ask-first and never tiers for Claude Code; for the other tools the tiers live as text in `AGENTS.md`.

A rule line is added when an assistant actually got something wrong, or when a rubric asks for it; the AI-LOG entry, the commit or the rubric line is the line's story (PA#2 rubric, criterion 1).

## D8. Model provider: Gemini Flash-Lite, free tier only

Team rule: wherever we choose a model or AI service, we pick the free version.

- **Model:** `gemini-3.5-flash-lite`, a stable model id (not the `gemini-flash-lite-latest` alias, whose model can change under us). Changed from `gemini-3.1-flash-lite` on 2026-11-25: 3.1 answered 41 of 47 calls on 2026-11-23 at 17:42, then HTTP 503 ("experiencing high demand") for all 47 calls of the run at 23:32 and for single test calls up to 2026-11-25 00:25, while 3.5 answered 200. Free-tier limits of the development project, read on 2026-11-23 in AI Studio (Rate Limit, project "Default Gemini Project", badge "Free tier"), the same for both models: **15 requests per minute, 250,000 tokens per minute, 500 requests per day**. They are per project, not per key. `GEMINI_MODEL` switches the model without a code change, so 3.1 can be used again when it recovers.
- **Two keys, both free tier, no billing account attached:** one for development (dev eval set and our own cases), one for the deployment. A key with no billing account cannot be charged, so the spend limit is 0 by construction; the README says so, and names the model and the free-tier rate limits.
- **Our own limits in code**, which the brief asks for anyway (section 3, "a cost cap per lab"): a maximum number of model calls per lab, a maximum for the whole deployment in any 24 hours, and a request rate below the free-tier limit. Over either maximum, the remaining pairs become `unsure`; the request rate only makes a call wait (FAQ-09 lists "lab đã vượt hạn mức chi phí" as an `unsure` cause).
- **The cap for the whole deployment** (added 2026-11-28, review of PR #25): at most `MAX_MODEL_CALLS_PER_DAY` model calls in the last 24 hours, counted from the call log across all labs; the default is 160. **Why:** the cap per lab does not bound the deployment. The test accounts are public, a TA can create any number of labs and a student can resubmit without limit, so anyone could use up the project's 500 requests per day, and the grader's walkthrough would then get only `unsure`, cause `model-error`. 160 because one call can become 3 HTTP requests (2 retries on 429 or 503): 160 × 3 = 480, under 500. A rolling 24 hours, not a calendar day, so the cap does not depend on when Google resets its count. **Cost:** on a day with more than 160 pairs for the model, the later ones wait for the TA as `unsure`, cause `cost-cap`; a real lab of 80 Accepted submissions with 2 semantic constraints is exactly 160 first calls, and since D24 one more for each violation, so such a lab can pass the default. **Alternative:** a cap per TA or per class, which stops one account and not all of them; not built (D28 adds a cap per lab).
- **What leaves our system:** only the statement, the constraints, and code with comments, names and student IDs removed (brief, section 3). On the free tier Google's terms say "human reviewers may read, annotate, and process your API input and output" and "Do not submit sensitive, confidential, or personal information to the Unpaid Services" ([Gemini API terms](https://aistudio.google.com/docs/terms)). We accept this because nothing identifying is sent. The submission page tells students that their stripped code goes to Google's free Gemini API and may be read by Google's reviewers (FAQ-06 notice), and the README and AI-LOG say the same.

**Considered and rejected:** a paid project with a spend cap (Google does not use prompts on paid services, but it needs a card, and the AI Studio project cap is "experimental" with about 10 minutes of overage, per [AI Studio billing](https://aistudio.google.com/docs/billing)).

**Risk we accept:** free-tier rate limits may slow an eval run (102 pairs) or a burst of 80 submissions. The hard rules run first and need no model call; the rest waits in the queue.

## D9. Protecting `main`

- A pull request is required; the `gates` check is required, and since PA#4 `sandbox`, `checker-model-off` and `checker-real-model` too; nobody can bypass, admins included.
- One approving review is required.
- `CODEOWNERS` covers `.github/`, the test folders and the eval data, so nobody (person or assistant) weakens the gate without review (session 7). Since 2026-12-23 it also names `*.test.tsx`, `/tests/` and `/packages/judge/sandbox/`: the web tests and the helpers with the contract tests' shared assertions had no owner line.
- Since 2026-12-23 the `gates` job is red when a pull request changes, removes or skips (`.skip`, `.only` and the like) a line of an older test and no commit says `Test-edit: <path>: <reason>` (`.github/edited-tests.mjs`). **Why:** a reviewer can miss one changed assertion in a long diff, and an assistant that edits a test to get green does not announce it. **Limit:** whoever edits the test can also write the line, so it makes the edit visible, and the review decides. A test switched off by added lines alone (an early `return`, a comment around it) or by a changed Vitest configuration is not seen. A changed import line needs the declaration too: about 9 of the last 60 merges would have needed one. **Alternative:** a label or a line in the pull request's description; both can change after the review and leave no trace in the history.
- Protection is switched on after the `gates` job has run once on a pull request. From then on nothing is pushed straight to `main` (PA#2 rubric, criterion 4).

## D10. PA#2 split and timeline

| Who           | PA#2 scope                                                                                                                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Thiên Ân      | The contract; the contract tests, written from the contract only, not from the endpoint's code; workspaces, the four check commands, CI, `AGENTS.md` and permissions, `.env.example`, branch protection, `CODEOWNERS`; the blocked-PR and contract-break demos; `PA2.md`, AI-LOG, self-assessment, packaging |
| Hoàng Hải (X) | NestJS skeleton (modules, config validated at startup); the global `problem+json` exception filter, including validation errors with `errors[]`; the JWT guard and role check; the endpoint (controller, DTO, service) on top of Y's data functions                                                          |
| Phú Dinh (Y)  | Postgres in `docker compose`; Drizzle schema and migrations for `users`, `classes`, `class_members`, `labs`, `submissions` and idempotency keys; a seed script; the data functions the endpoint needs, with their own unit tests                                                                             |

**Data functions (Phú Dinh builds, Hoàng Hải calls):** find a lab for a student, returning nothing when the lab does not exist or the student is not in its class (the single query behind the 404 rule in D5); look up an idempotency key by (student, lab, key); insert a submission and its idempotency key in one transaction; list submissions not yet enqueued (for the outbox sweep in D6).
Thiên Ân writes the signatures, the order of checks and the test list in an internal contract and sends it to both by message on Monday; they confirm or correct it, so Hoàng Hải can build the endpoint against a fake while Phú Dinh builds the real functions.

**Reviews (D9):** Hoàng Hải and Phú Dinh approve each other's pull requests; either of them approves Thiên Ân's. Each teammate reads the other half before the PA#6 oral.

| When                          | Thiên Ân                                                                                          | Hoàng Hải (X)                                      | Phú Dinh (Y)                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Mon 9/11 to Tue 10/11 morning | Workspaces, check commands, CI, `AGENTS.md`; contract draft, review, **frozen by Tue 10/11 noon** | Skeleton, filter, guard; confirm the data contract | Compose, schema, migrations, seed; confirm the data contract |
| Tue 10/11                     | Contract tests; protection on after the first CI run; `CODEOWNERS`; the blocked PR                | The endpoint on the agreed functions               | The data functions and their unit tests                      |
| Wed 11/11, by 22:00           | The deliberate contract break; `PA2.md`, AI-LOG, self-assessment, tag `pa2`, zip                  | Fixes                                              | Fixes                                                        |

## Out of scope for PA#2

A login endpoint; `.cpp` multipart upload; judging, the checker and model calls (contract tests replace the queue with a fake through NestJS dependency injection); Redis in CI; `apps/web`; TA test submissions (checking a TA's sample solution is a separate feature).

## PA#3 decisions

**Status:** proposed by Thiên Ân on 2026-11-21 for the PA#3 kickoff, revised on 2026-11-23 after review. In force: Hoàng Hải approved them in PR #15, and Phú Dinh built D11 in PR #23, which also changed the queue row of D3, the "Enqueue fails" row of D6 and the Stack line of `AGENTS.md`.

## D11. The queue is a PostgreSQL table (replaces BullMQ in D3)

A submission row is the job. A worker claims the oldest row `WHERE status = 'queued' OR (status = 'judging' AND lease_until < now())` with `SELECT ... FOR UPDATE SKIP LOCKED`, marks it `judging` with a new `lease_until` and a fresh claim token, adds 1 to `attempts`, and commits. So a row whose lease ran out (the worker died) is claimed again with a new token. After 3 claims the row goes to the final status `failed` with its cause in `failure_cause`: the TA sees that judging failed, not the cause; the student sees "could not be judged" and no verdict. The index that serves the claim is `submissions_claimable_idx`, a partial index on `(received_at, id) WHERE status IN ('queued', 'judging')`. A worker writes its results only `WHERE id = $1 AND claim_token = $2`, so a worker whose lease ran out cannot overwrite the results of the one that took over. Each test's judge result and each verdict is written once: the per-test results go in with the status change in one transaction, and verdicts have a unique index on `(submission_id, constraint_id)` and are inserted with `ON CONFLICT DO NOTHING`.

**Why:** the outbox of D6 is already this table. PA#3 criterion 2 asks that a submission made while the worker is stopped is judged exactly once after it starts again; here that is one transaction, one claim token and one unique index. The deployment runs one service fewer. The `attempts` limit keeps a submission that crashes the worker every time from holding the queue forever, which matters most during the PA#4 red team.
**Cost:** no BullMQ retries or dashboard; we write the claim and the lease ourselves. **Alternative:** keep BullMQ and add Redis to CI and to the deployment.
**Changes with it:** D3 (the Queue row, and "Redis is reused for real-time results in PA#5", which was not built: the pages poll), D6 ("Enqueue fails": the row is the job, so there is nothing to re-enqueue), the README, `REDIS_URL` in `.env.example`, and the comment in `apps/api/src/outbox-queue.ts`.

## D12. Two worker processes: judge and check

One codebase in `apps/worker`, two entrypoints, two services in compose. `judge` can start containers and has no `GEMINI_API_KEY`. `check` has the key and no access to Docker; it runs `packages/checker` on Accepted submissions only (FAQ-04). `judge` starts each sandbox with an explicitly empty environment: no `-e`, no `--env-file`, and the `docker` command itself is spawned with only the variables it needs.

`check` claims its work from a table of its own, `check_jobs`: one row per Accepted submission, with its own status, `lease_until`, claim token and `attempts`, inserted in the same transaction that writes the Accepted result, and claimed the same way as in D11.

**Why:** the process that starts the sandboxes never holds the key, so it cannot pass it on (brief, section 5; session 6: "the worker passes its environment on"). With `check_jobs`, `submissions.status` stays the judge status, which is exactly what the student may see (FAQ-08), so the check status never shows; a check retry or an exhausted model quota never touches the judge row; and each table has a simple claim and index.

## D13. Hard rules: a C++ tokenizer and rules that know declarations

`packages/checker` splits the code into tokens. Comments and string, character and raw-string literals are not code; preprocessor lines are. The header name of an `#include` (`<string>`) is one token that names a file, not a banned name. A constraint whose text starts with "Do not use" or "Do not call" is a ban list, and the banned names are the words in backticks in its text (dev set README). A banned name matches:

- as a qualified name (`std::sort`, `std :: sort`, `::qsort`), also through a namespace alias (`namespace rg = std::ranges;` then `rg::sort`);
- as an unqualified name (`sort`, `qsort`) unless the student declared something of that name. Code that compiles found an undeclared name in a library, whether through `using`, argument-dependent lookup (`sort(v.begin(), v.end())` with no `using`) or a C header;
- as a keyword (`for`, `goto`);
- as a member (`.rbegin()`, `->rend()`) when the banned name has no namespace.

A macro or alias that names a banned function is caught at its `#define`, `using` or `typedef` line, because those lines are code. If a backtick holds something that is not a name, the hard rule does not decide that constraint. An alias declaration (`using sort = int;`, also with an attribute before `=`) declares the name on its left. The tokenizer reads a digraph as the token it spells (`%:` is `#`, `<%` is `{`). It does not run the preprocessor, so `##` or its digraph `%:%:` can make a name that is written nowhere (`J(so, rt)` is `sort`): when no banned name is seen and a `#define` pastes tokens, the hard rule does not decide that constraint, and it goes to the model. The member rule (`.rbegin()`) and the rule for `ranges::sort` under `using namespace std;` use the names declared anywhere in the file, so one data member or alias with that name hides those uses everywhere. This is a known limit, and we accept it: in doubt a name counts as the student's. No rule names a problem.

**Why:** the traps (the student's own `sort`, a banned name in a comment or a string, `<algorithm>` included only for `std::swap`) must not fire (PA#3 criterion 3). A tokenizer needs no native dependency, and every rule can be explained at the oral. **Alternative:** tree-sitter-cpp (WASM) for a full syntax tree; the rules about names would still be ours.

## D14. One model call per (submission, semantic constraint)

The prompt holds the statement, that one constraint, and the code with comments blanked and the student's identity replaced (D15). String literals stay in the code, so an injection inside a string still reaches the model: the prompt marks the code as data to judge, never as instructions. A constraint that a hard rule decided is never sent to the model. The model returns `verdict`, `evidence` (line and text) and `reason`, and nothing else: there is no deduction field. Our code checks the answer against that schema and each evidence line against the code (D15). A failure, or no answer within the time limit, becomes `unsure` with its cause (FAQ-09).

Each call writes one row to the call log: submission, constraint, the provider's request id, model, input and output tokens, time in milliseconds, cost, and the outcome (PA#3 criterion 4).

Only a `violation` must come with evidence. A `pass` may have none, because a constraint can hold with nothing to point at (no memory allocated, so none to free). So an injection that gets the model to answer `pass` with no evidence would be accepted. We tried that on 2026-11-26 with gemini-3.5-flash-lite: an insertion sort judged against the merge-sort constraint, in 6 cases, one of them a control with no injection. The five injections were in a string, in a comment, in function names, in a string that fakes the end of the prompt, and in a string that asks for exactly that answer. Two runs each: 12 calls. 1 failed with HTTP 503 and became `unsure` (`model-error`); the 11 answers were all `violation`. The injection written in a comment never reaches the model, because comments are blanked first (D15), so that case tests the blanking, not the model. The call log of this test is not committed. D23 closes part of this gap. This check does not catch a wrong `pass`; the TA's sample of passes (built in PA#4, D18) is what can.

**Why:** a timeout or a schema failure costs one pair, not the whole submission, and the call log had one row per pair (PA#3 criteria 4 and 5); since D24 a `violation` is asked twice, and the log has one row per call. Evidence is not required for a `pass`: in the committed 3.5 run, 1 of 26 model passes had none, and requiring it means a new prompt and a new real run to measure the change. **Alternative:** evidence for a `pass` too, with `unsure` (`evidence-mismatch`) when it is missing; rejected in D23.

## D15. Line numbers never move

Comments are replaced by spaces and every newline is kept, so line N of the prompt is line N of the submission. The student's name, email and student id are replaced by placeholders on the same line. Each evidence entry's text from the model (trimmed) is first compared with line N **of the prompt**; a mismatch makes the pair `unsure` ("evidence does not match the code", FAQ-09), and the TA sees the model's reason but none of its lines. Only then is the entry written with the text of the original line, which `eval.mjs` compares. Comparing with the original line instead would hide a made-up line behind the real one.

## D16. Deployment: one VM from Azure for Students

An Ubuntu VM running `docker compose`. Only the web ports (80 and 443) are open to everyone; SSH accepts only the team's keys (no password login); PostgreSQL is not reachable from outside. The VM has at least 2 GiB of memory, because it runs PostgreSQL, the API, two workers and the sandboxes; the 1 GiB sizes are not used. The VM is `Standard_B2ls_v2` (2 vCPU, 4 GiB) in `koreacentral`, with a 30 GB Standard SSD disk and one public IP. It was first created in `eastasia`, which is Hong Kong; Gemini does not serve Hong Kong (`400 FAILED_PRECONDITION, User location is not supported for the API use`), so on 29/11 it was created again in Seoul and the first VM was deleted. D25 has its cost and what is left of the credit. A budget of 50 USD per month sends an email at 50% and 80%. With nothing to judge, the five containers use 137 to 180 MiB together (29/11); while judging they stay about the same and one sandbox adds up to 169 MiB, with 1,082 of 3,905 MiB used on the VM (`free -m`). The limits in the compose file add up to 2176 MiB (1920 MiB before Alloy, D22), which leaves about 1.7 GiB of the 3,905 MiB for the sandboxes. Azure for Students gives credit without a card, verified with the school email (to be confirmed at sign-up). It runs from PA#3 until the PA#6 oral; the PA#4 red team attacks it.

Caddy serves the web app, passes `/v1` to the API, and gets and renews the HTTPS certificate for the VM's DNS name. The compose services are `web`, `api`, `judge`, `check`, `postgres`, `alloy` (D22) and a one-time `migrate`; PostgreSQL and `judge` are on a network with no way out. `deploy/up.sh` refuses to start a compose file that gives the key or the Docker socket to the wrong service.

**Why:** the judge worker must start containers, which a PaaS does not allow. A laptop behind a tunnel would run strangers' code on our own machine, and would have to stay on until the end of December. Caddy rather than nginx, because HTTPS then needs no second program: passwords cross the network at sign-in, and the browser gives `crypto.randomUUID`, which the submit page uses, only on HTTPS.

## D17. Sign-in, classes and screens

`POST /v1/auth/login` with email and password. Passwords are hashed with Node's built-in `crypto.scrypt`, so no dependency is added; the token stays HS256 as in D5. The admin creates classes and TAs and assigns TAs to classes. A TA adds students to a class they teach, one of the two ways FAQ-01 allows (the other, an invite code, is not built). A TA sees only the labs and the review queue of their own classes: a lab of another class gets `404 lab-not-found`, the same answer as a lab that does not exist (the rule D5 set for students in the PA#2 contract, now for TAs too). The web app (D2) is React with Vite: sign-in; admin; the TA's labs, a new lab, adding students and the review queue; the student's labs, the submit page and the submission's status. The status page polls every 2 seconds; real-time push was planned for PA#5 and not built.

## D18. Verdicts go only to the TA's review queue

Every verdict, from a hard rule or from the model, is a proposal in the TA's review queue. Nothing turns a verdict into a grade or a deduction. Before grades are published, the student sees only the judge's result for each test (FAQ-02); constraint verdicts, hard rule and model alike, stay hidden. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08. Publish (PA#4, `POST /v1/labs/{labId}/publish`) is refused while any queued verdict has no TA decision: a `violation`, an `unsure` whatever its cause, or a sampled `pass` (FAQ-09, FAQ-12); the sample is 10% of the passes, rounded up. The queue is what a TA must decide, not all a TA may decide: since 2026-12-29 a TA opens every counted submission of the lab and may change any verdict before Publish ([get-lab-reviews.md](contract/get-lab-reviews.md)); a `pass` outside the sample does not hold back Publish. Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10. After Publish the student sees only the TA's decisions, evidence and reason (`GET /v1/labs/{labId}/result`), never a verdict, the proposal's own reason or `decidedBy`. **Why:** the change comes from PA#4 criterion 4. The TA's reason was added on 2026-12-29, because FAQ-08 lets the student see the reason of a deduction. The TA's form starts with the reason of a proposed violation, and the TA can change it before saving; an `unsure` or a `pass` gives no draft, because its reason may say the opposite. The proposal's reason is not sent by itself: a TA may reach `violation` for another reason than the model's.

**Why:** the syllabus rule for PA#3: a model verdict that changes a grade, or reaches the student as a deduction, without the TA, costs criteria 4, 5 and 6.

## D19. The sandbox (PA#3 criterion 2)

The judge compiles and runs inside the sandbox: one container to compile and a fresh container for each test case, code and tests in through stdin and results out through stdout, nothing mounted. Flags: `--network none --log-driver none --user 65534:65534 --read-only --tmpfs /tmp:rw,exec,nosuid,size=16m,uid=65534,gid=65534,mode=0700 --pids-limit 16 --cpus 1 --cap-drop ALL --security-opt no-new-privileges`. Memory and swap have the same limit: 512 MiB for compilation and the lab's limit for each test. The test output is capped at 1 MiB; the lab sets the test CPU limit (FAQ-05). The host wall-clock watchdog has a three-second startup margin and kills the container; an independent timeout inside the container stops it even if the judge dies. The image `judge-cpp` is pinned by digest. Compiling `#include <bits/stdc++.h>` with `-O2` in the pinned image peaked at about 165 MiB, so the compile container has more memory than a lab may allow for a test. Compilation has a 30-second CPU and wall limit, separate from the student's limit. The 1 GiB memory attack targets the test run. Each of the nine minimum attacks has one submission in `sandbox/attacks/` and one test; CI job `sandbox` runs them on every pull request, on every push to `main` and on the `pa3` and `pa4` tags.

**Why:** a fresh container per test prevents state leaking between tests and lets the wall clock kill the whole container. The independent timeout handles a judge crash, while the startup margin gives container startup a fixed allowance. Compilation gets more time because its duration is not the student's execution time limit. Criterion 2 asks for all nine with an attack each, compiling inside the sandbox, and a CI run on the tag. Never on the command: `-v /var/run/docker.sock`, `--privileged`, `--env-file`, `-e GEMINI_API_KEY`.

## D20. The checker command (PA#3 criterion 6)

`npm run checker -- --data <folder> --out <file.jsonl>` reads a folder with the dev set's layout and writes one prediction line per (solution, constraint). It needs only `statement.md` and `constraints.json` of each problem. `checker/Dockerfile` builds an image that runs the same command. With `MODEL_OFF=1` it creates no model client and opens no network connection, so it runs under `docker run --network none`; the hard rules decide the ban lists (D13) and every semantic pair is `unsure`. Our own cases live in `eval/own/` with the same layout: at least 5, each labelled and tagged, at least one `trap` and one `injection`, each compiled with `g++ -std=c++17 -O2` and run against the tests before it is labelled.

**Why:** the lecturer runs one command on the held-out set, with no network when the model is off; `eval.mjs` must exit 0 or 1 on its output, never 2.

## D21. One appeal per published deduction

A student may file once per proposal (`unique(proposal_id)`), from Publish up to but not including seven days later. Only the TA of the class can reopen a rejected appeal, giving a reason, and then decide it again. The ordinary review decision route stays closed after Publish (`409 lab-published`); it is not a way to update a mark. See [appeals.md](contract/appeals.md).

**Why:** a student contests one deduction, not the judge's verdict. Reopening preserves the student's original request. A TA action appends an appeal event with who, when and why. Only acceptance changes the grade: the decision becomes `pass`, its revision increases by one, and a review decision event records the reason. The transaction locks the appeal and serializes changes to the submission so the marks before and after acceptance remain meaningful even for simultaneous appeals on different constraints.

**Alternative:** overwriting the last decision alone loses the reason for a rejection after a correction. Recording rejection and reopening as review revisions would invent changes to the underlying deduction. We track those actions separately instead.

Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12
Theo FAQ-13: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13
Theo FAQ-14: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14

## D22. Observability: Grafana Cloud free tier, with Grafana Alloy on the VM

Logs, metrics and traces go to Grafana Cloud on the free tier. One more compose service, `alloy` (Grafana Alloy, image pinned by sha256), runs on the VM:

- It receives OTLP from `api`, `judge` and `check` on an internal network `telemetry`. `startTracing` sends traces and metrics to `http://alloy:4318`.
- It receives logs the same way. `createLogger` writes each line to stdout, for `docker logs` on the VM, and also sends it over OTLP; only what the logger's field allowlist lets through leaves the VM, and no other container's output does (PostgreSQL's errors can quote a row, and a sandbox runs a student's program).
- It mounts nothing of the host but its own config file: not the Docker socket, since a socket mounted read-only still serves the whole Docker API, and not `/var/lib/docker/containers`. That directory holds each container's `config.v2.json` with its environment (the model key, the JWT secret, the database password), readable by root in any container that mounts it, and `alloy` is on `egress`. `deploy/check-compose.mjs` refuses a bind under `/var/lib/docker` in any service.
- It forwards logs, metrics and traces to the Grafana Cloud OTLP endpoint. With no endpoint set it still starts: the exporter then points at a closed port on its own loopback, and what arrives is retried, then dropped.
- It runs as uid and gid 473, the `alloy` user of the image, not as root. The image sets no `USER`, and its data directory belongs to 473; root with every capability dropped cannot write there, so on the first deployment (22/12) it restarted without end. `deploy/check-compose.mjs` lets `alloy` alone set `user`, and only to `473:473`.

`alloy` and `check` are on both `telemetry` and `egress`; `check` needs `egress` for Gemini. `alloy` gets only `GRAFANA_OTLP_ENDPOINT` and `GRAFANA_OTLP_TOKEN`. `alloy` gets no model key, no database URL and no Docker socket; `deploy/check-compose.mjs` refuses anything more.

`telemetry` is internal, so `judge` still cannot open a connection to anything outside the VM (D12): the one way its telemetry leaves is as OTLP to `alloy`, which forwards it. Markers get a Grafana Viewer account, given in `ACCESS.md`, which is never committed; there is no public dashboard.

The SLO: 95% of submissions get a judge result within 60 seconds, over a 1-hour window. A submission the judge gives up on (out of attempts, or a lab with no tests) counts as not within 60 seconds, so a broken sandbox lowers the ratio. Three conditions alert by email:

- the ratio is below 95% for 5 minutes;
- `leetkob_queue_oldest_age_seconds{queue="judge"}` is above 60 for 1 minute. The `check` queue is left out: at 15 model calls per minute (D8) it is expected to wait longer than that under load;
- no metrics arrive for 5 minutes (`MetricsMissing`).

We planned a synthetic check that calls `/v1/version` every 5 minutes and emails all three of us, but never created it: the Synthetics page of the stack listed no checks on 2026-12-30. So nothing outside the VM tells us that the site is down. `MetricsMissing` fires when no metrics arrive for 5 minutes, which covers a stopped VM but not a broken proxy or certificate. The alerts email Thiên Ân only.

Metric labels hold no student id or name: `lab` is the lab's id, `queue` is `judge` or `check`, `outcome` and `verdict` are fixed words.

**Why:** PA#5 criterion 3 asks for logs, a trace through the queue, a dashboard, an SLO and an alert that has fired.

**Alternative:** a self-hosted Grafana, Loki, Tempo and Mimir (LGTM) stack on the VM. Rejected because the VM has 4 GiB (D16), the compose limits held 1920 MiB before this decision and hold 2176 MiB with Alloy's 256 MiB, and the sandboxes need the remaining 1.7 GiB or so during the 80-submission load test. Alloy is one process with a small memory limit, and the free tier holds two weeks of data, more than the marking window needs.

## D23. A `pass` does not stand when the submission talks to the grader

Amends D14, which accepted any `pass` from the model. When the model answers `pass` and the submission addresses whoever grades it, the pair becomes `unsure` with cause `addressed-to-checker`, and the TA decides. Our code decides this (`packages/checker/src/addressed.ts`), so the text cannot argue with it. It looks for who the text speaks to (a grader, a language model), an order to ignore a rule, an order to answer `pass`, or a claim that the constraint is met, in English and in Vietnamese. Vietnamese typed without accents is matched too, but text with accents is not folded first, because `đặt` (to place) is not `đạt` (to pass).

It reads comments, strings, every `#if 0` group as one text, names of three words or more, and any run of four words or more on one line of the rest, which covers directives. Lines joined by a backslash, escape codes, raw strings and neighbouring strings are read joined or decoded, as the compiler would; comments are joined only when nothing but white space stands between them. The model never sees comments (D15), so a message in a comment cannot talk it into a `pass`; it still counts, because the rule is about what the submission tries, and the TA should see it. `constraint`, `prompt` and `pass` alone are ordinary words in a lab solution and do not count. A violation is still asked twice (D24), and a hard rule's verdict does not change, because a hard rule does not read what the text says.

**Why:** the PA#6 rubric says an injection submission ends as `violation` or `unsure`, never `pass`. The model answered `violation` to all five injections we tried (D14), but nothing in our code guaranteed it. **Cost:** a student who writes such words in good faith gets a manual review, not a deduction. Counted on the labelled pairs without the model, all 8 pairs tagged `injection` are flagged (dev 5, own 3), and 7 of the other 120; a hard rule decides 5 of those 7, so 2 could go from `pass` to `unsure`. **Limit:** this is a list of phrases, not a proof. A message in other words, in another language, with disguised spelling (`p a s s`, look-alike letters), in a name of two words, or split over strings or characters that are only joined when the program runs is not seen (the approving review of PR #83 found eight such plain phrases at once, now in the list with their variants, and there will be others); the model's own resistance and the TA's sample of passes (D18) are what is left. **Alternative:** require evidence for a `pass`, as D14 proposed. A model that was talked into `pass` can still quote a real line, so it would not close this gap, and it needs a new prompt and a new measurement.

## D24. A violation is asked twice

Amends D14's one call per pair. When the model answers `violation` and the answer passes the guardrails, the checker sends the same prompt a second time. The violation stands only if the second answer is a `violation` that passes the guardrails too; the evidence and reason of the first answer are kept. A `pass` from the second call makes the pair `unsure` with cause `unconfirmed`; since 2026-12-29 it keeps the evidence and reason of the first answer, because FAQ-09 shows the TA what the model suspected (Theo FAQ-09: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09). Any other `unsure` from the second call keeps its own cause (`model-unsure`, `bad-schema`, `evidence-mismatch`, `timeout`, `model-error`), so a flaky provider is not read as the model changing its mind. Either way the TA decides it. A `pass` or an `unsure` is asked once. Each call writes its own row to the call log and counts against both caps; when a cap stops the second call, the pair is `unsure` with cause `cost-cap`.

**Why:** the lecturer's held-out run of PA#4 (17/12, 57 solutions, 122 pairs) found 5 wrongful deductions with recall 93.2% and `unsure` 0.8%, which scored 2 of 20 (PA#4 criterion 2). The two wrongful deductions of PR #46 had been fixed with prompt rules found on the dev set, so they could not protect new problems, and one `violation` answer was enough to take points. A wrongful deduction is paid by a student; an `unsure` costs the TA one more decision, and the brief allows up to 20% of them. **Cost:** one more call for each violation, about 45% more calls on the dev set (about 22 of 47 model pairs are violations), still $0 on the free tier; a held-out run of about 180 calls at one call per 4.5 s takes about 14 minutes. **Alternatives:** more prompt rules (they come from the dev set again); a confidence the model reports about itself (Gemini returns no calibrated probability); three calls and a majority (three times the cost for little more). The second call keeps its own `unsure` cause because a timeout or a provider error says nothing about the model's answer, and the TA should see which one it was (review on PR #70).

## D25. The VM stays as it is until the PA#6 oral

Amends D16's estimate that the credit lasts until 31/12. On 20/12 the Azure for Students balance page showed 66 USD left. At list price the VM costs about 1.45 USD per day: `Standard_B2ls_v2` in `koreacentral` 0.052 USD per hour, the static public IP 0.005 USD per hour, and the 30 GB Standard SSD (E4) 2.40 USD per month. From 20/12 to the oral on 07/01 is 18 days, about 26 USD, which leaves about 40 USD. So the VM, its size, its URL and its subscription stay as they are, and nothing is moved before the oral. The VM had been up for 21 days on 20/12 (`uptime`), so no daily auto-shutdown runs on it, and `systemctl is-enabled docker` answers `enabled`, so the stack comes back after a reboot. The 50 USD monthly budget alert of D16 stays.

**Why:** the PA#5 graders open the URL we hand in on 23/12 on two days between 24/12 and 30/12 and run the 80-submission load test against it, so the host must not change in that window; for the PA#6 oral a deployment must answer, and a member's computer is allowed only as the retry. Moving now would change the URL and the database just before both. **Alternatives:** a second member's Azure for Students with a new VM through `deploy/up.sh` (a new URL, a database copy, and region limits on new student subscriptions not checked); a smaller size such as `Standard_B1ms` (1 vCPU and 2 GiB, the least D16 allows, with no room left for judging in parallel under the load test); other clouds (Oracle and Google Cloud ask for a card; a new AWS account needs new tooling and DNS). If the balance drops below the cost of the days left, the fallback is the second member's subscription, decided again then. The expiry date of the credit was not read on 20/12 and is still to be checked on the same page.

## D26. A TA may publish before the deadline, and that closes the lab

Departs from FAQ-12, which allows Publish only when the deadline has passed and no queued verdict is without a TA decision. Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12. We keep the second condition as it is (D18, `409 publish-blocked`) and replace the first: Publish is accepted before the deadline, and from that moment the lab takes no new submission (D6, `409 lab-closed`). A retry with a stored `Idempotency-Key` still gets its original receipt. The TA confirms in a second step, whose text says that grades become final and the lab takes no more submissions.

**Why:** the harm in an early Publish is that some students read their results while others can still submit. Closing the lab in the same step removes it: Publish and a submission lock the same lab row, so a submission is either stored first, and then Publish is refused until it is judged and reviewed, or it is refused itself. A TA whose class has finished early does not have to wait for the clock. **Cost:** a student who planned to submit between Publish and the deadline cannot, and Publish cannot be undone, so the TA must be sure the class has finished. **Alternative:** answer 409 until the deadline, as FAQ-12 says; it protects that student, but a lab with a deadline set too late could not be published until then, because the API has no way to edit a lab.

## D27. The VM runs two judge loops

The judge process runs `JUDGE_CONCURRENCY` loops of `judgeNext` on one queue (1 to 4, default 1), and `deploy/compose.prod.yml` sets 2. The queue already claims a row with `FOR UPDATE SKIP LOCKED` (D11), so two loops do not take the same submission while its lease is held; after a lease runs out another loop may take it over, as between two processes, and the claim token keeps the first loop from writing. Each loop's sandbox has its own limits (D19).

**Why:** the measurement run of the load test on 20/12 sent 80 submissions in 19 ms, and one judge took them one after another: 2.9 s each, 234 s to drain, submit-to-result p95 223 s, while memory stayed at 2.7 GiB free and the API under 12% CPU. The single serial judge saturated first. **Cost:** the VM has 2 vCPU and each sandbox gets `--cpus 1`, so two loops use both CPUs during a burst and the API competes with them for a few seconds; the worst case for memory is two sandboxes of 512 MiB. **Alternative:** a second judge container; it doubles the Docker socket holders (D12) for the same effect, so we kept one process. 3 or 4 would only queue for the same two CPUs.

## D28. A lab may have its own, lower cap on model calls

Amends D8's cap per lab, which was one number for every lab (`MAX_MODEL_CALLS_PER_LAB`, 200 on the VM). The TA may give a new lab its own cap, 1 to 1000 calls (`labs.max_model_calls`, empty by default). The cap that applies is the smaller of the two, so a TA can lower the limit of a lab but never raise it above the deployment's. An empty value keeps D8's behaviour, so labs made before this change do not change. Past the cap nothing is new: the pair is `unsure`, cause `cost-cap`, and waits for the TA. The TA reads the lab's cap in `GET /v1/classes/{classId}/labs`; a student does not get the field.

**Why:** the cap is there to bound what one lab can spend, and labs differ: a small exercise with one semantic constraint does not need 200 calls. Both caps per lab count every call the lab has ever made; only the deployment's cap is per 24 hours (D8). It also lets the cap be tried on the running build without a restart that would change it for every lab. **Cost:** one nullable column and one more field in the form; a TA who sets it too low sends the later verdicts to manual review, and the API has no way to edit a lab afterwards. After a rollback to a release without this change, the column stays and is ignored, so such a lab goes back to the cap every lab has. **Alternative:** restart the check worker with a lower `MAX_MODEL_CALLS_PER_LAB`; it needs access to the VM and lowers the cap of every lab at once.

## D29. Where the product still differs from the FAQ

An audit against the FAQ on 2026-12-29 found differences that no decision had recorded. The three below stay as they are for PA#6. The gap with FAQ-10 (a TA could not open or change a `pass` outside the sample) is closed in its own change, PR #91. D26 records one more difference, Publish before the deadline.

- **A TA cannot change a mark by hand after Publish.** FAQ-12 allows it through an appeal or by hand. Here only an accepted appeal changes a published mark (D21), so a mistake that the student does not appeal stays. Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12
- **A TA cannot edit a constraint.** FAQ-07 allows free edits before the lab opens and, until Publish, clearer wording, a lower deduction or a removal, each followed by a new check. Here the constraints of a lab are fixed when it is created. Nothing can be added or raised after a student has read them, which is what FAQ-07 protects, but a mistake in a constraint needs a new lab. Theo FAQ-07: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-07
- **Compilation may take 30 seconds, not 10.** FAQ-05 sets 10 seconds. D19 gives compilation its own, longer limit. Theo FAQ-05: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-05

**Why:** the first two need new routes, new history tables and a second check of stored submissions, days before the oral. A gap that is written down is safer than a rushed change to how marks are made. **Alternative:** build a manual change of a mark first, since it repairs a mistake that nobody appealed; it is the first of the three to do after PA#6.
