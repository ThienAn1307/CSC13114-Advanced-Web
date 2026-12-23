# PA#5: final build, running and observed

Team: 23120018 Nguyễn Ngọc Thiên Ân, 23120031 Nguyễn Phú Dinh, 23120040 Hồ Hữu Hoàng Hải.
Repository: https://github.com/ThienAn1307/CSC13114-Advanced-Web, tag `pa5`.

## Deployment

- **URL:** https://leetkob-team.koreacentral.cloudapp.azure.com (one Azure VM, 2 vCPU and 3.9 GiB, in Korea Central; [D16](docs/decisions.md#d16-deployment-one-vm-from-azure-for-students), [D25](docs/decisions.md#d25-the-vm-stays-as-it-is-until-the-pa6-oral)).
- **Version:** `GET /v1/version` answers the commit it runs ([contract](docs/contract/get-version.md)), and the footer of the web app shows the same hash. To compare:

```bash
curl -s https://leetkob-team.koreacentral.cloudapp.azure.com/v1/version
git rev-parse pa5^{commit}
```

- **Accounts:** in `ACCESS.md`, in the zip only (`.gitignore` lists it). They were made for marking on 2026-12-22; the passwords printed in [PA3.md](PA3.md) no longer work. Use class `PA5` for the walkthrough: it was made for marking and holds at most the lab of our recording, with every verdict in it decided.
- **Walkthrough recording** (the six steps of criterion 2 on this URL): https://drive.google.com/drive/folders/1oL0iPoDtsZdkQ-dcIhTu7OugVEKg7H8W. The link is to a folder, so that it could be in the tagged commit; the video was put in it after the tag.

### Deploy

