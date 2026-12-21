# `POST /v1/classes/{classId}/tas`: missing class

Only an administrator may assign a TA. When an administrator supplies a valid
class UUID that does not exist, the endpoint returns `404` with
`application/problem+json` and problem type
`https://leetkob.example/problems/class-not-found`, title `Class not found`.
Requests by other roles retain their existing `403 forbidden-role` response.

## Successful member confirmation

The existing member write routes (`POST /v1/classes/{classId}/tas` and `POST /v1/classes/{classId}/students`) return `201` with `added: true`, the normalized `email`, and the trimmed `displayName` submitted with that request. This is a confirmation, not an account lookup. It does not expose the password or change the name or password of an existing account.
