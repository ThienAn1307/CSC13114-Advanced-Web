# LeeTKOB

C++ lab judge with an LLM constraint checker that proposes deductions with evidence lines; the TA reviews them before marks are published.
CSC13114 Advanced Web Application Development, HCMUS, team 23120018-23120031-23120040.

- What we build against: [`docs/sources.md`](docs/sources.md) (class brief, then the product owners' FAQ)
- Why the stack and the rules look the way they do: [`docs/decisions.md`](docs/decisions.md)
- Member X's API, DTOs and integration interface for Y: [`docs/member-x-handoff.md`](docs/member-x-handoff.md)

## Setup

Node 24.9 or later (`.nvmrc` says 24).

```bash
npm ci
```

## Checks

Each check is one command, and each also runs locally. CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml), job `gates`) checks on a pull request that no older test was changed without a `Test-edit:` line, then runs `npm ci`, `npm run check`, `npm run test:deploy` and `npm audit --audit-level=high`. Three more jobs are required: `sandbox` (the attack submissions), `checker-model-off` and `checker-real-model` (the dev set without and with the model).

| Check            | Command                        | Tool                                                       |
| ---------------- | ------------------------------ | ---------------------------------------------------------- |
| Lint             | `npm run lint`                 | ESLint with typescript-eslint, 0 warnings                  |
| Format check     | `npm run format:check`         | Prettier (`npm run format` fixes)                          |
| Type check       | `npm run typecheck`            | `tsc` in every workspace                                   |
| Tests            | `npm test`                     | Vitest over every workspace                                |
| All four         | `npm run check`                | The same four, in that order                               |
| Dependency audit | `npm audit --audit-level=high` | npm; fails on a high or critical advisory (also run by CI) |

Tests that need the database read `DATABASE_URL`: CI provides PostgreSQL 16 as a service, and locally you set `DATABASE_URL` in `.env` to the PostgreSQL 16 started by `docker compose` (next section). A database test that finds no `DATABASE_URL` fails; it never skips, because a skipped test keeps the gate green on a broken build. Each test file creates its own throwaway database next to the one in `DATABASE_URL`, migrates it from zero and drops it afterwards, so tests never touch your dev data.

### The checks with no network

Install with the network on; after that, only the database tests need anything outside `node_modules`, and they need PostgreSQL 16. Start it with no network, and run the checks in a container that shares its network namespace, so loopback is the only interface:

```bash
docker run -d --name leetkob-pg --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=leetkob \
  postgres:16.15-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139
docker run --rm -v "$PWD:/w" -w /w node:24-alpine npm ci          # network on
docker run --rm --network container:leetkob-pg -v "$PWD:/w" -w /w \
  -e DATABASE_URL=postgresql://postgres@localhost:5432/leetkob node:24-alpine npm run check
docker rm -f leetkob-pg
```

`DATABASE_URL` in the environment wins over `.env`, so no `.env` is needed. `npm audit` needs the network; CI runs it.

## Local database

```bash
docker compose up -d --wait                  # PostgreSQL 16, same image as CI, on 127.0.0.1:5432
# in .env: DATABASE_URL=postgresql://postgres@localhost:5432/leetkob
npm run migrate --workspace @leetkob/db      # apply the committed SQL migrations
npm run seed --workspace @leetkob/db         # fixed users, classes and labs (packages/db/src/seed.ts)
```

After changing `packages/db/src/schema.ts`, run `npm run generate --workspace @leetkob/db` and commit the new file in `packages/db/drizzle/`. The seed is safe to run again; it moves the lab windows to the current time, so the open lab stays open.

## Run the API

```bash
npm run build --workspace @leetkob/api
npm start --workspace @leetkob/api           # reads DATABASE_URL, JWT_SECRET and PORT from .env
```

