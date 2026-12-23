# The six steps of PA#5 criterion 2, on the public URL

Run on 2026-12-23 at 06:35Z against https://leetkob-team.koreacentral.cloudapp.azure.com at `fd0c5b0`, by a script that sends the same requests as the web app, with the accounts of `ACCESS.md`. The real model was on. The script checks each status, problem type and mark, and exits with 1 when one is wrong.

What to look at:

- **Step 2:** both statuses go `queued`, `judging`, `judged`. The early appeal is `409 lab-not-published`.
- **Step 3:** Publish is refused (`409 publish-blocked`) while a verdict has no TA decision. One of the model's verdicts came back `unsure`, cause `evidence-mismatch`: the line it quoted was not the line it was sent, so the guardrail did not accept it and the TA decided.
- **Step 5:** the student reads the reason of the rejection; after the TA reopens and accepts, the mark goes from 9.50 to 10.00 (`950` to `1000` in hundredths), and the TA's record keeps who, when and why for all three actions.
- **Step 6:** `404 submission-not-found`.
- **Also tried:** a TA of another class (404) and a student (403) cannot reach the review queue or Publish.

```text
2026-12-23T06:35:22.532Z (+1.0s) logged in: ta, student-1, student-2, ta-other-class
2026-12-23T06:35:22.705Z (+1.2s) PASS step 1 TA creates lab -> 201 application/json
2026-12-23T06:35:23.193Z (+1.7s) lab 88b1fb15-79a9-4f26-936b-7a7f6c7dca86 constraints 54cebc1a-4ff0-4723-ad45-09bffe208f64 d967277d-c120-4a47-822a-a3409da7843e
2026-12-23T06:35:23.375Z (+1.9s) PASS step 2 student 1 submits -> 202 application/json
2026-12-23T06:35:23.375Z (+1.9s) PASS step 2 student 2 submits -> 202 application/json
2026-12-23T06:35:23.375Z (+1.9s) submission ids: student-1 b38bb9a7-e90a-4287-a522-f14dc7f8a74c student-2 2b53cd85-333d-41e5-b9f2-4ceb3ac04377
2026-12-23T06:35:23.451Z (+1.9s) student-1 status queued
2026-12-23T06:35:23.692Z (+2.2s) student-2 status queued
2026-12-23T06:35:24.536Z (+3.0s) student-1 status judging
2026-12-23T06:35:24.773Z (+3.3s) student-2 status judging
2026-12-23T06:35:28.837Z (+7.3s) student-1 status judged
2026-12-23T06:35:29.099Z (+7.6s) student-2 status judged
2026-12-23T06:35:29.099Z (+7.6s) status sequence student-1: queued -> judging -> judged | student-2: queued -> judging -> judged
2026-12-23T06:35:29.339Z (+7.8s) PASS step 2 early appeal (student 2, before Publish) -> 409 lab-not-published application/problem+json
2026-12-23T06:35:29.409Z (+7.9s) PASS T1 other-class TA reads the review queue -> 404 lab-not-found application/problem+json
2026-12-23T06:35:29.481Z (+8.0s) PASS H3 other-class TA publishes -> 404 lab-not-found application/problem+json
2026-12-23T06:35:29.573Z (+8.1s) PASS H3 student publishes -> 403 forbidden-role application/problem+json
2026-12-23T06:35:36.599Z (+15.1s) queue student-1 model pass model  evidence [5]
2026-12-23T06:35:36.599Z (+15.1s) queue student-2 hard violation hard-rule  evidence [6]
2026-12-23T06:35:36.599Z (+15.1s) queue student-2 model unsure guardrail evidence-mismatch evidence []
2026-12-23T06:35:36.871Z (+15.4s) PASS H2 publish with an unreviewed verdict -> 409 publish-blocked application/problem+json
2026-12-23T06:35:37.020Z (+15.5s) PASS step 3 decide model for student-1 as pass -> 200 application/json
2026-12-23T06:35:37.123Z (+15.6s) PASS step 3 decide hard for student-2 as violation -> 200 application/json
2026-12-23T06:35:37.207Z (+15.7s) PASS step 3 decide model for student-2 as pass -> 200 application/json
2026-12-23T06:35:37.291Z (+15.8s) PASS step 3 publish -> 200 application/json
2026-12-23T06:35:37.438Z (+15.9s) PASS step 4 student 1 reads result -> 200 application/json
2026-12-23T06:35:37.438Z (+15.9s) PASS step 4 student 2 reads result -> 200 application/json
2026-12-23T06:35:37.438Z (+15.9s) PASS step 4 student 1 mark 1000, no deduction listed -> {"mark":1000,"constraints":0}
2026-12-23T06:35:37.438Z (+15.9s) PASS step 4 student 2 mark 950 with constraint, deduction and evidence line -> {"mark":950,"rows":1,"text":"Do not use `std::max`.","deduction":50,"evidence":[{"line":6,"text":"  std::cout << std::max(a, b) << \"\\n\";"}]}
2026-12-23T06:35:37.520Z (+16.0s) PASS step 5 student 2 appeals -> 201 application/json
2026-12-23T06:35:37.600Z (+16.1s) PASS step 5 TA rejects with a reason -> 200 application/json
2026-12-23T06:35:37.675Z (+16.2s) PASS step 5 student 2 sees the rejection and its reason -> {"status":"rejected","decisionReason":"The lab bans std::max; line 6 calls it."}
2026-12-23T06:35:37.754Z (+16.3s) PASS step 5 TA reopens -> 200 application/json
2026-12-23T06:35:37.840Z (+16.3s) PASS step 5 TA accepts -> 200 application/json
2026-12-23T06:35:37.926Z (+16.4s) PASS step 5 student 2 sees the new mark and the acceptance -> {"mark":1000,"decision":"pass","deduction":0,"appeal":{"status":"accepted","decisionReason":"The statement did not say the ban was strict for two values.","previousMark":950,"newMark":1000}}
2026-12-23T06:35:38.002Z (+16.5s) TA appeal record: {"status":"accepted","decisionReason":"The statement did not say the ban was strict for two values.","previousMark":950,"newMark":1000,"history":[{"action":"rejected","taName":"Hoang Hai","reason":"The lab bans std::max; line 6 calls it.","recordedAt":"2026-12-23T06:35:37.750Z"},{"action":"reopened","taName":"Hoang Hai","reason":"Rechecking the statement wording.","recordedAt":"2026-12-23T06:35:37.903Z"},{"action":"accepted","taName":"Hoang Hai","reason":"The statement did not say the ban was strict for two values.","recordedAt":"2026-12-23T06:35:37.984Z"}]}
2026-12-23T06:35:38.081Z (+16.6s) PASS step 6 student 1 appeals student 2 submission -> 404 submission-not-found application/problem+json
2026-12-23T06:35:38.082Z (+16.6s) done; lab 88b1fb15-79a9-4f26-936b-7a7f6c7dca86 student-2 submission 2b53cd85-333d-41e5-b9f2-4ceb3ac04377
walkthrough exit 0
```

The same steps in the browser are in the recording linked from [PA5.md](../../PA5.md).
