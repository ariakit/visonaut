import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

assert.equal(process.env.GITHUB_REPOSITORY_ID, "1380751023");
assert.equal(process.env.GITHUB_REF, "refs/heads/main");
const response = await fetch("https://api.github.com/repos/ariakit/visonaut/git/ref/heads/main", {
  headers: {
    Authorization: `Bearer ${process.env.GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  },
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});
assert(response.ok, "Cannot verify the current main commit");
const reference = await response.json();
assert.equal(
  reference.object?.sha,
  process.env.GITHUB_SHA,
  "A newer main commit supersedes this deployment",
);
if (process.env.VISONAUT_RELEASE_SOURCE_ONLY !== "true") {
  const output = "apps/web/.cloudflare/output/v1";
  const { buildContext } = JSON.parse(await readFile(`${output}/config.json`, "utf8"));
  assert.deepEqual(buildContext, { isPreview: false, mode: "live" });
  const worker = JSON.parse(await readFile(`${output}/workers/default/worker.config.json`, "utf8"));
  assert.equal(worker.name, "visonaut", "Web build targets the wrong Worker");
  assert.equal(worker.env.VISONAUT_ENVIRONMENT?.value, "production");
  assert.equal(worker.env.VISONAUT_ALLOW_MAIN_DISPATCH?.value, "false");
}