`POST /v1/labs/{labId}/submissions` is specified in [`docs/contract/post-lab-submissions.md`](docs/contract/post-lab-submissions.md). `POST /v1/auth/login` accepts an email and password and returns a one-hour bearer token. The other D17 routes list and create classes and labs, assign TAs and students, and list a student's own submissions with the verdict of each test. Hidden test input and output are returned to the TA only. Since PA#4 there are also the TA's review queue and decisions, a lab's reviews, Publish and the student's result (`/v1/classes/{classId}/reviews`, `/v1/labs/{labId}/reviews`, `/publish`, `/result`), appeals (`/v1/appeals`, `/v1/classes/{classId}/appeals`) and `GET /v1/version`; most have a contract in [`docs/contract/`](docs/contract/). Submissions stay `queued` until the judge worker runs (next section).

## Run the workers

Two processes from one workspace (decisions.md D12). Both need `DATABASE_URL`, and neither reads a `.env` file itself.

```bash
npm run build --workspace @leetkob/worker
JUDGE_IMAGE=$(docker build -q sandbox/image) npm run start:judge --workspace @leetkob/worker   # needs Docker; refuses to start with a model key
MODEL_OFF=1 npm run start:check --workspace @leetkob/worker                                    # refuses to start with DOCKER_HOST
```

Without `MODEL_OFF=1` the check worker needs `GEMINI_API_KEY`; `GEMINI_MODEL`, `MAX_MODEL_CALLS_PER_LAB` (default 200) and `MAX_MODEL_CALLS_PER_DAY` (default 160, for the whole deployment in any 24 hours) are optional; over either cap the pair is `unsure`, cause `cost-cap` (decisions.md D8). A TA may also give one lab a lower cap (D28). Run one check worker only: the request rate is kept per process (D8).

## Deployment

One VM with Docker and the compose plugin (decisions.md D16). [`deploy/compose.prod.yml`](deploy/compose.prod.yml) runs Caddy (the web app, and `/v1` to the API), the API, both workers, PostgreSQL, Grafana Alloy for the telemetry (D22) and a one-time `migrate` step; only ports 80 and 443 are published. The VM needs no Node.

The internal `front` network reserves `172.31.251.0/24`: Caddy uses `172.31.251.2`, and Docker assigns other addresses from `172.31.251.128/25`. The API trusts only Caddy's address. Before deployment, check that this subnet does not overlap the VM, VPN or another Docker network; if it does, change the subnet, dynamic range and proxy address consistently in Compose, the Compose check and its tests. If another proxy sits in front of Caddy, configure its trusted client IP handling separately and verify it end to end.

On the VM, in a clone of this repository, write `deploy/.env` (git ignores it) and give it `chmod 600`:

| Variable                                                                          | Value                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_ADDRESS`                                                                    | the VM's DNS name; Caddy gets its certificate. Sign-in and submitting need HTTPS.                                                                                                                                                |
| `POSTGRES_PASSWORD`                                                               | `openssl rand -hex 32` (hex only, it goes in a URL; set once, before first start)                                                                                                                                                |
| `JWT_SECRET`                                                                      | `openssl rand -hex 32`                                                                                                                                                                                                           |
| `GEMINI_API_KEY`                                                                  | the deployment's own free-tier key (D8); only the check service gets it                                                                                                                                                          |
| `GEMINI_MODEL`, `MAX_MODEL_CALLS_PER_LAB`, `MAX_MODEL_CALLS_PER_DAY`, `MODEL_OFF` | optional, as above                                                                                                                                                                                                               |
| `GRAFANA_OTLP_ENDPOINT`                                                           | Grafana Cloud's OTLP endpoint, ending in `/otlp` (D22); only the alloy service gets it, the API and the workers get Alloy's address under the same name                                                                          |
| `GRAFANA_OTLP_TOKEN`                                                              | the base64 `<instance id>:<token>` shown after `Authorization=Basic` on Grafana Cloud's OpenTelemetry page; only alloy gets it. Without these two, alloy runs, retries what it receives against a closed local port and drops it |

```bash
deploy/up.sh          # builds, checks the compose file, migrates, starts; run it again after git pull
read -rs -p 'Admin password: ' p && printf '%s\n' "$p" | docker exec -i leetkob-prod-api-1 \
  node apps/api/dist/apps/api/src/bootstrap-admin-cli.js admin@example.test 'Admin'; unset p
