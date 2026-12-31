---
"@visonaut/service": patch
"@visonaut/web": patch
---

Faster Queue and faster saves

The app waits less for the database and for GitHub. In our benchmarks:

- Saving the first decision of a run page takes **55% less time**, and each later one **45% less time**.
- Opening the Queue reads **95% fewer database rows** when most runs of the list are closed. The background work now stores the review counts of a run soon after it closes.
- Finding the earlier copies of an unchanged image during an upload reads **94% fewer database rows** when many earlier runs have it.
- In our installation, each search of the background work for failed status updates reads about 2,500 rows instead of 3.2 million.
