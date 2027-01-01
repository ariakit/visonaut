import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import configuration from "../../../apps/web/cloudflare.config.ts";
import { readWorker } from "../../../apps/web/tooling/worker-config.ts";

const workflow = readFileSync(new URL("../deploy.yml", import.meta.url), "utf8");
const match = workflow.match(
  /- name: Check the exact web target before using secrets[\s\S]*?<<'JS'\n([\s\S]*?)\n          JS/,
);
assert.ok(match);
const guard = compileFunction(
  match[1].replace(/^          /gm, "").replace(/^import .*;\n/gm, ""),
  ["assert", "readdirSync", "readFileSync", "configuration", "process"],
);
const modes = { "preview-web": "preview", "production-fence": "live-fence" };
const temporary = resolve(tmpdir(), "visonaut-web-target-");

/**
 * Write the Build Output of an action and return its guard. `mutate` changes
 * the built Worker, and `live` changes the production configuration.
 */
function fixture(directory, action, { mode = modes[action], mutate, live } = {}) {
  const output = resolve(directory.path, "apps/web/.cloudflare/output/v1");
  mkdirSync(resolve(output, "workers/default"), { recursive: true });
  const buildContext = { isPreview: false, mode };
  writeFileSync(resolve(output, "config.json"), JSON.stringify({ buildContext }));
  const { entrypoint: _, ...worker } = structuredClone(readWorker(mode));
  mutate?.(worker);
  writeFileSync(resolve(output, "workers/default/worker.config.json"), JSON.stringify(worker));
  const readConfiguration = (context) => {
    const result = structuredClone(configuration(context));
    live?.(result.worker);
    return result;
  };
  const env = { VISONAUT_WEB_ACTION: action, VISONAUT_WEB_MODE: modes[action] };
  return {
    output,
    run: () =>
      guard(
        assert,
        (path) => readdirSync(resolve(directory.path, path)),
        (path, encoding) => readFileSync(resolve(directory.path, path), encoding),
        readConfiguration,
        { env },
      ),
  };
}

test("only production runs near the D1 primary", () => {
  // The production D1 primary is in ENAM. Preview has no database to be near.
  assert.deepEqual(readWorker("live").placement, { region: "aws:us-east-1" });
  assert.equal(readWorker("preview").placement, undefined);
});

test("a build selects the production Worker only with an explicit mode", () => {
  for (const mode of ["production", "development", undefined]) {
    const { worker } = configuration({ mode, isPreview: false });
    assert.equal(worker, readWorker("preview"));
  }
  for (const mode of ["prod", "Live", "test", ""]) {
    assert.throws(() => configuration({ mode, isPreview: false }), /Unknown mode/);
  }
});

test("the fence Worker is the production Worker with no application and no consumer", () => {
  const { entrypoint, triggers, ...live } = readWorker("live");
  const fence = readWorker("live-fence");
  assert.notEqual(fence.entrypoint, entrypoint);
  assert.deepEqual(fence, {
    ...live,
    entrypoint: "src/cutover-fence.ts",
    triggers: triggers.filter(({ type }) => type !== "queue"),
  });
});

test("each deploy of the workflow names the mode of its build", () => {
  const deploys = [...workflow.matchAll(/cf deploy (.*)/g)].map(([, options]) => options);
  assert.deepEqual(deploys, [
    '--prebuilt --mode live --tag "$GITHUB_SHA"',
    '--prebuilt --mode "$VISONAUT_WEB_MODE" --dry-run',
    '--prebuilt --mode "$VISONAUT_WEB_MODE"',
  ]);
});

for (const action of ["preview-web", "production-fence"]) {
  test(`${action} accepts the default configuration`, async () => {
    await using directory = await mkdtempDisposable(temporary);
    assert.doesNotThrow(fixture(directory, action).run);
  });

  for (const mode of ["preview", "live", "live-fence", "local"]) {
    if (mode === modes[action]) continue;
    test(`${action} rejects a build of the mode ${mode}`, async () => {
      await using directory = await mkdtempDisposable(temporary);
      assert.throws(fixture(directory, action, { mode }).run, { code: "ERR_ASSERTION" });
    });
  }

  for (const path of ["containers", "workers/other"]) {
    test(`${action} rejects a build with ${path}`, async () => {
      await using directory = await mkdtempDisposable(temporary);
      const { output, run } = fixture(directory, action);
      mkdirSync(resolve(output, path));
      assert.throws(run, { code: "ERR_ASSERTION" });
    });
  }

  for (const [change, mutate] of [
    ["disabled observability", (worker) => (worker.observability.enabled = false)],
    ["disabled traces", (worker) => (worker.observability.traces.enabled = false)],
    ["another domain", (worker) => worker.domains.push("other.visonaut.com")],
    ["preview URLs", (worker) => (worker.previewUrls = true)],
    ["an export", (worker) => (worker.exports = { Counter: { type: "durable-object" } })],
    [
      "a queue consumer",
      (worker) =>
        (worker.triggers = [...(worker.triggers ?? []), { type: "queue", name: "other" }]),
    ],
  ]) {
    test(`${action} rejects ${change}`, async () => {
      await using directory = await mkdtempDisposable(temporary);
      assert.throws(fixture(directory, action, { mutate }).run, { code: "ERR_ASSERTION" });
    });
  }
}

test("production-fence rejects a changed consumer of production", async () => {
  await using directory = await mkdtempDisposable(temporary);
  const live = (worker) => {
    worker.triggers.find(({ type }) => type === "queue").maxConcurrency = 2;
  };
  assert.throws(fixture(directory, "production-fence", { live }).run, { code: "ERR_ASSERTION" });
});

for (const [name, env] of [
  ["database", { DB: { type: "d1", id: "preview-database" } }],
  ["images bucket", { IMAGES: { type: "r2", name: "preview-images" } }],
  ["service binding", { SERVICE: { type: "worker", worker: "preview-service" } }],
  ["queue producer", { OPERATIONS: { type: "queue", name: "preview-operations" } }],
  ["live environment", { VISONAUT_ENVIRONMENT: { type: "text", value: "production" } }],
  ["live origin", { VISONAUT_ORIGIN: { type: "text", value: "https://visonaut.com" } }],
  ["enabled launch", { VISONAUT_LAUNCH_ENABLED: { type: "text", value: "true" } }],
]) {
  test(`preview-web rejects ${name}`, async () => {
    await using directory = await mkdtempDisposable(temporary);
    const mutate = (worker) => Object.assign(worker.env, env);
    assert.throws(fixture(directory, "preview-web", { mutate }).run, { code: "ERR_ASSERTION" });
  });
}
