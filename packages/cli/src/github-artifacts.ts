import { downloadCaptureArchive } from "./artifact-archive.js";
import { join } from "node:path";
import {
  CAPTURE_JOB_MAX_BYTES,
  captureJobNames,
  digestJson,
  type CaptureSource,
} from "@visonaut/protocol";
import { CliError, limitError } from "./errors.js";
import { validateEnvironment } from "./environment.js";
import { loadCapture, validateImages } from "./files.js";
import { githubReader } from "./github-api.js";

interface DownloadCapturesParams {
  shards: string[];
  directory: string;
  environment: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  download?: (artifactName: string, directory: string) => Promise<void>;
}

function required(environment: Record<string, string | undefined>, name: string) {
  const value = environment[name];
  if (!value) {
    throw new CliError(`${name} is required for signed submission.`, 2);
  }
  return value;
}

function execution(job: Record<string, unknown>) {
  const started = typeof job.started_at === "string" ? Date.parse(job.started_at) : NaN;
  const completed = typeof job.completed_at === "string" ? Date.parse(job.completed_at) : NaN;
  if (
    job.status !== "completed" ||
    job.conclusion !== "success" ||
    !Number.isFinite(started) ||
    !Number.isFinite(completed) ||
    completed < started ||
    !Number.isSafeInteger(job.runner_id) ||
    Number(job.runner_id) < 1 ||
    !Array.isArray(job.steps) ||
    !job.steps.length ||
    typeof job.runner_name !== "string" ||
    !job.runner_name ||
    !Array.isArray(job.labels) ||
    !job.labels.length
  ) {
    throw new CliError(
      "A required visual job lacks successful execution evidence. Rerun all visual jobs.",
      4,
    );
  }
  return {
    started,
    completed,
    facts: JSON.stringify([
      job.started_at,
      job.completed_at,
      job.runner_id,
      job.runner_name,
      job.labels,
      job.steps,
    ]),
  };
}

