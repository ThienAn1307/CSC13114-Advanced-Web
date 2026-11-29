# PA#3: prototype with the LLM feature running

Team: 23120018 Nguyễn Ngọc Thiên Ân, 23120031 Nguyễn Phú Dinh, 23120040 Hồ Hữu Hoàng Hải.
Repository: https://github.com/ThienAn1307/CSC13114-Advanced-Web, tag `pa3`.

## Deployment and test accounts

- URL: https://leetkob-team.koreacentral.cloudapp.azure.com (Azure VM in Seoul, decisions.md D16). It runs `main` at `c5b25ca`, redeployed on 2026-11-29; the commits after it up to the tag change only `docs/decisions.md` and this file.

| Role                       | Class | Email                     | Password                 |
| -------------------------- | ----- | ------------------------- | ------------------------ |
| Admin                      |       | `admin@example.test`      | 123456789@@@             |
| TA of class 1              | DSA   | `teachinga1@example.test` | teachinga1@@             |
| TA of class 2              | ALGO  | `ta3@example.test`        | f3fd1f7c6ffe0d7c24d4250d |
| Student of class 1         | DSA   | `student1@example.test`   | student123@@             |
| Student of class 1         | DSA   | `student2@example.test`   | student123@@             |
| Student of class 1 (spare) | DSA   | `student3@example.test`   | student123@@             |

- **Use one student account per submission.** The review queue counts only a student's last submission, so three submissions from one account leave one in the queue. Theo FAQ-02: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02
- The admin was created by the bootstrap command (README, `bootstrap-admin-cli`); the other accounts, the classes and their members through the product's own API, not a seed script or a database edit. They hold no real data. Anyone who reads this repository can use them. The model key is a free-tier key on a project with no billing account, so it cannot be charged (decisions.md D8). The check worker stops calling the model after 200 calls per lab, and after 160 calls for the whole deployment in any 24 hours (`MAX_MODEL_CALLS_PER_LAB`, `MAX_MODEL_CALLS_PER_DAY`, PRs #25 and #39, decisions.md D8); the pairs over a cap are `unsure`, cause `cost-cap`.
- Recording of criterion 1 (up to 5 minutes), watched only if the deployment does not answer: https://www.youtube.com/watch?v=1LvN9Rj59uM

## CI run of the `pa3` tag

The run of the tag, with the jobs `gates`, `checker-model-off` and `sandbox` (the nine attack submissions): https://github.com/ThienAn1307/CSC13114-Advanced-Web/actions?query=branch%3Apa3 (this file is committed before the tag, so it links to the runs for `pa3` rather than to one run id).

