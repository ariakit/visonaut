import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readWorker } from "../../../apps/web/tooling/worker-config.ts";

const workflow = await readFile(new URL("../deploy.yml", import.meta.url), "utf8");
const migration = workflow.slice(
  workflow.indexOf("  schema-migration:"),
  workflow.indexOf("  web-cutover:"),
);

test("keeps normal and selected schema migrations after retiring one-time conversion", () => {
  assert.match(workflow, /options: \[migrate, preview-web, production-fence\]/);
  assert.doesNotMatch(
    workflow,
    /preview-comparator|VISONAUT_PREVIEW_CONTAINER_RETIREMENT_VERIFIED/,
  );
  assert.doesNotMatch(
    workflow,
    /simplification-cutover\/run\.mjs|VISONAUT_CUTOVER|inputs\.action == '(inspect|convert)'/,
  );
  // The command takes the database ID and not the binding. Without --local, it
  // changes the remote database, so both jobs must name the one of production.
  const { id } = readWorker("live").env.DB;
  const databases = [...workflow.matchAll(/cf d1 migrations apply\s+([\w-]+)/g)];
  assert.deepEqual(
    databases.map(([, database]) => database),
    [id, id],
  );
  assert.match(migration, /inputs\.action == 'migrate'/);
  assert.match(migration, /run: node \.github\/workflows\/scripts\/deploy-credentials\.mjs/);
  assert.match(
    migration,
    /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_MIGRATIONS_API_TOKEN \}\}/,
  );
  assert.match(migration, /migration_command=\(pnpm exec cf d1 migrations apply\s+[\w-]+\)/);
  assert.match(migration, /timeout --signal=TERM --kill-after=15s 300s/);
  assert.match(migration, /No automatic retry/);
});

test("requires the exact migration target and both fence acknowledgments before using credentials", () => {
  const checkStart = migration.indexOf(
    "      - name: Check the exact target and fence acknowledgments",
  );
  const checkEnd = migration.indexOf("      - name: Check the exact migration target", checkStart);
  const source = migration.slice(checkStart, checkEnd).match(/<<'JS'\n([\s\S]*?)\n          JS/);
  assert.ok(source);
  assert.ok(checkEnd < migration.indexOf("${{ secrets."));
  const check = new Function("process", source[1]);
  const approved = {
    CLOUDFLARE_ACCOUNT_ID: "b04f3af3f0f10a6b9481bc23ba974eca",
    VISONAUT_MIGRATION_WRITE_FENCE: "true",
    VISONAUT_MIGRATION_CONSUMERS_FENCED: "true",
  };
  for (const target of ["production"]) {
    const env = { ...approved, VISONAUT_MIGRATION_TARGET: target };
    assert.doesNotThrow(() => check({ env }));
    for (const field of ["VISONAUT_MIGRATION_WRITE_FENCE", "VISONAUT_MIGRATION_CONSUMERS_FENCED"]) {
      assert.throws(() => check({ env: { ...env, [field]: "false" } }), /fence acknowledgments/);
    }
    assert.throws(
      () => check({ env: { ...env, CLOUDFLARE_ACCOUNT_ID: "another-account" } }),
      /Invalid migration target/,
    );
  }
  for (const target of ["preview", "unknown"]) {
    assert.throws(
      () => check({ env: { ...approved, VISONAUT_MIGRATION_TARGET: target } }),
      /Invalid migration target/,
    );
  }
});
