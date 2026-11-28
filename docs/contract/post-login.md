# `POST /v1/auth/login`: contract, version 1

This endpoint exchanges an email and password for a bearer token. It is public and
accepts a UTF-8 JSON object with string fields `email` and `password`. Email is
trimmed and compared case-insensitively. A successful response is `200` with
`{"accessToken":"<JWT>"}` and `Cache-Control: no-store`. The token follows the
authentication rules in `post-lab-submissions.md`.

Incorrect or missing credentials produce `401 unauthenticated` with the same
response whether or not an account exists. Errors use RFC 9457 problem details
as described in `post-lab-submissions.md`.

To limit password guessing and resource use, each server process permits up to
five failed or concurrently pending attempts in a 15-minute window for each
normalized email and 100 independently for each network peer IP. The higher IP limit reduces collateral lockouts for shared networks while bounding password-verification work. A successful
attempt does not count as a failure; it does not erase previous failures. The
peer is the connecting socket address, not an untrusted forwarding header.
Deployments behind a proxy must arrange an appropriate trusted client-IP
boundary; otherwise all clients behind the proxy share its limit. Counters are
local to one process and reset on restart, so multi-instance deployments need
an additional shared limit at the trusted edge.

When either limit is reached, or the bounded limiter cannot safely admit a new
key, the response is `429` with `Cache-Control: no-store` and a problem object:

```json
{
  "type": "https://leetkob.example/problems/login-rate-limited",
  "title": "Too many login attempts",
  "status": 429,
  "detail": "Too many login attempts. Try again later."
}
```

Clients should retry later. This limit applies equally to existing and missing
accounts, and rejected attempts do not perform password verification.