On the VM, in the clone of this repository ([README, Deployment](README.md#deployment)):

```bash
git fetch --tags && git checkout pa5
deploy/up.sh      # builds the images, checks the compose file, migrates, starts
```

`up.sh` refuses to start a compose file that gives any service more than [`deploy/check-compose.mjs`](deploy/check-compose.mjs) allows (the model key only to `check`, the Docker socket only to `judge`).

### Where the configuration lives

- **VM:** `deploy/.env`, ignored by git, mode 600. The README table lists every name ([Deployment](README.md#deployment)); `GIT_SHA` is not in it, `up.sh` sets it from `git rev-parse HEAD`.
- **A developer's machine:** `.env` at the repository root; [`.env.example`](.env.example) lists the names.
- **CI:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml); the model key is the repository secret `GEMINI_API_KEY`.
- **Grafana Cloud:** the dashboard is [deploy/observability/dashboard.json](deploy/observability/dashboard.json) and the alert rules [deploy/observability/alerts.yaml](deploy/observability/alerts.yaml), imported into the stack by hand.

### Go back to the previous release

```bash
git fetch --tags && git checkout pa4
deploy/up.sh
git rev-parse HEAD     # equals git rev-parse pa4^{commit}
```

`pa4` predates `/v1/version`, so after this rollback that route answers 404; check `git rev-parse HEAD` on the VM instead. Migrations only go forward and every PA#5 migration only adds tables and columns, so `pa4` runs on the newer schema ([README, Configuration and rollback](README.md#configuration-and-rollback)). We did not rehearse this rollback on the VM during the PA#5 window.

## Publishing and appeals: the FAQ entries we rely on

| Entry                                                                      | What our product does                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [FAQ-04](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04) | A submission that is not Accepted gets 0 and its constraints are not checked.                                                                                                                                                                                                                                                                                   |
| [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08) | Before Publish a student sees only the judge status. After it, each deduction with its constraint, amount and evidence lines; never a rejected proposal or an `unsure`.                                                                                                                                                                                         |
| [FAQ-11](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11) | The mark is 10 minus each violated constraint once, never below 0.                                                                                                                                                                                                                                                                                              |
| [FAQ-12](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12) | Publish is for the whole lab, refused while a verdict is unreviewed (`409 publish-blocked`), and safe to repeat. A mark changes afterwards only through an appeal. One departure: a TA may publish before the deadline, and that closes the lab to new submissions ([D26](docs/decisions.md#d26-a-ta-may-publish-before-the-deadline-and-that-closes-the-lab)). |
| [FAQ-13](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13) | One appeal per deduction, within 7 days of Publish, with a reason; the TA accepts or rejects with a reason.                                                                                                                                                                                                                                                     |
| [FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14) | A student cannot reopen a rejected appeal. The TA can, with a reason, to correct their own mistake ([D21](docs/decisions.md#d21-one-appeal-per-published-deduction)).                                                                                                                                                                                           |

The refusals of the walkthrough, as the [appeals contract](docs/contract/appeals.md) names them:

- Step 2, an appeal before Publish: `409 lab-not-published`.
- Step 6, an appeal on another student's submission: `404 submission-not-found`, the same bytes as for an unknown submission. The web app never shows student 1 another student's submission, so this step is a request. Both ids are of student 2's deduction: the submission id is on that student's page under "Submission status", and the constraint id is in the answer of `GET /v1/classes/{classId}/labs` (any valid UUID gives the same answer, because ownership is checked first):

```bash
BASE=https://leetkob-team.koreacentral.cloudapp.azure.com
read -r EMAIL; read -rs PASSWORD     # student 1, from ACCESS.md
TOKEN=$(curl -s "$BASE/v1/auth/login" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')
curl -si "$BASE/v1/appeals" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"submissionId":"<student 2 submission id>","constraintId":"<constraint id>","reason":"Not my submission."}'
```

Every decision on an appeal is kept: the TA's appeal card lists who decided, when and why under "Decision history" (#80), also for a rejection that was reopened later. The student sees the decision and its reason, not which TA made it.

The judge status on the student's page changes from `queued` to `judging` to the result without a reload: the page polls `GET /v1/submissions` every 2 seconds while a submission is unfinished.

Our own run of the six steps on this URL at `fd0c5b0`, 2026-12-23T06:35Z: [docs/evidence/pa5-walkthrough-vm.md](docs/evidence/pa5-walkthrough-vm.md).

## Logs, metrics and traces

Grafana Cloud, fed by Grafana Alloy on the VM ([D22](docs/decisions.md#d22-observability-grafana-cloud-free-tier-with-grafana-alloy-on-the-vm)). Read-only access is in `ACCESS.md`.

- **Dashboard:** https://slimshrimp3512.grafana.net/d/leetkob/leetkob — requests and 5xx, queue depth and oldest job, sandbox time, submit-to-result, the SLO, model calls by outcome with latency, errors, timeouts and capped calls, the share of `unsure`, model spend and calls against the cap per lab, and the log lines and the trace of one submission. Set the time range so that it includes the submission.
- **Every log line of one submission:** type its id in the box "Submission id" at the top, then open the row "Logs of one submission". The query is `{service_name=~"leetkob-(api|judge|check)"} | submissionId="<id>"`. Each line has `level`, the time, `service_name` and `submissionId`; no email, name, prompt or key is logged.
- **Its trace:** in the row under it, "Trace of one submission", click the trace id; the trace opens in the panel below. Nothing here needs Explore, which a Viewer does not have. The trace runs `POST` (api) → `queue.wait` → `judge.sandbox` → `verdict.store` (judge) → `queue.wait` → `checker.hard_rules` → `model.call` → `verdict.store` (check). Click a span to see its attributes; `model.call` carries `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` and `leetkob.cost_usd`.

### The SLO and its alert

**95% of submissions get a judge result within 60 seconds, over one hour.** A submission the judge gives up on counts as a miss.

The rules are in [`alerts.yaml`](deploy/observability/alerts.yaml) and send email to the team:

| Rule                   | Fires when                                                          |
| ---------------------- | ------------------------------------------------------------------- |
| `SubmissionResultSlo`  | the ratio is below 95% for 5 minutes                                |
| `QueueOldestJobTooOld` | the oldest job in the judge queue has waited over 60 s for 1 minute |
| `MetricsMissing`       | no queue metrics for 5 minutes                                      |

**It fired** during our load test of 23 December (06:35:49Z to 06:39:12Z). Grafana's alert history:

| Time (UTC)           | Rule                   | State                                                                              |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| 06:38:00 to 06:39:00 | `QueueOldestJobTooOld` | pending, then **firing** at 06:39:00; normal again at 06:41:00, the queue is empty |
| 06:39:00 to 06:44:00 | `SubmissionResultSlo`  | pending, then **firing** at 06:44:00, five minutes later as the rule says          |

To match it with the logs: `{service_name="leetkob-judge"} |= "judged"` between 06:35 and 06:40 on that day shows the 80 results, the last at 06:39:09Z, over three minutes after the submissions arrived. The panel "SLO: judge result within 60 s, last hour" shows 30% ([screenshot](load/dashboard-2026-12-23.jpg)). In Grafana: Alerting, Alert rules, `SubmissionResultSlo`, History.

## Load test

```bash
docker build -t leetkob-load load
export BASE_URL=https://leetkob-team.koreacentral.cloudapp.azure.com
export LAB_ID=00000000-0000-4000-8000-0000000005ab
read -rs LOAD_PASSWORD && export LOAD_PASSWORD    # the value is in ACCESS.md
docker run --rm -e BASE_URL -e LAB_ID -e LOAD_PASSWORD leetkob-load
```

It signs in 80 student accounts (`load-001` to `load-080`), sends 80 submissions together, polls until every one has a final judge result, and stops by itself after 14 minutes. The result, what saturated first and the commit we made because of it ([D27](docs/decisions.md#d27-the-vm-runs-two-judge-loops), PR #78): [load/RESULT.md](load/RESULT.md).

The model has two caps (D8): 200 calls per lab and 160 per 24 hours for the deployment. Our two runs used 160 of the load lab's 200; past a cap a verdict is `unsure`, cause `cost-cap`, and waits for the TA. The judge result is not affected.

## Post-mortem

[docs/postmortem/2026-12-22-alloy-restart-loop.md](docs/postmortem/2026-12-22-alloy-restart-loop.md): production sent no logs, metrics or traces for three hours after the deploy that added the collector.

## What does not work yet

- **A good verdict can still come back `unsure`.** In our runs on 22 and 23 December the model's answer about the second constraint was refused because the line it quoted was not the line we sent (cause `evidence-mismatch`, [D15](docs/decisions.md#d15-line-numbers-never-move)). The TA decides these; no mark was wrong.
- **A model `pass` with no evidence is accepted.** The TA's sample of passes is the only control on it.
- **80 submissions at once miss our SLO.** 30% got a result within 60 seconds, not 95%; all 80 had one after 202 seconds. The VM's two CPUs are the limit now ([load/RESULT.md](load/RESULT.md)).
- **The load lab has about 40 model calls left** of its 200; later submissions there get `unsure`, cause `cost-cap`.
- **No CI job starts the whole deployed stack.** The checks on the compose file read it; that is how the incident in the post-mortem got through. The follow-up is open there.
- **The rollback to `pa4` was not rehearsed on the VM.**
