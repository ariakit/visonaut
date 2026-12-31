---
"@visonaut/service": patch
"@visonaut/web": patch
---

Faster Queue, runs, and saves

The app waits less for the database and for GitHub. In our benchmarks:

- Saving the first decision of a run page takes **55% less time**, and each later one **45% less time**.
- Opening a run with 10,656 changes takes **35% less server time** and sends **55% less data**.
- Loading all the unchanged screenshots of a run with 11,269 screenshots, such as for a search, takes **60% less time**.
- Opening the Queue reads **95% fewer database rows** when most runs of the list are closed. The background work now stores the review counts of a run soon after it closes.
- Finding the earlier copies of an unchanged image during an upload reads **94% fewer database rows** when many earlier runs have it.
- In our installation, each search of the background work for failed status updates reads about 2,500 rows instead of 3.2 million.
