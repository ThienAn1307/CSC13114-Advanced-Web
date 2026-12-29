# `GET /v1/labs/{labId}/result`: contract, version 3

Version 3 adds `reason` to each constraint: FAQ-08 lets the student see the reason of a deduction, and version 2 left it out. Nothing else changes. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08

Version 2 adds the mark, judge status, counted submission and per-constraint appeal so a student can check the published mark and identify a deduction to appeal. Existing names, units and the `/v1` route stay unchanged. Unlike v1, ordinary passes are not listed: students see deductions, not routine passes. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08

A student reads the TA's decisions on their own work in a published lab. Authentication, conventions and problem details follow [post-lab-submissions.md](post-lab-submissions.md), sections 1 and 2. The lab is published by [post-lab-publish.md](post-lab-publish.md).

- **Role:** `student` only. Another role gets `403 forbidden-role` for any `labId`.
- **Own result only:** the result is that of the caller's latest submission in the lab received at or before Publish. There is no way to name another student.
- **Before Publish:** the answer is the same `404 lab-not-found` as for an unknown lab, a `labId` that is not a UUID or a lab of a class the student is not in. The response does not say that a lab exists but is not published.
- **After Publish:** `200 application/json`.

```json
{
  "labId": "0b7f3c1e-5a2d-4e8b-9c41-2f6d8a1b3e70",
  "publishedAt": "2026-12-01T16:00:00.000Z",
  "submissionId": "506ef5d2-392a-41b5-9155-9bbf45fd0ab4",
  "judgeStatus": "AC",
  "mark": 950,
  "constraints": [
    {
      "constraintId": "3f1c8e52-9a47-4d0b-b6e1-7c2a5d9e4f10",
      "text": "Do not use `std::sort`.",
      "decision": "violation",
      "evidence": [{ "line": 12, "text": "std::sort(v.begin(), v.end());" }],
      "reason": "Line 12 calls std::sort instead of your own sort.",
      "deduction": 50,
      "appeal": null
    }
  ]
}
```

| Field          | Type                      | Meaning                                                                                                          |
| -------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `publishedAt`  | string, ISO 8601 UTC      | when the TA published the lab                                                                                    |
| `constraintId` | string, UUID              | the lab's constraint                                                                                             |
| `text`         | string                    | the constraint as the TA wrote it                                                                                |
| `decision`     | `"pass"` or `"violation"` | the current TA decision; corrections after Publish go through an appeal                                          |
| `evidence`     | array of `{ line, text }` | the lines the TA confirmed (`review_evidence`); `[]` when there are none                                         |
| `reason`       | string or null            | why the TA decided `violation`, in the words the TA saved; null when none was saved                              |
| `deduction`    | integer                   | hundredths of a point (50 is 0.50), the deduction the TA set for the constraint; only for `violation`, else `0`  |
| `submissionId` | UUID or null              | latest at or before Publish, breaking equal arrival times by the greater UUID                                    |
| `judgeStatus`  | string or null            | judge result (`AC`, `WA`, `CE`, `RE`, `MLE`, `TLE`), or `failed` if judging failed                               |
| `mark`         | integer                   | hundredths of a point, from 0 through 1000; calculated by the server                                             |
| `appeal`       | object or null            | per constraint: `{ appealId, status, reason, decisionReason, previousMark, newMark }` when filed, otherwise null |

For an enrolled student without a submission, return 200 with null `submissionId` and `judgeStatus`, zero `mark`, and empty `constraints`. A submission that is not Accepted has mark 0. Theo FAQ-04: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-04

For Accepted, mark is 10 minus each violated constraint once, never below 0. Subtract each `deduction` from 1000 in hundredths, not once per evidence line. Theo FAQ-11: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-11

Only deductions and corrections with an appeal are listed in lab constraint order. A successful appeal keeps the constraint visible with `decision: "pass"` and zero deduction. The appeal contains its UUID, status (`pending`, `accepted`, or `rejected`), the student's reason and the TA's decision reason (null when pending), and the prior and corrected marks in hundredths of a point. Both marks are null until an appeal is accepted. Theo FAQ-13: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-13

`reason` is the one saved with the latest `violation` decision, so it stays the same after an accepted appeal, whose own reason is in `appeal.decisionReason`. The TA sends it as the optional `reason` of `POST /v1/classes/{classId}/reviews/{proposalId}/decision`: a string of 1 to 1000 UTF-16 code units after the white space around it is removed, which is also how it is stored, else `422 validation-failed` with the pointer `/reason`. A decision saved without one, like every decision before version 3, gives `null`.

The response never carries the model's or the hard rule's verdict, the reason of that proposal, who proposed it or the cause of an `unsure`. The web app offers the reason of a proposed violation as a draft; it reaches the student only when a TA saves it with a decision. Only the TA's decision reaches the student. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