docker logs leetkob-prod-judge-1   # or -check-1, -api-1
```

`up.sh` also sets `GIT_SHA` to the commit it deploys (`git rev-parse HEAD`) and passes it to the API alone; it does not go in `deploy/.env`. `GET /v1/version` ([contract](docs/contract/get-version.md)) shows that commit (the footer of the web app shows its version number, from `apps/web/package.json`); to check a deployment, compare `curl -s https://<SITE_ADDRESS>/v1/version` with `git rev-parse pa5^{commit}`. A deployment started without `up.sh` answers `"commit": "unknown"`.

`up.sh` stops unless every service has only what [`deploy/check-compose.mjs`](deploy/check-compose.mjs) names for it: its variables, mounts, networks, ports and capabilities. So only `check` has the model key, only `judge` has the Docker socket, only `web` publishes ports, and an option the list does not name (`privileged`, `pid`, `devices`, `secrets`, `volumes_from`, a build argument, ...) is refused whatever it is. `npm run test:deploy` runs the same check on the compose file and on the file with one change at a time. It needs `docker compose`, so it is its own command and not part of `npm test`; CI runs it in the job `gates`. Other `docker compose` commands need `--file deploy/compose.prod.yml` and the variables `JUDGE_IMAGE` and `DOCKER_GID`, which `up.sh` sets.

### Configuration and rollback

Each environment keeps its configuration in one file that git ignores: `deploy/.env` on the VM (the table above) and `.env` at the repository root on a developer's machine ([`.env.example`](.env.example) lists the names a local setup needs). Nothing else differs between them; `GIT_SHA` is set by `up.sh`, never by hand.

A release is a tag (`pa4`, `pa5`, ...). To go back to the previous one, on the VM:

```bash
git fetch --tags
git checkout pa4      # the previous release
deploy/up.sh          # rebuilds the images of that commit and restarts
git rev-parse HEAD    # must equal: git rev-parse pa4^{commit}
```

From `pa5` on, also compare `curl -s https://<SITE_ADDRESS>/v1/version` with the same commit: it shows what is running, not only what is checked out. `pa4` was tagged before that route existed, so it answers 404 there; check that the site loads and that `docker ps` shows the containers just started.

Then `git checkout main` before the next `git pull`. Migrations only go forward: the `migrate` step applies the migrations the database has not seen and never runs one backwards, so after a rollback the database keeps the newer schema. A migration must therefore leave the schema usable by the previous release (expand, then contract in a later release): add tables and nullable columns, and drop or rename only once no released commit reads them.

## Initial administrator and web app

Apply the migrations and build the API first. Set `DATABASE_URL` in the shell for the bootstrap command. It accepts an email and display name as arguments and the password on standard input; it never accepts a password as a command-line argument. It creates an admin or activates an existing seeded admin, and refuses to run after an admin has credentials. Use a password of at least 12 characters. For example, in PowerShell, read the password without displaying it:

```powershell
$securePassword = Read-Host 'Initial admin password' -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
  [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer) | npm run bootstrap-admin --workspace @leetkob/api -- admin@example.test 'Admin'
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
}
```

Start the API and run `npm run dev --workspace @leetkob/web` for the web app. The Vite development server proxies `/v1` to the local API. Sign in as the admin, create a class and assign a TA; the TA can add students and create labs with statements, constraints and test cases. A new account needs an initial password; assigning an existing account never changes its password. Students see their own submissions, polled every two seconds. Keep the API and web app behind HTTPS outside local development.

### TA review queue

