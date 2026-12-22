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
