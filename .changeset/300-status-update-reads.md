---
"@visonaut/service": patch
"@visonaut/web": patch
---

Reduced the database reads of the background work that looks for failed status updates. In our installation, each search reads about 2,500 rows instead of 3.2 million.
