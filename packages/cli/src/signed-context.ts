import { appendFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CapturePagesReceipt } from "@visonaut/protocol";
import { CliError, record } from "./errors.js";
import { githubReader } from "./github-api.js";
import { githubToken } from "./http.js";
import { writeSubmission } from "./submission.js";
import type { Submission } from "./submission.js";

/** Find the signed Submit job of this process and write the prepared submission with it. */
export async function bindSubmission(
  pending: Omit<Submission, "job">,
  directory: string,
  origin: URL,
  environment: Record<string, string | undefined>,
) {
  const token = await githubToken(origin, environment);
  const encoded = token.split(".")[1];
  if (!encoded) {
    throw new CliError("GitHub returned an invalid signed identity.", 4);
  }
  const claims: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  if (
    !record(claims) ||
    claims.job_workflow_sha !== environment.GITHUB_SHA ||
    !/^[1-9][0-9]*$/.test(String(claims.check_run_id))
  ) {
    throw new CliError("Submit did not use this commit's visual workflow.", 4);
  }
  const { repository, workflowRunId } = pending.run;
  const github = githubReader({ repository, token: environment.GH_TOKEN ?? "" });
  const jobs = await github.jobs(
    `/actions/runs/${workflowRunId}/attempts/${environment.GITHUB_RUN_ATTEMPT}/jobs`,
  );
  const checkRunUrl = `${github.root}/check-runs/${claims.check_run_id}`;
  const matches = jobs.filter((job) => job.check_run_url === checkRunUrl);
  const job = matches[0];
  if (
    matches.length !== 1 ||
    !job ||
    !Number.isSafeInteger(job.id) ||
    Number(job.id) < 1 ||
    job.name !== environment.VISONAUT_SUBMIT_JOB_NAME
  ) {
    throw new CliError("The signed Submit job identity is ambiguous.", 4);
  }
  const attempt = Number(environment.GITHUB_RUN_ATTEMPT);
  const submission: Submission = {
    ...pending,
    run: { ...pending.run, workflowAttempt: attempt },
    job: { id: String(job.id), attempt },
  };
  await writeSubmission(directory, submission);
  return submission;
}

/**
 * Write the receipt of the run and tell the workflow its artifact name. The
 * workflow uploads the file as one ordinary artifact, and the service reads
 * the manifest digest from the artifact name.
 */
export async function writeReceipt(
  receipt: CapturePagesReceipt,
  directory: string,
  environment: Record<string, string | undefined>,
) {
  if (!environment.GITHUB_OUTPUT) {
    throw new CliError("GITHUB_OUTPUT is required.", 2);
  }
  const receiptFile = join(directory, "receipt.json");
  const temporary = `${receiptFile}.tmp`;
  await writeFile(temporary, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  await rename(temporary, receiptFile);
  await appendFile(
    environment.GITHUB_OUTPUT,
    `name=${receipt.artifactName}\npath=${receiptFile}\n`,
  );
}
