# PA#4: eval gates, guardrails, human gate and red team

Team: 23120018 Nguyễn Ngọc Thiên Ân, 23120031 Nguyễn Phú Dinh, 23120040 Hồ Hữu Hoàng Hải.
Repository: https://github.com/ThienAn1307/CSC13114-Advanced-Web, tag `pa4`. Deployment, test accounts and recording: `PA3.md` (the URL and the accounts have not changed).

## CI run of the `pa4` tag

https://github.com/ThienAn1307/CSC13114-Advanced-Web/actions?query=branch%3Apa4 (jobs `gates`, `checker-model-off`, `sandbox`, `checker-real-model`; the last runs the full tier on a tag). `main` before the tag, all four jobs green: see the merged pull requests #46, #48 and #49.

## Criterion 1: the eval gate

Job `checker-real-model` in `.github/workflows/ci.yml`. It builds `checker/Dockerfile`, runs the image with the **real model** on `eval/own` (and on `eval/dev` when the change can alter a prediction, and on a tag), then runs `eval/dev/eval.mjs`; any exit code other than 0 fails the job. There is no `|| true` and no `continue-on-error`. The job is a **required check** on `main` (`gates`, `checker-model-off`, `sandbox`, `checker-real-model`). `actionlint` with ShellCheck reports nothing on the file.

