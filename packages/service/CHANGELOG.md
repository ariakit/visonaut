# @visonaut/service

## 0.0.11

### Faster Queue, runs, and saves

The app waits less for the database and for GitHub. In our benchmarks:

- Saving the first decision of a run page takes **55% less time**, and each later one **45% less time**.
- Opening a run with 10,656 changes takes **35% less server time** and sends **55% less data**.
- Loading all the unchanged screenshots of a run with 11,269 screenshots, such as for a search, takes **60% less time**.
- Opening the Queue reads **95% fewer database rows** when most runs of the list are closed. The background work now stores the review counts of a run soon after it closes.
- Finding the earlier copies of an unchanged image during an upload reads **94% fewer database rows** when many earlier runs have it.
- In our installation, each search of the background work for failed status updates reads about 2,500 rows instead of 3.2 million.

### Other updates

- Changed closed runs to keep the decision of each screenshot for about 30 days. The page of an older run still shows its review counts and lists each change, with the words **Decision deleted**. A decision that a newer run still needs stays longer.

## 0.0.10

- Fixed the GitHub check of a run staying on an old result for up to 12 minutes when a review decision changed the result while Visonaut started to send the check.
- Fixed the GitHub check of a run staying on an old result until a manual database change when the platform stopped the Worker while it sent the check.

## 0.0.9

### Approvals from earlier runs carry over

Approvals of a pull request now carry over to its main run more reliably, and the review shows where each one came from:

- **New runner images.** An approval now copies to a later run with the same image bytes when that run used another GitHub runner image or another rendering profile. Before, each such change needed a new review.
- **Whole screenshot.** **Approve all** of a screenshot now keeps the approvals that are already in force, such as copied ones, and decides only the other variants.
- **Copy source.** A copied approval now shows the mark of an automatic approval, and the capture details say "Approved in #N" with a link to the run that it came from.

## 0.0.8

- Fixed approvals of earlier runs of a merged pull request that were reused by later runs of `main` and of other pull requests. Only the newest run of a merged pull request is now a lineage source of these runs, with the approvals that it holds, also the approvals that it copied from its earlier runs. While a pull request is open, its earlier approvals still apply to its own newer runs, and a merge group still uses each run of its queued pull requests.

## 0.0.7

### One review command approves the changes of a run

- **The menu item.** The `⋯` menu of the decision bar has "Approve the run…", with no key. It opens a confirmation that names the count of changes and how many of them the reviewer did not open on the page, for example "Approve 246 changes? 240 were not opened." The item waits for each save, and it does not wait for the images of the stage.
- **The command.** A run approval approves each change of the run that has no decision, in one transaction. The request names the run revision and the count of these changes that the page shows, and no list of changes. The service selects the changes, and it saves nothing when the run revision or the count differs. A rejected variant and a failed comparison are not changes of the approval. A variant whose pixels a reviewer rejected in an earlier run is one.
- **Undo.** One Undo sets each change of the approval back to its earlier state, also in one transaction.
- **A refused approval.** When D1 refuses the transaction, no decision is saved, and the command fails as each other stored decision: after the fifth attempt, the answer has the code `decision_failed`. The status line then says "Not saved. The approval of the run failed. Approve one screenshot at a time, or try again."
- **Fewer writes.** In local D1, a run approval of 246 changes in 41 screenshots writes 1,238 rows, and the same approvals screenshot by screenshot write 1,558.

## 0.0.6

- Fixed the materialization and the promotion of a run where many captures changed, which read rows for each pair of a capture and a changed capture to record the identity history. In local D1, one materialization of a run of 20,000 captures where each capture changed now reads 601,382 rows in place of 400,621,386 (about 666× fewer), and 120,424 in place of 16,124,418 at 4,000 captures. The run writes the same rows.

## 0.0.5

### Approvals no longer depend on the comparison engine

The review rows and the decisions no longer record the comparison engine or the image codec. An approval copies to a later run with the same two images, the same rendering profiles, and the same comparison policy, also when the CLI of that run compares with another engine. The engine decides only whether a run flags a pair of images.

The review now shows the CLI version of the Submit in the details of a capture, in place of the engine and the codec. The service stores this version with the run as provenance only, and it checks no list of versions. Submit still accepts the engine and codec names that an earlier CLI sends, and it ignores them.

The rows of runs from before this release keep their engine and codec names. So their approvals do not copy to the rows of later runs, one time: the next run of an open pull request needs a new review of each change that an earlier run of it approved.

### Submit reads the capture lists one page at a time, and the capture limit is 20,000

In the heap test of Submit in local workerd, one Submit of 11,000 captures with 4 changed captures held 3.2× less live heap (5.6 MB in place of 18.1 MB), and one of 50,000 captures held 7.2× less (11.4 MB in place of 81.5 MB). Submit validation, materialization, the reference selection, promotion, and the recovery check now read the pages of a capture list one at a time, and keep only a short value for each capture for the checks across the pages.

