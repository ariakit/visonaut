import { maximumWorkflowJobs, workflowJobsPerPage } from "@visonaut/protocol";
import { CliError, record } from "./errors.js";
import { backoffDelay, githubTransientStatus, transientNetworkError } from "./http.js";

const READ_TIMEOUT_MS = 120_000;
const READ_ATTEMPT_TIMEOUT_MS = 30_000;
const MAX_READ_ATTEMPTS = 8;
// The wait stops growing at this attempt, which is 8 s.
const LONGEST_BACKOFF_ATTEMPT = 4;
const MAX_LIST_READS = 3;
const MAX_ARTIFACTS = 2000;
const ARTIFACTS_PER_PAGE = 100;

interface GitHubReaderParams {
  repository: string;
  token: string;
  fetchImpl?: typeof fetch;
}

interface ListParams {
  path: string;
  field: string;
  pageSize: number;
  maximumEntries: number;
}

function unavailable(status?: number) {
  const detail = status === undefined ? "" : ` (HTTP ${status})`;
  return new CliError(`GitHub capture evidence is unavailable${detail}.`);
}

/** Read the evidence of a workflow run. Each read retries a temporary GitHub failure. */
export function githubReader({ repository, token, fetchImpl = fetch }: GitHubReaderParams) {
  const root = `https://api.github.com/repos/${repository}`;

  const read = async (path: string) => {
    const deadline = performance.now() + READ_TIMEOUT_MS;
    for (let attempt = 1; ; attempt++) {
      let failure: CliError;
      try {
        const remaining = Math.max(1, Math.ceil(deadline - performance.now()));
        const response = await fetchImpl(`${root}${path}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
          },
          redirect: "error",
          signal: AbortSignal.timeout(Math.min(remaining, READ_ATTEMPT_TIMEOUT_MS)),
        });
        if (response.ok) {
          const value: unknown = await response.json();
          if (!record(value)) {
            throw new CliError("GitHub capture evidence is malformed.");
          }
          return value;
        }
        await response.body?.cancel();
        failure = unavailable(response.status);
        if (!githubTransientStatus(response.status)) {
          throw failure;
        }
      } catch (error) {
        if (error instanceof CliError) {
          throw error;
        }
        // Network errors can include URLs and credentials. Never print them.
        failure = unavailable();
        if (!transientNetworkError(error)) {
          throw failure;
        }
      }
      const delay = backoffDelay(Math.min(attempt, LONGEST_BACKOFF_ATTEMPT));
      if (attempt >= MAX_READ_ATTEMPTS || performance.now() + delay >= deadline) {
        throw failure;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  };

  /** Read all pages one time. Returns null when the list changes between two pages. */
  const readPages = async ({ path, field, pageSize, maximumEntries }: ListParams) => {
    const entries: Record<string, unknown>[] = [];
    const separator = path.includes("?") ? "&" : "?";
    let total: number | undefined;
    for (let page = 1; page <= Math.ceil(maximumEntries / pageSize); page++) {
      const body = await read(`${path}${separator}per_page=${pageSize}&page=${page}`);
      const count = Number(body.total_count);
      const values = body[field];
      if (
        !Number.isSafeInteger(body.total_count) ||
        count < 0 ||
        count > maximumEntries ||
        !Array.isArray(values) ||
        !values.every(record)
      ) {
        throw new CliError("The complete GitHub capture inventory is unavailable.");
      }
      if (total !== undefined && count !== total) {
        return null;
      }
      total = count;
      entries.push(...values);
      if (entries.length === total) {
        return entries;
      }
      if (values.length !== pageSize || entries.length > total) {
        break;
      }
    }
    throw new CliError("The GitHub capture inventory is incomplete.");
  };

  const list = async (params: ListParams) => {
    for (let attempt = 1; attempt <= MAX_LIST_READS; attempt++) {
      const entries = await readPages(params);
      if (entries) return entries;
    }
    throw new CliError("The complete GitHub capture inventory is unavailable.");
  };

  return {
    root,
    read,
    jobs: (path: string) =>
      list({
        path,
        field: "jobs",
        pageSize: workflowJobsPerPage,
        maximumEntries: maximumWorkflowJobs,
      }),
    artifacts: (path: string) =>
      list({
        path,
        field: "artifacts",
        pageSize: ARTIFACTS_PER_PAGE,
        maximumEntries: MAX_ARTIFACTS,
      }),
  };
}
