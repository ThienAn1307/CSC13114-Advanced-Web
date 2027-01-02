# Load test result

80 of 80 submissions reached a judge result in 202 seconds: none lost, none created twice, no 5xx. This is the run on the final code. An earlier run, on 20 December, is what made us change the judge; both are compared below.

## When and where

- Date and time: 2026-12-23, 06:35:45Z to 06:39:12Z (13:35 to 13:39 in Vietnam, UTC+07:00).
- URL (`BASE_URL`): https://leetkob-team.koreacentral.cloudapp.azure.com
- Lab (`LAB_ID`): `00000000-0000-4000-8000-0000000005ab`
- Commit deployed on the VM: `fd0c5b0bc6b61f3381991e5593a69fd1dc0ae8cc` (`/v1/version` answered it just before the run). The `pa5` tag changes no code of the API, the workers or the web app, only documents, the Grafana dashboard file with its test, and `.gitignore`: `git diff --stat fd0c5b0 pa5`.
- Commit of the load script: the same.
- VM: 2 vCPU, 3.9 GiB of memory, no swap. One judge process with two loops (`JUDGE_CONCURRENCY=2`, [D27](../docs/decisions.md#d27-the-vm-runs-two-judge-loops)), one check worker.
- The sandbox was on, with the limits of brief section 5; the run used the deployment as it stands.

## Full output

```text
load run: 2026-12-23T06:35:45.805Z, https://leetkob-team.koreacentral.cloudapp.azure.com, lab 00000000-0000-4000-8000-0000000005ab, 80 students
logged in: 80/80 at 2026-12-23T06:35:49.547Z
t+34s accepted 80, final 10
t+64s accepted 80, final 22
t+94s accepted 80, final 34
t+124s accepted 80, final 48
t+154s accepted 80, final 58
t+184s accepted 80, final 70

finished: 2026-12-23T06:39:12.715Z
logged in:               80
submissions sent:        80
accepted (202):          80
final (judged/failed):   80
judged:                  80
not judged, by status:   none
created twice:           0
duplicate check:         80 of 80 lists read
5xx responses:           0
no response (retried):   0
keys retried after 429:  0
verdicts:                AC: 80
submit-to-result p50:    100.7 s (of the 80 final)
submit-to-result p95:    191.6 s (of the 80 final)
time to drain the queue: 201.9 s
first send, client-side: 2026-12-23T06:35:49.549Z
last send, client-side:  2026-12-23T06:35:49.569Z (spread 20 ms)
first received, server-side (first-attempt 202s): 2026-12-23T06:35:49.818Z
last received, server-side (first-attempt 202s):  2026-12-23T06:35:50.287Z (spread 469 ms)
reached the model, cost: not visible to a student; on the server run
  npm run load-usage --workspace @leetkob/db -- --since 2026-12-23T06:35:39.818Z
exit code: 0
```

## Model calls of the run

Every submission reached the model and every call was answered. The judge does not wait for the model: the checks finished about five minutes after the last judge result, because the client keeps 4.5 seconds between calls to stay under the free tier's 15 requests per minute. Output of `load-usage` on the server at 06:44:07Z:

```text
submissions received:    80 (lab 00000000-0000-4000-8000-0000000005ab, since 2026-12-23T06:35:39.818Z)
reached the model:       80
model calls:             80 (answered: 80)
model cost:              $0.025871 (25871500 nano-USD; 0 calls with no cost recorded)
checks not finished:     0 (run this again until it is 0)
never checked (not AC):  0
```

The cost is the paid list price of `gemini-3.5-flash-lite`; the free tier bills $0.

**If you run it again, expect `unsure`.** The load lab may make 200 model calls in its whole life (`MAX_MODEL_CALLS_PER_LAB`) and our two runs used 160. After about 40 more submissions the check worker stops calling the model for this lab, and the verdict is `unsure`, cause `cost-cap`, for the TA to decide. That is the cap doing its job; the judge results are not affected. A second cap, 160 calls in 24 hours for the whole deployment, can stop the model earlier on the day of a run.

## Dashboard

![Grafana during the run: queue depth, oldest job, sandbox time, submit to result, SLO, model calls](dashboard-2026-12-23.jpg)

Times are UTC. The range is 06:33 to 06:44, which holds the whole run and the model checks after it; the picture was taken at 06:44. The judge queue (yellow) peaks at 06:37 and is empty by 06:40; the check queue (green) empties at 06:44. The dashboard has no CPU or memory panel, so those figures come from a sampler on the VM (`/proc/loadavg`, `free -m`, `docker stats`, every 7 seconds).

Two alerts fired because of this run: `QueueOldestJobTooOld` at 06:39:00Z and `SubmissionResultSlo` at 06:44:00Z. Only 30% of the last hour's submissions had a result within 60 seconds; the target is 95%.

## What saturated first

**On 20 December, the judge.** It took submissions one at a time, 2.9 seconds each, so 80 of them needed 234 seconds, whatever the rest of the machine did. The API answered every request without a 5xx or a retry, 2.7 GiB of memory stayed free, and the model was not in the way: it runs after the judge result.

**On 23 December, with two loops, the CPU.** Two submissions were judged at once, but each took 4.9 seconds instead of 2.9 (mean of `leetkob_judge_duration_seconds`), and the one-minute load average reached 3.90 on 2 vCPUs, against 2.60 before. Every submission starts four containers, one to compile and three for the tests, and two streams of them compete for the same two CPUs. Memory was not the limit: at least 2.4 GiB stayed available.

## The commit we made because of it

[`65443ca`](https://github.com/ThienAn1307/CSC13114-Advanced-Web/commit/65443ca) with [`637b7d5`](https://github.com/ThienAn1307/CSC13114-Advanced-Web/commit/637b7d5) ([PR #78](https://github.com/ThienAn1307/CSC13114-Advanced-Web/pull/78)): the judge process runs two loops on the same queue instead of one.

|                              | 20 December, `df4b74d`, one loop | 23 December, `fd0c5b0`, two loops | Change |
| ---------------------------- | -------------------------------- | --------------------------------- | ------ |
| Judged, duplicates, 5xx      | 80, 0, 0                         | 80, 0, 0                          |        |
| Submit to result, p50        | 119.3 s                          | 100.7 s                           | −16%   |
| Submit to result, p95        | 223.4 s                          | 191.6 s                           | −14%   |
| Time to drain the queue      | 233.7 s                          | 201.9 s                           | −14%   |
| Judge time per submission    | 2.9 s                            | 4.9 s                             | +69%   |
| Highest load average, 2 vCPU | 2.60                             | 3.90                              |        |

**It helped less than we expected.** We hoped for close to half the time and got 14%. The two runs also differ by everything merged between the two commits, so 14% is not a clean measurement of this change alone. More loops would not help on this VM. The next steps would be fewer containers per submission (run all tests of one submission in one sandbox) or more CPUs; we did neither, because the first changes the sandbox days before the deadline and the second costs credit. The burst still misses our own SLO of 60 seconds, and stays far inside the 15 minutes of the test.

## How to run it

```bash
# once, against the deployment's database: the load class, its lab and load-001..load-080.
# The password comes from the environment. The VM has no Node, so this runs in an image that has
# tsx and packages/db (the deploy owner decides which); locally it is:
read -rs LOAD_PASSWORD && export LOAD_PASSWORD   # typed, not echoed, not in shell history
npm run seed --workspace @leetkob/db -- --load-students 80   # prints the lab id
# The load lab opened a day before the seed and closes 90 days after it (LOAD_LAB_OPEN_DAYS in
# packages/db/src/load-seed.ts). After that every POST is 409 lab-closed. Seeding again resets the
# deadline to 90 days from the new seed and replaces the password; ids stay the same.

# from any machine with network access to the deployment
docker build -t leetkob-load load
docker run --rm -e BASE_URL -e LAB_ID -e LOAD_PASSWORD leetkob-load

# after the run, against the deployment's database (read-only), with the --since the run printed
npm run load-usage --workspace @leetkob/db -- --since <time from the run's "reached the model, cost" line>
```