/** Only the signed Submit job calls this; candidate manifests cannot select their evidence. */
export async function downloadCaptures({
  shards,
  directory,
  environment,
  fetchImpl = fetch,
  download,
}: DownloadCapturesParams) {
  const repository = required(environment, "GITHUB_REPOSITORY");
  const runId = required(environment, "GITHUB_RUN_ID");
  const attempt = Number(required(environment, "GITHUB_RUN_ATTEMPT"));
  const names = captureJobNames(required(environment, "VISONAUT_CAPTURE_JOB_NAME"));
  if (
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
    !/^[1-9][0-9]*$/.test(runId) ||
    !Number.isSafeInteger(attempt) ||
    attempt < 1 ||
    shards.length < 1 ||
    new Set(shards).size !== shards.length
  ) {
    throw new CliError("The required capture job set is invalid.", 4);
  }
  const github = githubReader({
    repository,
    token: required(environment, "GH_TOKEN"),
    fetchImpl,
  });
  const current = await github.read(`/actions/runs/${runId}`);
  if (
    current.run_attempt !== attempt ||
    String(current.id) !== runId ||
    !["queued", "in_progress"].includes(String(current.status)) ||
    current.conclusion !== null ||
    typeof current.head_sha !== "string"
  ) {
    throw new CliError("The workflow attempt is no longer active.", 4);
  }
  const attemptStart =
    typeof current.run_started_at === "string" ? Date.parse(current.run_started_at) : NaN;
  if (!Number.isFinite(attemptStart)) {
    throw new CliError("The workflow start time is unavailable.");
  }
  const jobs = await github.jobs(`/actions/runs/${runId}/jobs?filter=latest`);
  const captures = jobs.filter(
    (job) => typeof job.name === "string" && names.shard(job.name) !== undefined,
  );
  if (
    captures.length !== shards.length ||
    shards.some((shard) => captures.filter((job) => job.name === names.name(shard)).length !== 1)
  ) {
    throw new CliError("The workflow does not contain exactly the required visual shards.", 4);
  }
  const artifacts = await github.artifacts(`/actions/runs/${runId}/artifacts`);
  const attempts = new Map<number, Record<string, unknown>[]>();
  const attemptJobs = async (sourceAttempt: number) => {
    const known = attempts.get(sourceAttempt);
    if (known) return known;
    const historical = await github.jobs(`/actions/runs/${runId}/attempts/${sourceAttempt}/jobs`);
    attempts.set(sourceAttempt, historical);
    return historical;
  };
  const sources: { shard: string; directory: string; source: CaptureSource }[] = [];
  for (const shard of shards) {
    const wrapper = captures.find((job) => job.name === names.name(shard));
    if (
      !wrapper ||
      String(wrapper.run_id) !== runId ||
      wrapper.head_sha !== current.head_sha ||
      !Number.isSafeInteger(wrapper.run_attempt) ||
      Number(wrapper.run_attempt) > attempt
    ) {
      throw new CliError("A visual job belongs to another run.", 4);
    }
    const wrapperExecution = execution(wrapper);
    let original = wrapper;
    if (wrapperExecution.started >= attemptStart) {
      if (wrapper.run_attempt !== attempt) {
        throw new CliError("A rerun visual shard needs fresh evidence.", 4);
      }
    } else {
      // GitHub copies a carried job into each later attempt, with a new ID and
      // the number of that attempt. The earliest match is the original.
      let matches: Record<string, unknown>[] = [];
      for (let sourceAttempt = 1; sourceAttempt < attempt; sourceAttempt++) {
        const historical = await attemptJobs(sourceAttempt);
        matches = historical.filter((source) => {
          if (source.status !== "completed") return false;
          if (source.conclusion !== "success") return false;
          if (source.name !== wrapper.name) return false;
          if (source.run_attempt !== sourceAttempt) return false;
          if (source.head_sha !== current.head_sha) return false;
          if (String(source.run_id) !== runId) return false;
          const sourceExecution = execution(source);
          return (
            sourceExecution.completed < attemptStart &&
            sourceExecution.facts === wrapperExecution.facts
          );
        });
        if (matches.length) break;
      }
      if (matches.length !== 1 || !matches[0]) {
        throw new CliError(
          "A carried visual job has no unique original execution. Rerun all visual jobs.",
          4,
        );
      }
      original = matches[0];
    }
    const sourceAttempt = Number(original.run_attempt);
    const name = `visonaut-capture-${runId}-${sourceAttempt}-${shard}`;
    const matchingArtifacts = artifacts.filter(
      (artifact) => artifact.name === name && artifact.expired === false,
    );
    const artifact = matchingArtifacts[0];
    if (
      matchingArtifacts.length !== 1 ||
      !artifact ||
      !Number.isSafeInteger(artifact.size_in_bytes) ||
      Number(artifact.size_in_bytes) < 1 ||
      !Number.isSafeInteger(artifact.id) ||
      Number(artifact.id) < 1 ||
      !Number.isSafeInteger(original.id) ||
      Number(original.id) < 1
    ) {
      throw new CliError("A capture artifact expired or is missing. Rerun all visual jobs.", 4);
    }
    const artifactBytes = Number(artifact.size_in_bytes);
    if (artifactBytes > CAPTURE_JOB_MAX_BYTES) {
      throw limitError({
        subject: `The capture artifact ${name} has`,
        value: artifactBytes,
        limit: CAPTURE_JOB_MAX_BYTES,
        unit: "bytes",
      });
    }
    const target = join(directory, shard);
    await (download
      ? download(name, target)
      : downloadCaptureArchive({
          url: `${github.root}/actions/artifacts/${artifact.id}/zip`,
          token: required(environment, "GH_TOKEN"),
          directory: target,
          fetchImpl,
        }));
    const local = await loadCapture(target);
    await validateImages(local);
    await validateEnvironment(local.directory, local.manifest);
    if (
      local.manifest.run.workflowRunId !== runId ||
      local.manifest.run.workflowAttempt !== sourceAttempt ||
      local.manifest.run.testedSha !== environment.GITHUB_SHA ||
      local.manifest.shard.key !== shard
    ) {
      throw new CliError("A capture artifact does not match its successful source job.", 4);
    }
    sources.push({
      shard,
      directory: local.directory,
      source: {
        shardKey: shard,
        workflowAttempt: sourceAttempt,
        jobId: String(original.id),
        jobName: names.name(shard),
        manifestDigest: await digestJson(local.manifest),
        artifactId: String(artifact.id),
        artifactName: name,
      },
    });
  }
  const after = await github.read(`/actions/runs/${runId}`);
  if (
    after.run_attempt !== attempt ||
    after.head_sha !== current.head_sha ||
    after.conclusion !== null
  ) {
    throw new CliError("The workflow changed during capture download.", 4);
  }
  return sources;
}