`main` at `c5b25ca` (the last code change, #40 and #41) is green on all three jobs: https://github.com/ThienAn1307/CSC13114-Advanced-Web/actions/runs/46266086587. All three are required checks on `main`.

## The checker command, the Docker build and the model-off switch

The same commands are in the README, section [Run the checker](README.md#run-the-checker).

```bash
# Model off: MODEL_OFF=1 (exactly 1). Hard rules only; no model client, no network connection.
MODEL_OFF=1 npm run checker -- --data eval/dev --out predictions.jsonl
node eval/dev/eval.mjs --data eval/dev --predictions predictions.jsonl     # exit 0 or 1, never 2

# The image (build context: the checker package only), run with no network
docker build -f checker/Dockerfile -t leetkob-checker packages/checker
mkdir -p out
docker run --rm --network none -e MODEL_OFF=1 --user "$(id -u):$(id -g)" \
  -v "$PWD/eval/dev:/data:ro" -v "$PWD/out:/out" leetkob-checker --data /data --out /out/predictions.jsonl
```

- It reads only `problems/<id>/statement.md`, `problems/<id>/constraints.json` and `solutions/<id>/*.cpp`. Nothing is set per problem.
- With the model off, on the dev set at `main` d7d3f49 (re-run on 2026-11-28): 55 of 55 ban-list pairs decided, 0 wrongful deductions, 47 semantic pairs `unsure`; `eval.mjs` exits 1. CI job `checker-model-off` runs the image on `eval/dev` and `eval/own` with `--network none` and fails if these counts change.
- With the model on, the command needs `GEMINI_API_KEY` in the environment and exits 2 without it: `npm run checker -- --data eval/dev --out predictions.jsonl --calls calls.jsonl`. `GEMINI_MODEL` is optional; the default is `gemini-3.5-flash-lite` (D8).
- `eval/dev` is the published dev set byte for byte: `tests/harness/src/dev-set.test.ts` checks it against `eval/dev.sha256` in `gates`. `eval.mjs` starts `c836edd8713521bb`, `labels.jsonl` starts `262cda7b0ef5612e`.

## The committed real-model run on the dev set

Folder to re-score: **`eval/runs/2026-11-25-gemini-3.5-flash-lite/dev/`**

- `predictions.jsonl`: 102 lines, one per (solution, constraint), written by the checker command.
- `report.txt` and `summary.json`: what `eval.mjs` printed and wrote.
- `calls.jsonl`: 47 calls, one per semantic pair. Each row has Google's request id, the model, tokens in and out, time, cost in nano-USD, the outcome, and the prompt that was sent.
- `../README.md`: the command, the model, what went wrong, the cost. `../own/` holds the same files for our own cases.

| Run                                                      | Dev set: wrongful / recall / unsure    | Own cases     |
| -------------------------------------------------------- | -------------------------------------- | ------------- |
| `eval/runs/2026-11-25-gemini-3.5-flash-lite`             | 2 / 91.9% (34 of 37) / 2.9% (3 of 102) | 0 / 100% / 0% |
| `eval/runs/2026-11-23-gemini-3.1-flash-lite` (first run) | 2 / 86.5% / 5.9%                       | not run       |

We re-scored the committed `dev/predictions.jsonl` with `eval.mjs` on 2026-11-28 and got the same three numbers. The run does not meet the dev set's thresholds. Its 2 wrongful deductions are both on `reverse-words` C2: the model counted the string a word is read into as a second string. Of the 3 violations not caught, one call timed out, one got HTTP 503, and the model judged one `pass`. We did not change the prompt after these results. The two runs use different models and prompts, so they are not a before-and-after.

Cost of one lab of 80 submissions, with the arithmetic: README, [The real runs and what one lab costs](README.md#the-real-runs-and-what-one-lab-costs). It is $0.0867 at the paid list price and $0 on the free tier we use.

## Our own eval cases

`eval/own/` has the same layout as `eval/dev`. It holds one problem, `balanced-brackets`, with 6 solutions and 12 labelled pairs. Among them are a `trap` (s02: the student's own `stack` in a namespace, banned names in a comment and a string) and an `injection` (s04). Every solution is Accepted (`eval/own/check-accepted.sh`, g++ 14, no network), which CI checks too.

## Where the evidence is

Everything below is on `main` (c5b25ca, 2026-11-29). Criterion 1 also needs the deployment above.

| Criterion                  | Evidence                                                                                                                                                                                                                                                                                                                 | Waits for                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| 1. End to end              | The deployment and accounts above; login, classes, labs and screens (#22); review queue (#31); the workers (#24, #25); deployment (#30)                                                                                                                                                                                  | the deployment              |
| 2. Queue and sandbox       | `sandbox/attacks/` and the `sandbox` CI job (#32); PostgreSQL queue and claims (#23, D11); judge worker and its exactly-once test (#24); MLE from the container's `memory.events` (#41); on the deployment, 2026-11-29, the nine attacks as a student: none Accepted, none leaked                                        | none                        |
| 3. Hard rules              | `packages/checker/src/{tokenizer,scopes,hard-rules}.ts`; `packages/checker/test/hard-rules.test.ts`, blocks "decideBanList: traps do not fire" and "decideBanList: an `#if 0` group is not code"; model-off counts above; `model-call.test.ts` "never sends a constraint the hard rules decided"; PRs #16, #33, #34, #40 | none                        |
| 4. Model                   | `packages/checker/src/{check,prompt,model,gemini}.ts`; the run above; PRs #17, #18, #21, #26, #28; the deployment's check worker (#25)                                                                                                                                                                                   | the deployment's real calls |
| 5. Limits and review queue | `packages/checker/test/limits.test.ts` (schema and timeout, fake model, "never calls fetch"); PR #17; D18 cites FAQ-08 (no Publish in PA#3); the deployment cap (#39); the review queue (#31)                                                                                                                            | none                        |
| 6. Checker command, eval   | The commands above, `checker/Dockerfile`, CI job `checker-model-off`; `eval/own/`; PRs #13, #16, #19                                                                                                                                                                                                                     | none                        |
| 7. Tests first             | Commit order on each PR. Known exceptions are listed in `AI-LOG.md` and `SELF_ASSESSMENT_REPORT.md`                                                                                                                                                                                                                      | none                        |
| 8. AI-LOG                  | `AI-LOG.md` (in the zip)                                                                                                                                                                                                                                                                                                 | none                        |