The capture limit of a run is now 20,000 captures (before, 11,000). A Submit with more captures still gets the code `capture_limit_exceeded`. In the same heap test, a Submit of 20,000 captures held 7.3 MB with 4 changed captures, and 62.9 MB when each capture changed.

The materialization of a run of 11,000 captures also makes fewer D1 requests (287 statements and 72 round trips in place of 493 and 174), and it writes the same rows.

### Other updates

- Removed the last code paths of the earlier list form of Submit. The retention pass no longer reads the staged evidence pages of that form, and the service now accepts the comparison and the capture proof of a run with a capture list only in the page form that Submit sends. A Submit does not change.

## 0.0.4

- Fixed the delivery of check results to GitHub, so that a check is locked only when a PATCH request possibly reached GitHub. A D1 error, a stopped Worker, or a failed test of the check before the PATCH now sets no lock: the update waits and tries again, and after its last attempt it asks for attention. An update that GitHub already shows sends no PATCH and sets no lock.

## 0.0.3

### Patch Changes

- 5efa4ec: The cause of a failure in the log of a scheduled service pass

  The log of a scheduled service pass now says why a step or an item failed, with three fixed values: `errorName` is the name of the error class, `code` is the fixed code of a `SecurityError`, and `upstreamStatus` is the HTTP status number that GitHub answered. A request to GitHub that got no answer has the code and no status.

  Each name and each code is on a list in the source code, and a value that is not on its list is `other`. The log gets no message text and no stack of an error.

  The line `operations_pass` has the causes of each step in `causes`, with the number of errors for each cause. For example, when GitHub answers 502 to the check result of one run:

  ```json
  {
    "event": "operations_pass",
    "failedSteps": [],
    "steps": {
      "checks": {
        "elapsedMs": 40,
        "completed": 0,
        "deferred": 0,
        "attention": 1,
        "causes": [
          {
            "errorName": "SecurityError",
            "code": "github_unavailable",
            "upstreamStatus": 502,
            "count": 1
          }
        ]
      }
    }
  }
  ```

  The lines `operation-failed`, `operations-failed`, and `baseline_promotion_step` of a pass have the same three values in `cause`. A pass that stops with an error now writes one line `operation-failed` with the operation `operations-pass`.

- ddccdd3: Fewer D1 reads in three recurring steps

  Three recurring steps of the operations pass now read less from D1. The numbers are from a local D1 fixture, and each rewritten statement returns the same rows as before.

  - **Review links.** The step for old review links now selects only the pull requests that need a mirror check. With 1,000 pull requests that need none, the step needs 1 pass instead of 41, and it reads about 23 times fewer rows (165,690 before, 7,250 after).

  - **Webhook recovery.** An idle page of 100 deliveries now costs one batch of 2 statements instead of 300 statements, so an idle pass runs 5 statements instead of 303. The step now reads the newest page of GitHub in each pass, and then one older page. A new failed delivery therefore gets its first redelivery request in the next pass. The wait before each later request is now two times longer than the wait before it: 5, 10, 20, and 40 minutes, so the 5 requests of one delivery take 75 minutes or more. The step no longer writes a settled recovery row, an unchanged failed delivery, or an open `redelivery-exhausted` alert again in each pass.

  - **Eligible runs.** The filter for the runs that can publish a check update no longer scans every snapshot for each closed accepted run. With 800 runs and 200 snapshots, it reads about 45 times fewer rows (80,816 before, 1,809 after).

- 8e06008: Stored the reason that each run closed: a newer run replaced it, the pull request closed, the merge group was destroyed, its baseline was retired, or it expired before it finished. A run that closed before this update has no stored reason.
- a15e27e: Added two counts of the comparison settings to the header of the run answer (`run.comparisonSettings`): the screenshots whose settings differ from the settings of their baseline, and the screenshots whose settings are looser than the built-in policy (threshold 0.2 and 0 pixels). Submit stores both counts, and the check result does not change.
- ddd23b8: Changed the first answer of a run page to the changed, added, and removed screenshots, with the review counts of the run and the number of unchanged screenshots. The unchanged screenshots load in pages of 2,000 when the reviewer opens their group, searches, or follows a link to one of them. Submit stores the baseline image with each changed and each removed screenshot, so the service reads this answer from the database only. A run that was submitted before this update has no stored baseline image, and its answer still reads the two capture lists of the run.
- 2487e4e: Fewer database reads for the first answer of a run page

  This update removes repeated work from the first answer of a run page:

  - **Each row is read one time.** The answer reads the run, the project, and the comparison one time each. For a run that waits for a review, the answer makes 10 database round trips instead of 13 in the local test.
  - **The read-only reason is sent one time.** The answer of a closed run has its read-only reason in the header only, and not in each screenshot.
  - **No copy of a capture list for its digest.** The service hashes the bytes of a capture list with no copy of them.

