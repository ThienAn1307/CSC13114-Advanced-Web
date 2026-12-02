# `GET /v1/labs/{labId}/result`: contract, version 1

A student reads the TA's decisions on their own work in a published lab. Authentication, conventions and problem details follow [post-lab-submissions.md](post-lab-submissions.md), sections 1 and 2. The lab is published by [post-lab-publish.md](post-lab-publish.md).

- **Role:** `student` only. Another role gets `403 forbidden-role` for any `labId`.
- **Own result only:** the result is that of the caller's latest submission in the lab. There is no way to name another student.
- **Before Publish:** the answer is the same `404 lab-not-found` as for an unknown lab, a `labId` that is not a UUID or a lab of a class the student is not in. The response does not say that a lab exists but is not published.
- **After Publish:** `200 application/json`.

```json
{
  "labId": "0b7f3c1e-5a2d-4e8b-9c41-2f6d8a1b3e70",
  "publishedAt": "2026-12-01T16:00:00.000Z",
  "constraints": [
    {
      "constraintId": "3f1c8e52-9a47-4d0b-b6e1-7c2a5d9e4f10",
      "text": "Do not use `std::sort`.",
      "decision": "violation",
      "evidence": [{ "line": 12, "text": "std::sort(v.begin(), v.end());" }],
      "deduction": 50
    }
  ]
}
```

| Field          | Type                      | Meaning                                                                                                         |
| -------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `publishedAt`  | string, ISO 8601 UTC      | when the TA published the lab                                                                                   |
| `constraintId` | string, UUID              | the lab's constraint                                                                                            |
| `text`         | string                    | the constraint as the TA wrote it                                                                               |
| `decision`     | `"pass"` or `"violation"` | the TA's decision, final after Publish                                                                          |
| `evidence`     | array of `{ line, text }` | the lines the TA confirmed (`review_evidence`); `[]` when there are none                                        |
| `deduction`    | integer                   | hundredths of a point (50 is 0.50), the deduction the TA set for the constraint; only for `violation`, else `0` |

The response never carries the model's or the hard rule's verdict, its reason, who proposed it or the cause of an `unsure`. Only the TA's decision reaches the student. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08
