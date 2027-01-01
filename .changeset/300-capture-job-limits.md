---
"visonaut": patch
"@visonaut/playwright": patch
---

Higher limits for one capture job

`visonaut submit` no longer refuses a capture archive with a `manifest.json` above 8 MiB or with more than 5,000 files. One capture job can now hold 20,000 captures, the same as a run:

- `manifest.json` can have 64 MiB, and the reporter writes it without whitespace, so it is about 30% smaller.
- The archive can have 20,000 images.

An error about a limit now names the limit, with the size and the largest size that Submit accepts. The reporter also checks these limits, so the capture job fails before Submit starts.
