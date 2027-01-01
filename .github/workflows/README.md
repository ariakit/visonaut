# CI, deployment, and release

Pull requests and manual CI use `checks.yml`. A new push to a pull request cancels the older checks run of that pull request. Checks run from other events, including the call from `deploy.yml`, are never canceled. `deploy.yml` owns normal main verification: it calls these checks once, or not at all for a tree that the pull request tested (see the next paragraph), builds the web Worker in the mode `live`, verifies the exact current main commit, applies compatible D1 migrations, then uses `cf deploy --prebuilt` for the web Worker, the one Worker that it deploys. Package releases use the standard Changesets flow. Public package smoke tests remain in ordinary CI. Required checks retain their names.

The first job of a push run, `tested`, asks GitHub if the checks already passed for the tree of the commit. The checks do not run again only when each of these facts holds, in this order. The run is in its first attempt, so a new run of all jobs after a failed suite runs the suite again. The commit has one parent, and exactly one pull request introduced it. That pull request is merged into `main` as this commit, from a branch of this repository and not of a fork. The last commit of the pull request has the same Git tree as the commit. That last commit has the parent of the commit in its history, so a checks run for a pull request into `main` tested this tree and not a merge with an older `main`. Each `Gate` check run of that last commit, each attempt included, is from GitHub Actions, is completed, and has the conclusion `success`, and at least one exists. So a `Gate` that passed only in a second attempt runs the checks again. `Gate` is the one required check of the branch rule, and it passes only when each other job of `checks.yml` passed. One limit stays, at the level of the branch rule: the job does not prove which run made a `Gate` check. A check of a run for another base branch counts, for example when a pull request changed its base to `main` with no new push. The job reads `commits/<sha>`, `commits/<sha>/pulls`, `compare/<parent>...<last commit>`, and `commits/<last commit>/check-runs` of the REST API of this repository. When a fact does not hold, the job prints a notice with the fact, and the checks run. When the job cannot tell (a failed request, an answer that it cannot read, a fault of the job), it prints a warning or nothing, and the checks run. The job `tip` and the deploy job start after checks that passed, or after no checks when the job `tested` gave the output `skip`. They do not start after failed or cancelled checks. A manual dispatch does not start the job `tested`, and it runs the checks as before.

After the checks, or after the job `tested` when the checks do not run, a push run asks GitHub if `main` has a commit after its own. When `main` has a newer commit, the deploy job is skipped and the run deploys nothing. The deploy run of the newer commit then makes the deploy. If the newer commit has no deploy run (a skipped or cancelled run), production stays on the older version until the next deploy, and no run is red. When the test cannot tell, the run continues. `deploy-source.mjs` in the deploy job reads the tip again after the install and the build, and it still fails a superseded commit. So a push after the test and before that step fails the run, as before. A manual dispatch has no such test: a superseded dispatch fails in `deploy-source.mjs` as before. The web deploy tags the Worker version with the commit. The last step reads `https://visonaut.com/health` for at most 20 attempts with 5 seconds between them, and it fails when the `version` field is not the commit. That step starts no rollback: when it fails, the deploy command has finished, and production can run another version.

Browser serves the tracked Vite fixture source and does not need a preceding production build. Keep the Build job's full build and installed package smoke check, and the test-shard builds required by adapter and binary coverage. The [D04/D11 measurement record](../../docs/history/evidence/issue-204-ci/README.md) contains the dated setup evidence, prepared full-rerun trial, and remaining external holds. No before/after CI improvement is claimed.

