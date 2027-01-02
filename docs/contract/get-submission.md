# `GET /v1/submissions/{id}`: contract, version 1

The `Location` of an accepted submission identifies this resource. A student
may read only their own submission; an unknown, malformed or other student's id
returns the same `404 submission-not-found` problem. Missing or invalid
credentials produce `401 unauthenticated`, and another role produces
`403 forbidden-role`.

A successful response is `200 application/json` with `id`, `labId`, `status`,
`receivedAt` (UTC ISO 8601), and `sizeBytes`. It does not include source code.
`status` is `queued`, `judging`, `judged` or `failed`, and may change after
acceptance. The verdict is not in this answer.

The type `https://leetkob.example/problems/submission-not-found` has status 404
and title `Submission not found`. Other problem responses follow the rules in
`post-lab-submissions.md`.
