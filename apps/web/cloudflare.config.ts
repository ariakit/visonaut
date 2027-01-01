import { bindings, defineConfig, triggers } from "cf/config";

const shared = {
  compatibilityDate: "2026-09-22",
  compatibilityFlags: ["nodejs_compat"],
  previewUrls: false,
  limits: {
    cpuMs: 240000,
    subrequests: 250000,
  },
  observability: {
    enabled: true,
    traces: {
      enabled: true,
    },
  },
};

const secrets = {
  BETTER_AUTH_SECRET: bindings.secret(),
  CAPABILITY_SECRET: bindings.secret(),
  GITHUB_CLIENT_SECRET: bindings.secret(),
  GITHUB_APP_PRIVATE_KEY: bindings.secret(),
  GITHUB_WEBHOOK_SECRET: bindings.secret(),
};

const preview = {
  ...shared,
  name: "visonaut-preview",
  entrypoint: "src/server.ts",
  workersDev: true,
  domains: ["preview.visonaut.com"],
  env: {
    VISONAUT_ENVIRONMENT: bindings.text("preview"),
    VISONAUT_REPOSITORY: bindings.text("ariakit/ariakit"),
    VISONAUT_LAUNCH_ENABLED: bindings.text("false"),
    VISONAUT_ORIGIN: bindings.text("https://preview.visonaut.com"),
    GITHUB_REPOSITORY_ID: bindings.text("104133653"),
    VISONAUT_PROJECT_ID: bindings.text("ariakit"),
    VISONAUT_API_LIMITS: bindings.text("{}"),
    VISONAUT_OPERATIONS_BUDGET: bindings.text("{}"),
    VISONAUT_STATUS_CREATOR_ID: bindings.text(""),
  },
};

const schedule = triggers.scheduled({ schedule: "*/5 * * * *" });

const live = {
  ...shared,
  name: "visonaut",
  entrypoint: "src/server.ts",
  workersDev: true,
  domains: ["visonaut.com"],
  // The D1 primary is in ENAM. Run each request near it, and not near the
  // visitor, because one page makes several D1 round trips.
  placement: { region: "aws:us-east-1" },
  triggers: [
    schedule,
    triggers.queue({
      name: "visonaut-production-operations",
      maxBatchSize: 1,
      maxBatchTimeout: 1,
      maxConcurrency: 1,
      maxRetries: 5,
      // The handler asks for this delay when it catches a failure. This key
      // gives the same delay to a failure that it cannot catch.
      retryDelay: 60,
      deadLetterQueue: "visonaut-production-dead-letter",
    }),
  ],
  env: {
    ...secrets,
    VISONAUT_ENVIRONMENT: bindings.text("production"),
    VISONAUT_REPOSITORY: bindings.text("ariakit/ariakit"),
    VISONAUT_LAUNCH_ENABLED: bindings.text("true"),
    VISONAUT_ORIGIN: bindings.text("https://visonaut.com"),
    GITHUB_CLIENT_ID: bindings.text("Iv23lihLxwLZeW7tlh5u"),
    GITHUB_APP_ID: bindings.text("5028451"),
    GITHUB_INSTALLATION_ID: bindings.text("163661534"),
    GITHUB_REPOSITORY_ID: bindings.text("104133653"),
    GITHUB_OWNER_ID: bindings.text("40200111"),
    VISONAUT_PROJECT_ID: bindings.text("ariakit"),
    VISONAUT_WORKFLOW_OWNED: bindings.text(
      '{"callerWorkflowPath":".github/workflows/ci.yml","reusableWorkflowPath":".github/workflows/app.yml","submitJobName":"App / Visual Submit","captureJobName":"App / Visual Capture ({shard})"}',
    ),
    VISONAUT_ALLOW_MAIN_DISPATCH: bindings.text("false"),
    // Warn at 3 GiB and pause new runs at 4 GiB, because the database is near
    // the default limit of 2 GiB. D1 stops at 10 GB.
    VISONAUT_API_LIMITS: bindings.text(
      '{"databaseWarningBytes":3221225472,"databaseAdmissionBytes":4294967296}',
    ),
    VISONAUT_OPERATIONS_BUDGET: bindings.text("{}"),
    VISONAUT_STATUS_CREATOR_ID: bindings.text("332309535"),
    DB: bindings.d1({ name: "visonaut", id: "3c0b122f-9186-4d34-80a8-09a50eed2cc1" }),
    IMAGES: bindings.r2({ name: "visonaut-images" }),
    QUARANTINE: bindings.r2({ name: "visonaut-quarantine" }),
    OPERATIONS: bindings.queue({ name: "visonaut-production-operations" }),
    // The deploy workflow tags each version with its commit, and /health
    // returns that tag.
    CF_VERSION_METADATA: bindings.versionMetadata(),
  },
};

