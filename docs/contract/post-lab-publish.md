# `POST /v1/labs/{labId}/publish`: contract, version 1

LeeTKOB, CSC13114 PA#4. A TA publishes a lab. From then on the lab takes no new submission and students read their result ([get-lab-result.md](get-lab-result.md)). Authentication, conventions and problem details follow [post-lab-submissions.md](post-lab-submissions.md), sections 1 and 2. This file adds two problem types and one extension member. Theo FAQ-08: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-08

## 1. Who may call it

- **Role:** `ta` only. A `student` or `admin` token gets `403 forbidden-role` for any `labId`.
- **Ownership:** the TA must be a member of the class that owns the lab. An unknown lab, a `labId` that is not a UUID and a lab of another class all get the same `404 lab-not-found`.
- There is no request body.

## 2. Order of checks

1. The token is missing or invalid: `401 unauthenticated`.
2. The role is not `ta`: `403 forbidden-role`.
3. No lab with that id in a class the TA belongs to: `404 lab-not-found`.
4. The server locks the lab row. If `published_at` is set, the answer is `200` with the first `publishedAt` and the current counts: an appeal accepted after Publish lowers `deductedConstraints`. Nothing is written, so a retry is safe.
5. If any of `pending.unreviewed` and `pending.pipeline` (section 3) is above 0: `409 publish-blocked`.
6. Otherwise the server sets `published_at` to the time it does so, and answers `200`.

## 3. Pending work

Counts cover the **latest submission of each student** in the lab, the one that counts (post-lab-submissions.md, section 4.6).

```json
{
  "type": "https://leetkob.example/problems/publish-blocked",
  "title": "Publish blocked",
  "status": 409,
  "detail": "12 verdicts have no TA decision.",
  "pending": { "unreviewed": 12, "pipeline": 0, "judgeFailed": 1, "sampleAdded": true }
}
```

| Member        | Type    | Meaning                                                                                                                                       | Blocks |
| ------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `unreviewed`  | integer | queued verdicts with no TA decision: every `violation`, every `unsure` whatever its cause, and every sampled `pass`                           | yes    |
| `pipeline`    | integer | submissions still `queued` or `judging`, or whose check job is `queued` or `checking`                                                         | yes    |
| `judgeFailed` | integer | submissions whose judge status is `failed`. Informational                                                                                     | no     |
| `sampleAdded` | boolean | `true` when this call had to add passes to the sample, so the TA has more to review. The sample is the server's, never the client's to choose | no     |

- **Sample:** `ceil(10% of the passes)` of those submissions, drawn by the server. A pass drawn once stays in the sample; a call adds passes only to reach that number. A `409` may therefore write the sample; it writes nothing else.
- A failed check job gives `unsure` verdicts with cause `check-error`; the TA decides them like any other.
- `pending` is an extension member. Clients ignore members they do not know (post-lab-submissions.md, section 1), so a client that does not read it still sees the status and `type`.

## 4. Success

`200 application/json`:

```json
{
  "labId": "0b7f3c1e-5a2d-4e8b-9c41-2f6d8a1b3e70",
  "publishedAt": "2026-12-01T16:00:00.000Z",
  "decisions": 41,
  "deductedConstraints": 6
}
```

| Field                 | Type                 | Meaning                                                                                                           |
| --------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `labId`               | string, UUID         | the lab from the path                                                                                             |
| `publishedAt`         | string, ISO 8601 UTC | when the lab was published; the same value on every later call                                                    |
| `decisions`           | integer              | TA decisions on the verdicts of those submissions, in the queue or not ([get-lab-reviews.md](get-lab-reviews.md)) |
| `deductedConstraints` | integer              | decisions that are `violation`; each is one deduction for one student                                             |

## 5. Problem types

| Slug              | Status | Title           | When                                                                                                                         | The client                                                                       |
| ----------------- | ------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `publish-blocked` | 409    | Publish blocked | section 2, step 5; the body has `pending`                                                                                    | reviews what is left, then calls again                                           |
| `lab-published`   | 409    | Lab published   | a TA changes a decision (`POST /v1/classes/{classId}/reviews/{proposalId}/decision`) on a verdict of a lab that is published | does not retry; after Publish a decision changes only through an accepted appeal |

Every other error is in post-lab-submissions.md, section 2. Neither type appears in a v1 response before this endpoint exists, so adding them follows section 5 of that file.
