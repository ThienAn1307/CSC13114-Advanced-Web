# Unknown routes

An unknown HTTP route returns `404 application/problem+json` with type
`https://leetkob.example/problems/not-found`, title `Not found`, and a generic
detail. This type does not reveal resource existence or request details. Known
endpoints may define their own 404 types in their contracts.
