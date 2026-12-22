# PA#5 A5 · Appeal workflow

On 22 December 2026, the TA accepted Bao’s appeal and the published mark changed from 9.50 to 10.00. The API refused both an early appeal and an appeal against another student’s submission.

## Run conditions

This automated local run used merge commit `589456a` combining `16bafd2` and `410f82b`. It used three isolated Chromium sessions and reloaded every open session after each step. The API and both workers ran locally against a fresh PostgreSQL 16 database in Docker Compose. The judge worker compiled and ran both C++ uploads in Docker sandboxes. The check worker evaluated two hard rules per submission with `MODEL_OFF=1`. Neither judge results nor proposals were seeded. This run did not exercise Gemini or the deployed VM.

## 1. TA creates Pair maximum

The lab asks for the larger of two integers. Each of the two constraints costs 0.50 points.

![TA view after creating the lab](01-lab.png)

## 2. Students submit and Bao appeals before Publish

Both uploads received AC. Bao’s submission used `std::max` on line 4. The early appeal returned HTTP 409 with problem type `lab-not-published`.

![Bao sees the refusal and retains the appeal reason](02-refused.png)

## 3. TA reviews the proposals and publishes

The TA confirmed the violation and published the lab. The Publish request returned HTTP 200.

![TA review queue and publication confirmation](03-publish.png)

## 4. Students check their published marks

![Linh received 10.00 without deductions](04a-linh.png)

![Bao received 9.50 with a 0.50 deduction](04b-bao.png)

## 5. TA rejects, reopens and accepts Bao’s appeal

Bao filed the appeal after Publish and received HTTP 201. The student saw the rejection reason and, after reopening and acceptance, the corrected mark survived a reload.

![Rejection with the TA’s reason](05a-rejected.png)

![Acceptance with the previous and corrected marks](05b-accepted.png)

The database retained all three events in `appeal_events`. The acceptance recorded `previous_mark = 950` and `new_mark = 1000` in hundredths of a point.

| UTC                      | Actor   | Action   | Reason                                           |
| ------------------------ | ------- | -------- | ------------------------------------------------ |
| 2026-12-22T11:23:06.066Z | TA Minh | rejected | The submitted code calls std::max on line 4.     |
| 2026-12-22T11:23:08.142Z | TA Minh | reopened | Review the exception for a pair of integers.     |
| 2026-12-22T11:23:08.312Z | TA Minh | accepted | The pair comparison qualifies for the exception. |

## 6. Linh tries to appeal Bao’s submission

Curl replayed the same appeal body using Linh’s session. The API returned HTTP 404 with problem type `submission-not-found`. The screenshot displays the [curl response](06-curl.txt) rendered in Chromium.

![Cross-student appeal refused](06-curl.png)