- 11987b3: Stored the review state of the run and its three review counts with each update of the GitHub check. An update that was stored before this update has no review state and no counts.
- dd568c7: Reliable delivery of check results to GitHub

  This update fixes three defects in the delivery of a check result to GitHub:

  - **A failed read sets no lock.** When a read from GitHub fails before the service sends a result, the result goes back to the queue. The service tries again after 30 seconds, and then waits two times longer after each failed read, with a maximum of 15 minutes. Each failed read uses one attempt of that result. With the default of 5 attempts, the service stops after the fifth failed read in sequence, and a newer result of the check starts again. Before this update, one failed read locked the check until a manual repair.

  - **A locked check starts no status loop.** A status pass asks for one more pass only when it completed or deferred an update.

  - **A check keeps its duration.** The service sends no update when GitHub already shows the same completed result. An update of a completed check that keeps the conclusion also keeps the first end time.

- 249e553: A decision that loses a race, and the limit of one review command

  - **Two writes at the same time.** A decision that loses the race with another write of the project still answers HTTP 409 with the current state, and nothing of it is stored. The answer now has the code `concurrent_change`, and the run page says "Conflict. Another change was saved at the same time. Check the current state and decide again."
  - **The limit of one command.** A review command with more than 200 targets now answers HTTP 400 with the code `too_many_targets`. Before, the limit was the capture limit of the service, and a larger command could fail in the database with HTTP 503. For an item with more than 200 changed variants, review the variants one at a time.
  - **Fewer rows read.** The service reads the targets of a decision by their key. In the test of one target in a comparison of 801 rows, that read is 3 rows in place of 802.

  ```json
  {
    "error": {
      "code": "concurrent_change",
      "message": "Another change was saved at the same time. Decide again."
    }
  }
  ```

- a99cb6f: Fixed the state of a closed run that failed: it is now `failed`, not `superseded`. This applies to a run that expired before its screenshots arrived, which History labeled "Replaced by a newer run", and to each run that a database restore closes.
- b991b7e: Fixed a Reject that later runs with the same pixels did not keep. A new run now gets no copy of an earlier approval after a reviewer rejected the same pixels, until a reviewer approves them again.

## 0.0.2

### Patch Changes

- 6219fdf: Reduced database writes for unchanged runs

  The native D1 service lifecycle fixture with 100 unchanged items now writes 96.5% fewer rows: 66 instead of 1,866. This measurement includes capture admission, comparison, and promotion; it excludes upload, image registration, and R2 operations.

  Complete capture inventories now stay in R2, while D1 stores changed items. Unchanged items remain available in visual review with their current capture settings.

  Reference-image downloads reuse verified image membership. In the native 4,000-capture/profile fixture, five sequential image requests now read the full inventory once instead of five times (80% fewer inventory reads), while authorization stays live on every request.

  Capture inventories and baseline imports preserve the test IDs used by existing submissions, including IDs qualified by shard.

  Existing deployments must import their accepted baseline into a fresh database before switching to this storage model. Keep the old database and images until complete Submit, review, and main promotion pass against the replacement.

## 0.0.1

### Patch Changes

- 7185786: Reduced service database calls for a fresh Approve or Reject from seven to three, about 57% fewer calls in the local decision test. Decision saves can reuse a verified GitHub permission for up to 10 seconds and return before the status Queue wakeup completes. Live session checks and atomic decision saves remain required. Repository permission removal can take up to 10 seconds to block another decision.
- 4a7906c: Reduced the result JSON payload on local comparison rows by approximately 82–90% in the representative unchanged and changed results with masks, from 148/268 bytes to 26 bytes per row. Review pages, history archives, and closed summaries preserve metrics, masks, and the effective review outcome. D1 row writes and R2 image operations are unchanged.
- 722048f: Reduced redundant D1 writes. Repeating identical profile storage performs 100% fewer row writes in the two-profile local regression fixture, from six to zero. Successful transaction checks and unchanged background cursors also avoid row writes, and status acknowledgements preserve earlier delivery times.
- 32c2029: Improved review navigation with bar indicators, compact variant links, and aligned image controls. Review decisions now update the screen before saving completes and restore the previous state if saving fails. Captures with no changed pixels no longer need approval solely because their capture profile changed.
- c30e77d: Fixed stale dashboard reviews and service alerts to retire only after stored state proves supersession or completed delivery. Invalidated current reviews now ask for a fresh Submit. Current failures and uncertain GitHub sends keep their alerts and evidence.
- 8ebf821: Keep Approve and Reject available while earlier decisions save. Store review decisions in the server queue and process them in order, so acknowledged decisions can finish after the window closes. Show which decisions are still sending, preserve command identity on retry, and pause baseline promotion until queued decisions finish.
- 7893072: Fixed validation and import of local comparisons with zero changed pixels. Existing unreviewed local results are corrected without changing saved decisions or promotions. Image size changes and profile changes with different pixels still require review.