The TA's Review page lists violations, `unsure` verdicts and a sample of the passes, with their evidence; All submissions shows the other verdicts too. A TA explicitly chooses pass or violation; a violation requires matching source lines. Changes retain a history, and the deduction is always read from the lab's constraint. Students cannot access this queue and never see a proposal, only the TA's decisions after Publish (Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08). Only the latest submission per student and lab appears (Theo FAQ-02: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02). A TA publishes a lab once no queued verdict lacks a decision and nothing is still being judged or checked; Publish closes the lab (decisions.md D18, D26).

The judge worker stores the overall and per-test verdicts. For an Accepted submission the check worker runs the checker and stores its verdicts through `PostgresReviewQueue.storeProposals` from `@leetkob/db`, which accepts them only after `AC`, validates the evidence against the stored source and deduplicates by submission and constraint. The student sees only their own overall and per-test verdicts, never the test input or expected output.

## Layout

npm workspaces (decisions.md, D2):

| Folder               | What it is                                                                |
| -------------------- | ------------------------------------------------------------------------- |
| `packages/shared`    | Code shared by the API and the worker                                     |
| `packages/db`        | Drizzle schema, migrations, seed, data layer                              |
| `packages/checker`   | Constraint checker: tokenizer, hard rules, `check()`, the checker command |
| `packages/judge`     | Compiles and runs a submission in the Docker sandbox                      |
| `packages/telemetry` | Logs, metrics and traces (D22)                                            |
| `apps/api`           | NestJS HTTP API (added in PA#2)                                           |
| `apps/worker`        | Judge and constraint checker (added in PA#3)                              |
| `apps/web`           | React app (added in PA#3)                                                 |
| `tests/harness`      | Tests of the harness itself (added in PA#3)                               |
| `tests/contract`     | The HTTP contract, tested against the API                                 |
| `eval/dev`           | The lecturer's dev set, byte for byte                                     |
| `eval/own`           | Our own eval cases, same layout                                           |
| `sandbox`            | The judge's image and the attack submissions                              |
| `checker`            | Dockerfile of the checker command                                         |
| `deploy`             | Compose file, Caddy, `up.sh`, dashboard and alert rules                   |
| `load`               | The load test and its result                                              |

`eval/dev` is [fithcmus/awad-leetkob-eval](https://github.com/fithcmus/awad-leetkob-eval) at commit `552c811`, unchanged: `eval/dev.sha256` lists the SHA-256 of every published file, and `tests/harness/src/dev-set.test.ts` fails if a file is changed, added or missing. Lint and Prettier skip it. Score a prediction file with `node eval/dev/eval.mjs --data eval/dev --predictions <file.jsonl>`.

A new workspace must have a `typecheck` script (`npm run typecheck` fails without one) and its own tests.

## Run the checker

The checker reads a folder with the dev set's layout (`problems/<id>/statement.md`, `problems/<id>/constraints.json`, `solutions/<id>/*.cpp`; nothing else) and writes one prediction line per (solution, constraint) for `eval.mjs` (decisions.md D20). Ban lists are decided by the hard rules (D13). With `MODEL_OFF=1` every semantic constraint is `unsure`, and no model client is created and no connection is opened; without it, one Gemini call per semantic constraint decides it, and a second one when the first answers `violation` (D24; a call is up to 3 HTTP requests: 429 and 503 are retried twice).

```bash
MODEL_OFF=1 npm run checker -- --data eval/dev --out predictions.jsonl
node eval/dev/eval.mjs --data eval/dev --predictions predictions.jsonl     # exit 0 or 1, never 2
```

The same command in a container, with no network (the image needs no `npm install`: Node 24 runs the TypeScript sources):

```bash
docker build -f checker/Dockerfile -t leetkob-checker packages/checker
mkdir -p out
docker run --rm --network none -e MODEL_OFF=1 --user "$(id -u):$(id -g)"   -v "$PWD/eval/dev:/data:ro" -v "$PWD/out:/out" leetkob-checker --data /data --out /out/predictions.jsonl
```

With the model on, the command needs `GEMINI_API_KEY` in the environment (it exits 2 without it, and it reads no file for it). `GEMINI_MODEL` is optional; the default is the model of decisions.md D8. `--calls` writes the call log, one JSONL line per call:

```bash
npm run checker -- --data eval/dev --out predictions.jsonl --calls calls.jsonl
```

### The real runs and what one lab costs

Two runs with the real model are committed, each with its predictions, the `eval.mjs` report and a call log (Google's request ids, tokens, time; the second also has the prompt sent and the cost of each call). Neither meets all three thresholds; their READMEs say why. The runs use different models and prompts, so they are not a before-and-after.

| Run                                                                                        | Dev set: wrongful / recall / unsure | Own cases              |
| ------------------------------------------------------------------------------------------ | ----------------------------------- | ---------------------- |
| [`2026-11-23-gemini-3.1-flash-lite`](eval/runs/2026-11-23-gemini-3.1-flash-lite/README.md) | 2 / 86.5% / 5.9%                    | not run                |
| [`2026-11-25-gemini-3.5-flash-lite`](eval/runs/2026-11-25-gemini-3.5-flash-lite/README.md) | 2 / 91.9% / 2.9%                    | 0 / 100% / 0% (passes) |

Cost of one lab, with the arithmetic, from the second run (`gemini-3.5-flash-lite`, 790 input and 122 output tokens per answered call, list price $0.30 and $2.50 per 1M tokens, read on Google's pricing page on 2026-11-25): one call is 790 × 300 + 122 × 2500 = 542,000 nano-USD. A lab of 80 Accepted submissions with 2 semantic constraints is 160 calls, 160 × 542,000 = 86,720,000 nano-USD = **$0.0867 at the paid price, $0 on the free tier we use** (both prices "Free of charge" there). At one call every 4.5 s (under 15 per minute) that is about 12 minutes (this was before D24: now each violation adds one call), and 160 calls are under the free tier's 500 per day (at most 480 requests if every call is retried twice).

## Model, spending and secrets

- The constraint checker uses Gemini Flash-Lite on the **free tier**, with a key created on a Google project that has **no billing account attached**, so the key cannot be charged: the spending limit is 0 (decisions.md D8). The key is only in env files that git ignores and in a GitHub Actions secret; no key exists in this repository or its history.
- From PA#3 our own limits are enforced in code: a request rate below the free-tier limit (the checker command waits its turn), and a maximum number of model calls per lab and per 24 hours, with an optional lower one for a single lab (D28); the maximums are in the worker (PR #25), not in the command. Over any of them, the remaining pairs become `unsure`. Theo FAQ-09: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09
- Only the lab statement, its constraints, and the code with comments, names and student IDs removed leave our system. On the free tier Google's reviewers may read API input and output ([Gemini API terms](https://aistudio.google.com/docs/terms)), so nothing identifying is sent.
- Keys live only in env files that git ignores (`.env` locally, `deploy/.env` on the VM) and in the GitHub Actions secret that CI uses. [`.env.example`](.env.example) lists the variables a local setup needs, with no values. The judge sandbox never gets a key.
- Model: `gemini-3.5-flash-lite` (it replaced `gemini-3.1-flash-lite`, which answered HTTP 503 to every call we made from 2026-11-23 23:32 until at least 2026-11-25 00:25; `GEMINI_MODEL` switches back). Free-tier limits of our development project, read in AI Studio on 2026-11-23: 15 requests per minute, 250,000 tokens per minute, 500 requests per day, per project (decisions.md D8). The checker keeps its request rate below 15 per minute. A dev-set run sends 47 pairs to the model (the other 55 are decided by the hard rules); since D24 a violation is asked twice, and the CI run of 2026-12-31 made 69 calls.
