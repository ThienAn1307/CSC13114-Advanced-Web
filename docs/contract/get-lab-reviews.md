# `GET /v1/labs/{labId}/reviews`: contract, version 1

A TA opens every counted submission of a lab, not only those in the review queue, and may change any verdict before Publish. Authentication, conventions and problem details follow [post-lab-submissions.md](post-lab-submissions.md), sections 1 and 2. Theo FAQ-10: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-10

- **Role:** `ta` only. A `student` or `admin` token gets `403 forbidden-role` for any `labId`.
- **Ownership:** the TA must be a member of the class that owns the lab. An unknown lab, a `labId` that is not a UUID and a lab of another class all get the same `404 lab-not-found`.
- **Success:** `200 application/json`, before and after Publish.

```json
{
  "labId": "0b7f3c1e-5a2d-4e8b-9c41-2f6d8a1b3e70",
  "publishedAt": null,
  "submissions": [
    {
      "submissionId": "506ef5d2-392a-41b5-9155-9bbf45fd0ab4",
      "studentId": "9d0c4b1a-7f52-4c1e-8a36-5b2e7d904c11",
      "studentName": "Student A",
      "receivedAt": "2026-12-01T15:00:00.000Z",
      "status": "AC",
      "source": "int main() {}\n",
      "verdicts": [
        {
          "id": "c1a5e0b7-2d63-4f8e-9b14-6e3f7a8d2c50",
          "constraintId": "3f1c8e52-9a47-4d0b-b6e1-7c2a5d9e4f10",
          "constraint": "Do not use `std::sort`.",
          "deduction": 0.5,
          "verdict": "pass",
          "evidence": [],
          "reason": null,
          "decidedBy": "hard-rule",
          "unsureCause": null,
          "queued": false,
          "decision": null,
          "reviewEvidence": null,
          "history": []
        }
      ]
    }
  ]
}
```

| Field         | Type                         | Meaning                                                                                                                                            |
| ------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publishedAt` | string, ISO 8601 UTC or null | when the lab was published; null before. After it, decisions are final                                                                             |
| `submissions` | array                        | the latest submission of each student, the one that counts, whatever its status; by student name. A student without a submission is not listed     |
| `status`      | string                       | the judge's result (`AC`, `WA`, `CE`, `RE`, `MLE`, `TLE`), or `queued`, `judging` or `failed` when there is none                                   |
| `verdicts`    | array                        | one per constraint, in lab order; `[]` when the submission was not checked, because it is not Accepted or its check has not finished               |
| `deduction`   | number                       | points the constraint takes away when it is violated                                                                                               |
| `queued`      | boolean                      | `true` for a verdict of the review queue: a `violation`, an `unsure`, or a `pass` the server drew. Only these hold back Publish without a decision |
| `decision`    | `pass`, `violation` or null  | the TA's current decision                                                                                                                          |
| `history`     | array                        | every decision, oldest first: `{ reviewerId, previousDecision, decision, reason, evidence, recordedAt }`                                           |

The other fields of a verdict are the checker's proposal (`verdict`, `evidence`, `reason`, `decidedBy`, `unsureCause`) and the lines the TA confirmed (`reviewEvidence`). Only a TA reads them; the student reads [get-lab-result.md](get-lab-result.md).

## Changing a verdict

`POST /v1/classes/{classId}/reviews/{proposalId}/decision` takes the `id` of any verdict above, `queued` or not. Before this version it answered `404 lab-not-found` for a verdict outside the queue. Its rules are the same for both:

- A `violation` needs at least one line of evidence that matches the source, else `422 validation-failed`. Theo FAQ-09: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09
- A verdict of a superseded submission or of another class gets `404 lab-not-found`.
- After Publish: `409 lab-published` ([post-lab-publish.md](post-lab-publish.md), section 5).
- Every decision is recorded: who, when, the decision before and the new one. On a verdict without a decision before, the old one is the proposal's `verdict`, and `previousDecision` is null.
