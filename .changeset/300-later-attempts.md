---
"@visonaut/security": patch
"@visonaut/web": patch
---

Fixed runs staying on **Capturing screenshots** after a partial rerun of their workflow. A run now completes soon after a GitHub outage ends, and its status fails when the rerun makes its screenshots unusable.