const liveFence = {
  ...live,
  entrypoint: "src/cutover-fence.ts",
  // A deploy must not restore the consumer that the operator removed for the
  // fence. A deploy does not remove a consumer that this list omits.
  triggers: [schedule],
};

// Local development only. This mode never deploys. It has no domain and no
// workers.dev address, and it declares no R2 bucket, queue, or service: a
// deploy creates a missing bucket or queue. The D1 binding has an ID that is
// not a database, so a deploy creates none. The local runner adds the other
// bindings and the secret values.
const local = {
  ...shared,
  name: "visonaut-local",
  // This file does not exist on purpose, so no build of this mode can exist.
  // Vite also refuses a mode with the name "local". The local runner loads the
  // built preview Worker and does not read this key.
  entrypoint: "src/the-local-environment-never-deploys.ts",
  workersDev: false,
  env: {
    ...secrets,
    VISONAUT_ENVIRONMENT: bindings.text("local"),
    VISONAUT_REPOSITORY: bindings.text("local/fixture"),
    VISONAUT_LAUNCH_ENABLED: bindings.text("true"),
    VISONAUT_ORIGIN: bindings.text("http://127.0.0.1:4184"),
    GITHUB_CLIENT_ID: bindings.text("local"),
    GITHUB_APP_ID: bindings.text("11"),
    GITHUB_INSTALLATION_ID: bindings.text("12"),
    GITHUB_REPOSITORY_ID: bindings.text("13"),
    GITHUB_OWNER_ID: bindings.text("14"),
    VISONAUT_PROJECT_ID: bindings.text("local"),
    VISONAUT_WORKFLOW_OWNED: bindings.text(
      '{"callerWorkflowPath":".github/workflows/ci.yml","reusableWorkflowPath":".github/workflows/app.yml","submitJobName":"Submit","captureJobName":"Capture ({shard})"}',
    ),
    VISONAUT_ALLOW_MAIN_DISPATCH: bindings.text("false"),
    VISONAUT_API_LIMITS: bindings.text("{}"),
    VISONAUT_OPERATIONS_BUDGET: bindings.text("{}"),
    VISONAUT_STATUS_CREATOR_ID: bindings.text(""),
    // `cf d1` refuses the nil UUID.
    DB: bindings.d1({ name: "visonaut-local", id: "00000000-0000-4000-8000-000000000000" }),
  },
};

/** Select the Worker of a Vite mode. Only an explicit `--mode` selects production. */
export default defineConfig(({ mode }) => {
  switch (mode) {
    case "live":
      return { worker: live };
    case "live-fence":
      return { worker: liveFence };
    case "local":
      return { worker: local };
    case "preview":
    // Vite uses these modes when a command names none. They must not select
    // the production Worker.
    case "production":
    case "development":
    // `cf` commands that do not build, such as `cf d1`, have no mode.
    case undefined:
      return { worker: preview };
    default:
      throw new Error(`Unknown mode of the Worker configuration: ${mode}`);
  }
});
