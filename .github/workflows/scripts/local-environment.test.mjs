import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import configuration from "../../../apps/web/cloudflare.config.ts";
import { readWorker } from "../../../apps/web/tooling/worker-config.ts";

const web = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
const localDatabase = {
  type: "d1",
  name: "visonaut-local",
  // This ID is not a database. A deploy creates no database for a binding with an ID.
  id: "00000000-0000-4000-8000-000000000000",
};
// Each rule below reads one of these keys, or the key cannot reach or create a
// resource. `entrypoint` has a test of its own.
const knownKeys = [
  "name",
  "entrypoint",
  "compatibilityDate",
  "compatibilityFlags",
  "workersDev",
  "previewUrls",
  "limits",
  "observability",
  "env",
];

function readLocal() {
  return structuredClone(configuration({ mode: "local", isPreview: false }));
}

/**
 * List what a deploy of the local configuration can reach or create. A deploy
 * creates a missing R2 bucket, queue, or KV namespace, so the configuration
 * declares none. The local runner adds them.
 */
function remoteResources({ worker, ...settings }) {
  const bindings = Object.entries(worker.env);
  const rules = {
    "Worker name": worker.name === "visonaut-local",
    "workers.dev address": worker.workersDev === false,
    "preview URL": worker.previewUrls === false,
    database: isDeepStrictEqual(worker.env.DB, localDatabase),
    environment: worker.env.VISONAUT_ENVIRONMENT.value === "local",
    origin: /^http:\/\/127\.0\.0\.1:\d+$/.test(worker.env.VISONAUT_ORIGIN.value),
    // A deploy refuses the first version of a Worker when a declared secret has no value.
    "required secrets": bindings.some(([, { type }]) => type === "secret"),
  };
  for (const [name, { type }] of bindings) {
    if (name === "DB" || type === "text" || type === "secret") continue;
    rules[`binding ${name}`] = false;
  }
  // A new key needs a decision for this configuration first.
  for (const key of Object.keys(worker)) {
    if (!knownKeys.includes(key)) rules[`key ${key}`] = false;
  }
  for (const key of Object.keys(settings)) {
    rules[`setting ${key}`] = false;
  }
  return Object.entries(rules)
    .filter(([, satisfied]) => !satisfied)
    .map(([rule]) => rule);
}

test("the local configuration has no remote resource", () => {
  assert.deepEqual(remoteResources(readLocal()), []);
});

const text = (value) => ({ type: "text", value });

for (const [change, rule, worker, env] of [
  ["another Worker name", "Worker name", { name: "visonaut" }],
  ["a domain", "key domains", { domains: ["local.visonaut.com"] }],
  ["a workers.dev address", "workers.dev address", { workersDev: true }],
  ["a preview URL", "preview URL", { previewUrls: true }],
  ["a trigger", "key triggers", { triggers: [{ type: "scheduled", schedule: "*/5 * * * *" }] }],
  ["a tail consumer", "key tailConsumers", { tailConsumers: [{ worker: "visonaut-service" }] }],
  ["an export", "key exports", { exports: {} }],
  ["an R2 bucket", "binding IMAGES", {}, { IMAGES: { type: "r2", name: "visonaut-images" } }],
  ["a KV namespace", "binding CACHE", {}, { CACHE: { type: "kv" } }],
  ["a queue producer", "binding OPERATIONS", {}, { OPERATIONS: { type: "queue", name: "other" } }],
  ["a service", "binding SERVICE", {}, { SERVICE: { type: "worker", worker: "visonaut" } }],
  ["the production database", "database", {}, { DB: readWorker("live").env.DB }],
  ["a database that a deploy can create", "database", {}, { DB: { type: "d1", name: "local" } }],
  ["a remote database", "database", {}, { DB: { ...localDatabase, dev: { remote: true } } }],
  ["a second database", "binding OTHER", {}, { OTHER: localDatabase }],
  ["a public origin", "origin", {}, { VISONAUT_ORIGIN: text("https://visonaut.com") }],
  ["the production mode", "environment", {}, { VISONAUT_ENVIRONMENT: text("production") }],
]) {
  test(`the local configuration guard reports ${change}`, () => {
    const local = readLocal();
    Object.assign(local.worker, worker);
    Object.assign(local.worker.env, env);
    assert.deepEqual(remoteResources(local), [rule]);
  });
}

test("the local configuration guard reports no required secret", () => {
  const local = readLocal();
  const entries = Object.entries(local.worker.env).filter(([, { type }]) => type !== "secret");
  local.worker.env = Object.fromEntries(entries);
  assert.deepEqual(remoteResources(local), ["required secrets"]);
});

for (const [change, settings] of [
  ["accountId", { accountId: "00000000000000000000000000000000" }],
  ["containers", { containers: [] }],
]) {
  test(`the local configuration guard reports the setting ${change}`, () => {
    assert.deepEqual(remoteResources({ ...readLocal(), ...settings }), [`setting ${change}`]);
  });
}

test("the entry file of the local configuration does not exist", () => {
  assert.equal(existsSync(resolve(web, readWorker("local").entrypoint)), false);
});

const require = createRequire(resolve(web, "package.json"));
const cf = resolve(require.resolve("cf/package.json"), "../bin/cf");
const vite = resolve(require.resolve("vite/package.json"), "../bin/vite.js");

/** Run a command of the web app with no usable credential. */
async function run(args) {
  const child = spawn(process.execPath, args, {
    cwd: web,
    env: {
      ...process.env,
      CI: "true",
      CLOUDFLARE_API_TOKEN: "not-a-token",
      CF_SEND_TELEMETRY: "false",
      NO_COLOR: "1",
    },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => (output += chunk));
  }
  const status = await new Promise((done, fail) => child.on("close", done).on("error", fail));
  return { status, output };
}

test("Vite does not build the local configuration", async () => {
  const { status, output } = await run([vite, "build", "--mode", "local"]);
  assert.equal(status, 1);
  assert.match(output, /"local" cannot be used as a mode name/);
});

// This stop is a limit of `cf` for each mode of a Vite project, and not a rule
// for the local mode. Without it, the commands reach the build above, which
// stops. A dry run sends no request.
for (const command of [
  ["deploy"],
  ["workers", "versions", "create"],
  ["workers", "triggers", "deploy"],
]) {
  test(`cf ${command.join(" ")} builds no named mode, so it cannot select the local one`, async () => {
    const { status, output } = await run([cf, ...command, "--mode", "local", "--dry-run"]);
    assert.equal(status, 1);
    assert.match(output, /does not currently support `--mode`/);
  });
}

test("cf deploy of a folder stops for the local configuration", async () => {
  await using directory = await mkdtempDisposable(resolve(tmpdir(), "visonaut-local-"));
  mkdirSync(resolve(directory.path, "site"));
  writeFileSync(resolve(directory.path, "site/index.html"), "local");
  const folder = resolve(directory.path, "site");
  const { status, output } = await run([cf, "deploy", folder, "--mode", "local", "--dry-run"]);
  assert.equal(status, 1);
  assert.match(output, /configures a Worker entrypoint/);
});
