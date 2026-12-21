# Load test result

A template: every section is filled from a real run on the deployment, and nothing in it is filled before that run. How to run it is at the end.

## When and where

- Date and time, with time zone:
- URL (`BASE_URL`):
- Lab (`LAB_ID`):
- Commit deployed on the VM (`git rev-parse HEAD` there):
- Commit of the load script:
- VM size (vCPU, RAM) and how many judge workers ran:

## Full output

The whole output of `docker run`, unchanged, including the exit code.

```text

```

## Model calls of the run

How many submissions of the run reached the model, and what those calls cost. A student cannot see either (the result never says who proposed a verdict; Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08), so the load container cannot count them. They come from the deployment's call log (`model_calls`, D14): the `reached the model, cost` line of the output above gives the command to run on the server after the run, with the time to pass it. The judge marks a submission judged before its check runs, so checks can still be waiting for the model when the run ends: run the command again until `checks not finished` is 0, then paste that output here, unchanged.

```text

```

The load lab has two constraints: ``Do not use `std::sort`.``, which the hard rules decide with no model call, and one that only the model can decide, so each submission needs one model call (more when its check job is retried). A call over a cap is not made and the verdict is `unsure` with the cause `cost-cap`: `MAX_MODEL_CALLS_PER_LAB` (default 200) counts every run ever made on the load lab, and `MAX_MODEL_CALLS_PER_DAY` (default 160) counts every lab in the last 24 hours, and only an AC submission is checked at all (`never checked (not AC)`), so compare "reached the model" with "submissions received" minus "never checked" before reading the rate limit from it. The cost is the paid list price; the free tier bills $0.

## Dashboard

Screenshot of the VM's CPU, memory and the queue during the run, with the time on it.

## What saturated first

What ran out first, the measurement that shows it (which number, from which line above or which graph), and what we ruled out.

## The commit we made because of it

The commit hash and one line on what it changed, then the numbers of the run after it. If we changed nothing, say why.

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
