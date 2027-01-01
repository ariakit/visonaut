import configuration from "../cloudflare.config.ts";

type WorkerMode = "preview" | "live" | "live-fence" | "local";

interface Binding {
  type: string;
  value?: unknown;
}

/** Read the Worker that the configuration declares for a mode. */
export function readWorker(mode: WorkerMode) {
  return configuration({ mode, isPreview: false }).worker;
}

/** Read the plain text variables of a Worker. Secrets have no value here. */
export function textVariables(worker: { env: Record<string, Binding> }) {
  const variables: Record<string, string> = {};
  for (const [name, binding] of Object.entries(worker.env)) {
    if (binding.type !== "text") continue;
    variables[name] = String(binding.value);
  }
  return variables;
}
