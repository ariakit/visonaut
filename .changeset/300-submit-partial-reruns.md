---
"visonaut": patch
---

Fixed Submit failing with `A carried visual job has no unique original execution` from the second partial rerun of a workflow on, and failing at once on a temporary GitHub error, such as HTTP 502, when it looks up jobs and artifacts.
