# `GET /v1/version`: contract, version 1

Anyone can ask which commit the running API was started from, to check that a deployment serves the release it should (PA#5, criterion 1). Conventions follow [post-lab-submissions.md](post-lab-submissions.md), section 1.

- **No authentication:** the request needs no token. A token, valid or not, is ignored.
- **Always `200 application/json`**, with `Cache-Control: no-store`, so a proxy or browser never shows the commit of an earlier release.

```json
{
  "commit": "26f1ac6f545c94a0c9183948f0b8ab6b5c3af5db",
  "startedAt": "2026-12-16T02:00:00.000Z"
}
```

| Field       | Type                                        | Meaning                                                                                                                                                                                                               |
| ----------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commit`    | 40 lowercase hex characters, or `"unknown"` | the commit in `GIT_SHA` when the API started (`deploy/up.sh` sets it from `git rev-parse HEAD`), in lowercase. `"unknown"` when `GIT_SHA` is missing, blank or not 40 hex characters; the value given is never echoed |
| `startedAt` | string, ISO 8601 UTC with `Z`, milliseconds | when the API process started; the same on every call until the API restarts                                                                                                                                           |

To compare with a tag, use the commit the tag points at: `git rev-parse pa5^{commit}`.
