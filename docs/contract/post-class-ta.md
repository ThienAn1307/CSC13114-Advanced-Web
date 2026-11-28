# `POST /v1/classes/{classId}/tas`: missing class

Only an administrator may assign a TA. When an administrator supplies a valid
class UUID that does not exist, the endpoint returns `404` with
`application/problem+json` and problem type
`https://leetkob.example/problems/class-not-found`, title `Class not found`.
Requests by other roles retain their existing `403 forbidden-role` response.
