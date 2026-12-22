# Appeals: contract, version 1

Authentication and problem bodies follow [the submission contract](post-lab-submissions.md), sections 1 and 2. A request identifies the actor by bearer token, never a field in the body. IDs are UUIDs. Times are UTC ISO 8601. All marks and deductions below are integers in hundredths of a point.

| Route                                  | Role    | JSON body                                        | Success                   |
| -------------------------------------- | ------- | ------------------------------------------------ | ------------------------- |
| `POST /v1/appeals`                     | student | `{ submissionId, constraintId, reason }`         | 201, pending appeal       |
| `GET /v1/classes/{classId}/appeals`    | ta      | none                                             | 200, `{ appeals: [...] }` |
| `POST /v1/appeals/{appealId}/decision` | ta      | `{ decision: "accepted" or "rejected", reason }` | 200, decided appeal       |
| `POST /v1/appeals/{appealId}/reopen`   | ta      | `{ reason }`                                     | 200, pending appeal       |

An appeal has `appealId`, `status` (pending, rejected or accepted), `reason` (the student's explanation), `decisionReason` (the TA's reason, null while pending), `previousMark` and `newMark` (the marks before and after acceptance, otherwise null). These fields also belong to the appeal on the [published result](get-lab-result.md), even after the decision changes to pass. Neither the proposing model's reason nor its verdict is a TA decision.

List rows add `submissionId`, `constraintId`, `studentName`, `labId`, `labTitle`, `constraintText`, `deduction` (original constraint amount), `decision` (current TA decision), `evidence` (TA-confirmed line/text pairs) and `createdAt`. Pending first, then others; within each group, oldest first with appeal ID as tie-breaker.

Each list row also has `history`: every TA action on the appeal, oldest first, `[]` before the first one. An entry is `{ action, taName, reason, recordedAt }`, with `action` one of `accepted`, `rejected` or `reopened`. It keeps who decided, when and why after a reopen has cleared `decisionReason`. Only this TA list has it: a student sees the current decision and its reason on the [published result](get-lab-result.md), not which TA made it.

## First failed check wins

Use the existing JSON parser and media-type rules. For a parsed request, check token, role, body, scope, then state. A reason is an explanation in the caller's words; no mechanical sentence or punctuation test. A refused request changes nothing. Each error below is `application/problem+json`, with a type under `https://leetkob.example/problems/`.

| Status | Type                   | Condition                                                                                                             |
| ------ | ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`      | missing or invalid token                                                                                              |
| 403    | `forbidden-role`       | wrong role for this route                                                                                             |
| 422    | `validation-failed`    | malformed fields: non-object body, invalid body UUIDs or decision, or invalid field types                             |
| 400    | `validation-failed`    | missing, empty or whitespace-only reason on an appeal POST; this exception does not change the status on other routes |
| 404    | `submission-not-found` | unknown or another student's submission (identical response bytes)                                                    |
| 409    | `lab-not-published`    | filing before Publish                                                                                                 |
| 409    | `not-a-deduction`      | not a TA-confirmed violation on the counted submission                                                                |
| 409    | `appeal-exists`        | this deduction already has an appeal                                                                                  |
| 409    | `appeal-window-closed` | filing at or after Publish + 7 × 24 hours                                                                             |
| 404    | `class-not-found`      | listing an invalid, unknown or inaccessible class                                                                     |
| 404    | `appeal-not-found`     | invalid, unknown or other-class appeal ID                                                                             |
| 409    | `appeal-decided`       | deciding anything but a pending appeal                                                                                |
| 409    | `appeal-not-rejected`  | reopening anything but a rejected appeal                                                                              |

Filing checks ownership → Publish → deduction → duplicate → window, in that order. The last submission by (received time, ID) counts. Duplicate filings, including races, never create another row. The seven-day window applies to filing, not to a TA's response or correction. Students cannot reopen. Rejection leaves the mark unchanged and shows the TA's explanation. Reopening records the reason without erasing the rejection. Acceptance changes the proposal to pass and records the revision, actor, time, reason and mark change atomically. Concurrent decisions cannot both succeed. The [ordinary decision route](post-lab-publish.md) still returns `409 lab-published` after Publish.

Theo FAQ-02: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-02
Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
Theo FAQ-11: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11
Theo FAQ-12: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12
Theo FAQ-13: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13
Theo FAQ-14: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-14