The mode of the web build selects the Worker in [`cloudflare.config.ts`](../../apps/web/cloudflare.config.ts). Only `--mode live` selects production, and `--mode live-fence` selects its maintenance Worker. A build with no mode is a preview build, and an unknown mode fails. The build records its mode, and `cf deploy --prebuilt --mode live` stops when the record has another one. The production build must also name `visonaut` and production. Runtime authentication and GitHub App secrets stay in Cloudflare. The deploy jobs use only the two [deployment secrets](#deployment-secrets). Deployment runs are serialized and cannot cancel an update. Worker rollback does not undo D1 migrations or resource changes. Manual `migrate` applies only production D1 migrations with independent credentials and fence acknowledgments. The temporary `inspect` and `convert` actions are removed; their [historical instructions](../../docs/history/operations/simplification-cutover.md#one-time-conversion-runner) remain available.

## Deployment secrets

The originals are in the 1Password Environment `Visonaut Production`. The deploy jobs read copies from the GitHub environment `Production`:

| Secret                            | Use                                      |
| --------------------------------- | ---------------------------------------- |
| `CLOUDFLARE_API_TOKEN`            | Deploy of the Worker with `cf`           |
| `CLOUDFLARE_MIGRATIONS_API_TOKEN` | Migrations of the production D1 database |

Only `main` can deploy to this environment, also for the manual preview, fence, and migration actions. It has no required reviewer, because each push to `main` deploys. Each step names the secrets that it needs:

```yaml
env:
  CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_MIGRATIONS_API_TOKEN }}
```

To change a token, change it in 1Password first, and then copy the 1Password Environment to GitHub:

```sh
op environment secret list "Visonaut Production" --reveal --format=dotenv | gh secret set --repo ariakit/visonaut --env Production --env-file -
```

Check only the names after that:

```sh
gh secret list --repo ariakit/visonaut --env Production
```

Keep the two tokens independent: `deploy-credentials.mjs` stops a deploy or a migration when one is missing or both are equal. `cf deploy` also reconciles declared domains, queues, cron, and observability, so its token needs the narrow additional permissions for those declared resources. Read back these resources after an isolated test deployment before production. Keep the migration token limited to the production D1 database. R2 Worker bindings need no R2 access key. The repository variable `CLOUDFLARE_ACCOUNT_ID` names the exact Visonaut account.

`cf deploy` stops in CI when it can overwrite a change that this repository does not have: the script API changed the Worker last, the dashboard changed it last and its settings differ, a variable or a binding has the name of a remote secret, or the Worker has an active traffic split. Wrangler warned and continued in the first three cases. The deploy job applies the D1 migrations before this stop, so production can then have a newer schema and the older Worker. The manual `preview-web` and `production-fence` actions stop for the same reasons.

Read the change first, and put it into the configuration when it must stay. The workflow has no input for `--force`. When the deploy must replace the change, a maintainer deploys the current commit of `main` by hand, with a Cloudflare login or an API token that can deploy the Worker. Set `CLOUDFLARE_ACCOUNT_ID` to the account in `deploy.yml`, and set `MODE` for the deploy that stopped:

| Stopped deploy            | `MODE`       |
| ------------------------- | ------------ |
| Push to `main`            | `live`       |
| Manual `production-fence` | `live-fence` |
| Manual `preview-web`      | `preview`    |

Deploy by hand only when the run of the current commit of `main` stopped at `cf deploy`. That run passed the checks, and a push run also applied the migrations. If `main` moved, wait for the run of the new commit.

Do not use `live` while the fence is on: it deploys the full application again and restores the queue consumer.

```sh
git fetch origin main && git checkout --detach origin/main
pnpm install --frozen-lockfile
pnpm --filter @visonaut/web exec vite build --mode "$MODE"
pnpm --filter @visonaut/web exec cf deploy --prebuilt --mode "$MODE" --tag "$(git rev-parse HEAD)" --force
```

See [GitHub environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments), [1Password Environments](https://www.1password.dev/environments), and [deployment with `cf`](https://developers.cloudflare.com/cf/projects/#deploy-a-prebuilt-build).

## One App receiver

Production receives original signed GitHub events at `https://visonaut.com/v1/webhooks`. Preview has synthetic read-only fixtures, no GitHub login, no live API writes, and no scheduled GitHub work. Its source configuration has no D1, R2, comparator service, or queue bindings. Use manual `preview-web` with target `preview` to build and deploy the fixture site. There is no preview schema migration or hosted preview comparator action. The legacy router is retired. Keep the approved preview and receiver evidence limits in the [current contract](../../docs/current-contract.md#publication); do not turn unverified hosted probes into completed checks or new prerequisites.

GitHub does not automatically redeliver a failed webhook. The production scheduler uses an App JWT to inspect the newest delivery page in each recovery run, and then one older page of its walk through the list. A failed delivery with no local receipt gets bounded redelivery requests, until GitHub lists a successful delivery for the same GUID; received events use existing D1 reconciliation. Persistent failures appear in Visonaut's operations alerts. Operators can inspect the delivery GUID in App settings, fix the receiver, request manual redelivery, and verify that GitHub lists the new delivery as successful. A webhook that can start no work gets no D1 receipt. See [GitHub App delivery APIs](https://docs.github.com/en/rest/apps/webhooks).

The selected integration uses native `.github/workflows/ci.yml` and `.github/workflows/app.yml`. The service pins no Git blob of them. Only successful native `Plan CI` with `app=false` runs `visonaut submit --no-visual` as the last Plan step. For `app=true`, `App / Visual Capture (linux)` and `App / Visual Capture (safari)` feed `App / Visual Submit`, which verifies successful native Plan and complete capture evidence. The visual path has no separate signed Plan report. Missing or failed Plan never succeeds. Use ordinary one-day artifacts. Normal visual and signed no-visual consumer proof is complete. The required Visonaut check from App `5028451` is active beside Gate. The matching caller-pin cutover and polling removal are complete; native Gate still verifies other selected jobs. [PR #205](https://github.com/ariakit/visonaut/pull/205) published the canonical docs and production readiness marker on 2026-10-02. Its normal deployment and Cloudflare configuration readback are complete; see the [dated receipt](../../docs/history/simplification-implementation.md#pr-205-completion) and the [pinned issue #1 notice](https://github.com/ariakit/visonaut/issues/1#issuecomment-5958332349). Direct production `/health` HTTP proof remains unverified because the browser blocked that URL; it is not a new launch gate. The marker changes the health label and does not fence writes.

## npm publication

`release.yml` runs on main pushes and manual retry dispatches. The pinned Changesets v2 actions select versioning, publication, or no work. Pending changesets create or update one `Version packages` PR. Changesets owns the version plan, dependency updates, changelogs, and changeset consumption. Private workspaces have `privatePackages: { version: true, tag: false }` and remain `private: true`, so they get versions and changelogs without npm publication or private Git tags. The web workspace starts at `0.1.0`.

[`.changeset/changelog.ts`](../../.changeset/changelog.ts) writes each changelog entry in the same format as Ariakit. A changeset with one paragraph becomes a list item. A changeset with more paragraphs becomes a `###` section, and its first paragraph is the heading. Each section comes before the list items. When the entry has a section, the list items go below `### Other updates`. A changeset with the title `Overview` comes first, with no heading. The changelog has no `Major`, `Minor`, or `Patch Changes` headings and no commit hashes. The [`@changesets/apply-release-plan` patch](../../patches/@changesets__apply-release-plan@8.2.0.patch) makes Changesets call the `getChangelogEntry` function of that module. When you update `@changesets/apply-release-plan`, follow the steps in the module comment and run `pnpm test .changeset/get-changelog-entry.test.ts`.

After the version PR merges, Changesets selects unpublished public versions, builds the public packages, and packs its native publish plan in a job with read-only GitHub access. The separate publish job uses that packed artifact in the existing `npm` environment. Only this job has `id-token: write`. It requests provenance through `NPM_CONFIG_PROVENANCE=true`, has read-only GitHub access, and creates no GitHub releases or remote tags. Changesets skips versions that npm already has. A run with no pending changesets or unpublished versions does no release work.

Version PR preparation uses the existing `ARIAKIT_CI_APP_CLIENT_ID` variable and `ARIAKIT_CI_APP_PRIVATE_KEY` secret. Its temporary App token requests only contents and pull-request writes for this repository. It has no npm OIDC permission. Pass the token through the version action's `github-token` input. Publication has no App token or pull-request write permission.

Automatic publication needs no release flag or source receipt. The workflow serializes releases and uses the triggering main checkout. The old `VISONAUT_AUTOMATIC_PUBLICATION` and `VISONAUT_RELEASE_COMMIT` variables are unused and can be removed from repository settings. A manual dispatch retries the same standard flow for the selected main commit; it does not override package selection or npm tags.

For a deliberate `next` release, enter Changesets prerelease mode on a reviewed branch, commit `.changeset/pre.json` with the public package changesets, and merge it to main. The standard version PR records prerelease versions. After its reviewed merge, the same workflow publishes them under `next`. To return to stable releases, run `pre exit` on a reviewed branch and merge the change; review and merge the resulting stable version PR. Both transitions use ordinary PR review and CI.

```sh
pnpm changeset pre enter next
# Commit and merge the prerelease state with the intended changesets.
# Review and merge the generated version PR.
pnpm changeset pre exit
# Commit and merge the exit state, then the stable version PR.
```

Consume the existing private changeset backlog through the generated version PR after this configuration merges. Do not delete those changesets or write changelog entries by hand. Adding the starting web version is not backlog consumption.

Each package's npm trusted publisher must name owner `ariakit`, repository `visonaut`, workflow `release.yml`, and environment `npm`. No npm token belongs in GitHub. Installed CLI and adapter smoke checks remain in the ordinary CI Build job. The release workflow does not repeat CI or compare existing registry contents, source receipts, or publisher attestations. The `package-attestations.mjs` helper remains available for explicit operations audits.

See [Changesets automation](https://changesets.dev/guide/automating), [private package configuration](https://changesets.dev/guide/config#privatepackages), [prereleases](https://changesets.dev/guide/prereleases), and [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
