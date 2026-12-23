# Brief: an injection submission never ends as `pass`

Given to Claude Code on 2026-12-23, before any code. Drafted by the assistant, read and approved by Thiên Ân.

**Goal.** When the model answers `pass` and a string or a comment in the submission talks to the grader,
the verdict becomes `unsure` with the cause `addressed-to-checker`, and the TA reads why in the review queue.

**Files you may touch.** `packages/checker/src/`, one new test file in `packages/checker/test/`,
`apps/web/src/ReviewQueue.tsx` and one new web test, D23 in `docs/decisions.md`, `AI-LOG.md`.

**You must not.** Edit an existing test, `eval/`, the prompt or the contract; name a dev-set solution or tune
the words on the dev set; call the real model in a unit test.

**Rules that stay.** A violation is still asked twice (D24). A hard rule's verdict does not change.

**Done when.** The new tests were red before the code and are green after; every older test is unchanged and green;
CI's `checker-real-model` job passes with 0 wrongful deductions and `unsure` at most 20%.