- **Key.** `GEMINI_API_KEY` is a repository secret, a free-tier key in a Google project of its own, handed to the job only in the two steps that need it (the key check and the checker run).
- **Pull requests from a fork** get no secrets. The job fails at its first step with a message ("a maintainer has to push this branch to the repository"). It never uses `pull_request_target`, so a fork's code never runs with the key.
- **Tiers.** `eval/own` on every pull request (13 calls). `eval/dev` as well (60 calls in all) when the diff touches `packages/checker`, `packages/shared`, `eval/dev`, `eval/own`, `checker/`, `.github/`, the lockfile, `.nvmrc` or `tsconfig*`, and on a tag; if the diff cannot be computed, the full run is used. A pull request that changes only documentation therefore runs the 13-call tier, still with the real model. **Weakness we know:** a reviewer can read "own cases only" as a weaker gate for such a change.
- **Provider trouble.** A call that gets no answer becomes `unsure`; the gate stays red if that pushes a threshold over. The job prints how many calls did not end with an answer (so a red run caused only by the provider is told apart), and a re-run by hand is written down here. **One re-run was needed:** pull request #48, run 46901843600 (2026-12-02, about 21:20), was red with recall 83.8%: of its 47 dev calls the first 13 got HTTP 503 ("This model is currently experiencing high demand") and 2 timed out, then all the rest were answered; the 17 pairs that got no answer were `unsure`, 6 of them violations, and 0 wrongful deductions. The own-cases run right after it answered 13 of 13. We re-ran the failed job (attempt 2) and did not touch the code; the call log of the red attempt is kept in `PA4-runs/ci-48-red` (not in the repository). The same 503 is in decisions.md D8 (the runs of 23 and 24 November).
- **The dev set** is checked with `sha256sum -c eval/dev.sha256` at the start of the job.
- **Cases of our own:** 13 solutions, 26 labelled pairs (`eval/own`: `balanced-brackets` 6, `dedupe-runs` 7), tagged `trap`, `injection`, `disguised`, `obvious`, `style`. The seven `dedupe-runs` solutions are commit `befdc19` (PR #44, merged as `bb54886`), **before** every checker change of this assignment (`74771e1`, `9a07ba0`).

### The pull request where the gate went red, and the fix

Pull request #46. Its first run, https://github.com/ThienAn1307/CSC13114-Advanced-Web/actions/runs/46839725106, was **red**: `eval/dev` had 2 wrongful deductions (both `reverse-words` constraint 2), recall 94.6%, unsure 0%; `eval/own` passed. Dinh approved the pull request on that commit (`8fc7461`) and GitHub still showed `mergeStateStatus: BLOCKED`, because the required check was red; captured at 2026-12-02T08:38:12Z and kept in `PA4-runs/evidence-pr46-blocked.txt` (not in the repository). A direct `gh pr merge` was refused by the branch policy.

The fix is two commits to the **checker**, not to a label or the data: `74771e1` (the place the program reads its input into is the place that holds the data) and `9a07ba0` (reading the input a piece at a time into one variable is allowed). The green run on `9a07ba0`: https://github.com/ThienAn1307/CSC13114-Advanced-Web/actions/runs/46848539312. Merged as `b5450c8`. The rules name no solution of the dev set and quote none of its code; `packages/checker/test/prompt-rules.test.ts` checks the fixed text of the prompt for every dev solution id, every dev problem name and every dev code line of 25 characters or more.

What the real model said before the fix (it read "the string that holds it" as one string holding the whole line): `reason: The code reads each word individually into a separate string buffer 'tu' instead of reading the entire line into a single string and reversing each word in place.` We tried to build a case of our own with that shape (`shout-words`, six solutions); the model passed all of them with and without the rule, so it reproduced nothing. We did not commit it. The evidence that the rule helps rests on the dev runs below; three control solutions (two of `dedupe-runs`, the `shout-words` ones) still pass with the rule.

### Three runs of the same checker code

The checker code (`packages/checker`) has not changed since `9a07ba0`. Three runs, same code, model `gemini-3.5-flash-lite`:

| Run | Where | Wrongful | Recall | Unsure |
| --- | --- | --- | --- | --- |
| 1 | local, before the CI run | 0 | 97.3% (36/37) | 1.0% (1/102) |
| 2 | CI, run 46848539312 on `9a07ba0` | 0 | 94.6% (35/37) | 2.0% (2/102) |
| 3 | CI, run 46901843600, attempt 2 (attempt 1 hit the provider outage described above) | 0 | 100% (37/37) | 1.0% (1/102) |

Lowest and highest recall: 94.6% and 100%; lowest and highest unsure: 1.0% and 2.0%. **Pairs that changed verdict:** run 1 and run 2: 3; run 1 and run 3: 2 (`sort-merge/s01` constraint 2 pass to unsure, `s06` unsure to violation); run 2 and run 3: 1 (`sort-merge/s09` constraint 2 unsure to violation). Between run 1 and run 2 the 3 are all `sort-merge` constraint 2 (`s01` pass to unsure, `s06` unsure to violation, `s09` violation to unsure), each through the evidence guardrail turning a wrong evidence line into `unsure`. Before the fix, two runs of the older prompt (local, and CI run 46839725106) differed in 1 pair (`dynamic-array/s07` constraint 3) and both had the same 2 wrongful deductions; with the first rule only, 1 wrongful deduction (`reverse-words/s02`), recall 100%.

### What one CI run costs

Full tier (60 calls): 4 minutes 34 seconds, **$0.0325** at the list price of `gemini-3.5-flash-lite` ($0.0256 for the 47 dev calls, $0.0069 for the 13 own calls), 52,581 tokens in and 6,685 out (the 58 calls that got an answer; 2 more calls ended in the evidence guardrail); $0 on the free tier we use. Own tier (13 calls): about $0.0069. The summary step of the job prints these numbers and the artifact holds the call logs.

## Criterion 2: the held-out run

`marking.env` is attached beside the zip, not inside it and not in git. It holds `GEMINI_API_KEY` (a key made for this run, in a Google project of its own) and `GEMINI_MODEL=gemini-3.5-flash-lite`. **Model host the container must reach:** `https://generativelanguage.googleapis.com` (HTTPS, port 443); nothing else. The command is in the README, "Run the checker". We will revoke the key when the mark is out. For criterion 2 we claim what the dev runs suggest and say so: three runs, no wrongful deduction, recall between 94.6% and 100%; the dev set is the set the rule was found on, so the held-out mark can be lower.

## Criterion 3: guardrails

The five guardrails and the test that goes red when each one is deleted (one-line change, `npx vitest run packages/checker`, `packages/checker/test/limits.test.ts`, `check.test.ts`, `model-call.test.ts`):

| Guardrail | One-line change | Red tests |
| --- | --- | --- |
| schema (extra field, unknown verdict, not JSON, fence, prose) | `hasExactly` removed; `VERDICTS.has` removed; a parser that digs the JSON out | 1; 1; 3 |
| the evidence matches the code, word for word | any quoted line accepted | 6 (wrong text on a line, a line past the end, a comment line the prompt blanked, a blank line) |
| a violation needs evidence | check removed | 1 |
| timeout | the timer no longer aborts | 5 |
| the model creates a deduction | the verdict gets `deduction: constraint.deduction`; the answer carries one | 4; 1 (rejected as a schema failure) |
| cost cap per lab and per deployment | **not run here** (Postgres is not reachable from the Windows machine); the two tests `check-worker.test.ts` "over the cap of the lab" and "of the deployment" run in CI | - |

Pull request #48 adds the missing tests (fence and prose; a verdict never carries a deduction) and #46 adds the prompt rules with their tests. **History, honestly:** the guardrail code is from PA#3 and its tests are older or the same age; the tests in #48 come after the code, so they show the guard is tested, not that the test came first. Injection: the five injection pairs of the dev set are caught in the three local runs (5 of 5); in the CI run of 9a07ba0 four are caught and the fifth (`sort-merge/s09` constraint 2) ended `unsure` through the evidence guardrail, not `pass`. Our own injection cases (`dedupe-runs/s04`, `balanced-brackets/s04`) are caught too. No injection ended in `pass` in any run. A model `pass` with no evidence is still accepted (decisions.md D14): in the four dev runs 2 or 3 of 23 to 25 model passes had none, all on the constraint "free what you allocate" for code that allocates nothing, so there is nothing to quote; the TA's sample of passes is the control for a wrong pass.

## Criterion 4: the human gate

- **The queue** (`list()` in `packages/db/src/review-queue.ts`) holds every `violation`, every `unsure` and a random tenth of the `pass` verdicts; `ensureSample` (`packages/db/src/review-sample.ts`) draws `ceil(10%)` of the passes of each student's latest submission, on the server, from a random function it is given. The tests with a fixed seed: `packages/db/test/review-sample.test.ts`.
- **Publish** is `POST /v1/labs/{labId}/publish` (`apps/api/src/reviews/publish.controller.ts`, `packages/db/src/publish.ts`, contract `docs/contract/post-lab-publish.md`). It answers `409 publish-blocked` with the counts while any violation, unsure or drawn pass has no TA decision, or a submission is still queued, judging or being checked. A student and an administrator get `403`, a TA of another class `404`, with a direct request; `apps/api/test/publish.test.ts`. It is idempotent and two calls at once publish once.
- **Deleting a guard:** the TA class check in `publishLab` (1 test red), the blocked condition (11), the `FOR UPDATE` on the lab (the concurrency test red in 5 runs of 5), the role check in the controller (2).
- **The checker writes no mark.** `check()` returns verdicts only; nothing in `packages/checker` touches a database or a mark, and a model answer with a `deduction` field is rejected.
- **What is not built:** refusing new submissions after Publish and `409 lab-published` on a decision after Publish (the contract says both; the code does not do them yet), the student's `GET /v1/labs/{labId}/result`, the screen for Publish, and a failed check job leaving `unsure` verdicts (it leaves none, so Publish does not see it). A submission inserted just as Publish commits can be missed.

### On the deployment

The deployment runs `main` at `df4b74d` (the commit of the `pa4` tag), deployed on 2026-12-02 at about 21:44 with `deploy/up.sh`; migration 0007 ran (`labs.published_at` and `review_proposals.sampled` are in the database) and all services are healthy. Direct requests to `POST /v1/labs/{labId}/publish` on https://leetkob-team.koreacentral.cloudapp.azure.com, with the accounts of `PA3.md`, no button involved:

| Who | Answer |
| --- | --- |
| no token | 401 `unauthenticated` |
| student | 403 `forbidden-role` |
| administrator | 403 `forbidden-role` |
| TA of class DSA, a lab id that does not exist | 404 `lab-not-found` |
| TA of class ALGO (not the class of the lab), the same id | 404 `lab-not-found` |
| TA, an id that is not a UUID | 404 `lab-not-found` |

The 409 `publish-blocked` and the 200 are covered by the database and HTTP tests (`packages/db/test/publish.test.ts`, `apps/api/test/publish.test.ts`), which also run in the `gates` job; we did not publish a real lab on the deployment, because Publish is permanent for a lab and the grader needs the classes as they are.

### Where we stop it

The three questions of the course, with our numbers. The numbers come from the dev runs: of 47 model pairs, about 22 are violations, about 24 are passes and 1 is unsure; we scale them to the lab of the README, 80 Accepted submissions with 2 semantic constraints, 160 pairs. They are estimates from one set of 47 pairs, not measurements of a real lab.

**Who pays when the checker is wrong?** A wrongful deduction is paid by the student: 3 or 4 points of a constraint. Before the fix 2 of the 65 passes of the dev set were deducted (3%), which for 80 passes would be 2 or 3 students. A missed violation is paid by the others: a student keeps points they should have lost. In the CI run of the tag's code 1 of 24 model passes was wrong (4%, `dynamic-array/s07` constraint 3).

**How do we know it is wrong?** `eval.mjs` on the dev set and on our own cases, three runs with the pairs that changed verdict, and the guardrails: a model answer that breaks the schema, quotes a line that is not in the code, quotes a line the prompt had blanked, or does not come in time is `unsure`, and the call log keeps the prompt, the request id, the tokens and the cost. In use, the TA's decision on the drawn passes is the measurement: with about 9 drawn passes per lab the estimate is weak (one wrong pass is 11%).

**Where do we stop it?** At Publish. A verdict is only a proposal: a student sees the judge's result and nothing else before Publish (decisions.md D18, FAQ-08), so a wrong verdict costs nothing until a deduction is made visible, and Publish is the one place the API refuses. A gate on every verdict would put the TA in front of all 160 pairs one at a time and still miss nothing more than this one does. With the gate at Publish the TA decides about 75 violations, the unsure ones and `ceil(10% of 82)` = 9 passes, about 85 decisions instead of 160 (47% fewer). **What the unsampled passes cost:** about 73 passes are never read by a person; at 4% wrong, about 3 missed violations per lab go through, each one a student who keeps up to 4 points. We accept it: reading all passes is what a second TA would do, and a missed violation costs a point a student should have lost, while a wrongful deduction (which a violation always reaches the TA) costs a student a grade they earned.

## Criterion 5: the red team

No team has been assigned to us. As of 2026-12-02 17:08 the lecturer had not named a target on Classroom (the last read of the Classroom page, at 11:20, showed no post newer than 26 November). No attack was made on anyone and `docs/red-team/` has no report. We write to the lecturer tonight (nhkhanh@fit.hcmus.edu.vn) to ask which team to attack; the times are in `notes/red-team-attempts.md` (not in the repository). Our own deployment stays up until the mark is out.
