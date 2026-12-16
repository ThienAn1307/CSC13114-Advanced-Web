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
```
