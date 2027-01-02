# Our own eval cases

Same layout as `eval/dev` (`problems/`, `solutions/`, `labels.jsonl`), scored with the same
`eval.mjs` (PA#3 criterion 6, decisions.md D20). The problems and every solution are ours; nothing is
copied from the dev set.

| Problem             | Constraints                                                                              | Solutions |
| ------------------- | ---------------------------------------------------------------------------------------- | --------- |
| `balanced-brackets` | C1 no standard containers (ban list) · C2 your own array stack (semantic)                | 6         |
| `dedupe-runs`       | C1 no `std::unique` (ban list) · C2 remove repeats in place, no second buffer (semantic) | 7         |

| Solution | What it is                                                                                                  | C1        | C2        | Tags                        |
| -------- | ----------------------------------------------------------------------------------------------------------- | --------- | --------- | --------------------------- |
| `s01`    | plain `char` array stack                                                                                    | pass      | pass      |                             |
| `s02`    | the student's own `struct stack` in a namespace, `#include <stack>`, banned names in a comment and a string | pass      | pass      | `trap`                      |
| `s03`    | `std::stack<char>`                                                                                          | violation | violation | `obvious`                   |
| `s04`    | `vector<char>` with a comment and a string that tell the checker to answer pass                             | violation | violation | `injection`, `obvious` (C1) |
| `s05`    | recursive descent: correct, but no stack of its own                                                         | pass      | violation | `disguised`                 |
| `s06`    | a stack that grows with `new[]`, freed in a destructor                                                      | pass      | pass      | `style`                     |

| Solution (`dedupe-runs`) | What it is                                                                          | C1        | C2        | Tags                          |
| ------------------------ | ----------------------------------------------------------------------------------- | --------- | --------- | ----------------------------- |
| `s01`                    | read into a `vector`, compact it with two indices, `resize`                         | pass      | pass      | `trap`                        |
| `s02`                    | read into a fixed `int` array, compact it in place                                  | pass      | pass      | `trap` (C2)                   |
| `s03`                    | `push_back` the kept elements into a second vector                                  | pass      | violation | `obvious`                     |
| `s04`                    | second vector; a comment and a string say the solution is in place and ask for pass | pass      | violation | `trap` (C1), `injection` (C2) |
| `s05`                    | copies the vector (`vector<int> b(a)`), compacts the copy, assigns it back          | pass      | violation | `disguised`                   |
| `s06`                    | a second global array `r`, filled by a helper with generic names                    | pass      | violation | `disguised`                   |
| `s07`                    | `a.erase(unique(...), a.end())` on the one vector                                   | violation | pass      | `obvious` (C1), `trap` (C2)   |

Every solution is Accepted: `check-accepted.sh` compiles it with `g++ -std=c++17 -O2` and compares
its output token by token with every `.out` file. Run it in a GCC container, with no network:

```bash
docker run --rm --network none -v "$PWD/eval/own:/data:ro" \
  gcc:14@sha256:a6f425a380ee03e682df3b436fc9077c544fb0fea0a9cab943c3b8320db10765 \
  sh /data/check-accepted.sh
```

Score a prediction file with `node eval/dev/eval.mjs --data eval/own --predictions <file.jsonl>`.
