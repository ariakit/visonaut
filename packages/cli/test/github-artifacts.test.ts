import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CAPTURE_JOB_MAX_BYTES, digestJson } from "@visonaut/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateImages } from "../src/files.js";
import { downloadCaptures } from "../src/github-artifacts.js";
import { fixture, skipBackoffWaits } from "./fixture.js";

const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function setup() {
  const local = await fixture();
  const root = await mkdtemp(join(tmpdir(), "visonaut-artifacts-test-"));
  directories.push(local.directory, root);
  const osImage = { os: "ubuntu24", imageVersion: "20260922.1", architecture: "x64" };
  const fonts = [{ root: 0, file: "font.ttf", digest: "a".repeat(64) }];
  const profile = {
    osImageDigest: await digestJson(osImage),
    fontsDigest: await digestJson(fonts),
  };
  for (const entry of local.manifest.profiles) {
    delete entry.profile.comparisonPolicyDigest;
    delete entry.profile.comparisonEngineVersion;
    Object.assign(entry.profile, profile);
    entry.digest = await digestJson(entry.profile);
    for (const capture of local.manifest.captures) {
      capture.profileDigest = entry.digest;
    }
  }
  local.manifest.shard.key = "linux";
  await writeFile(local.manifestPath, JSON.stringify(local.manifest));
  await writeFile(
    join(local.directory, "environment.json"),
    JSON.stringify({ osImage, fonts, profile, systemFontRootCount: 1, fontPackage: null }),
  );
  const runId = local.manifest.run.workflowRunId;
  const captureJobName = "App / Visual Capture ({shard})";
  const environment = {
    GITHUB_REPOSITORY: local.manifest.run.repository,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_SHA: local.manifest.run.testedSha,
    GH_TOKEN: "token",
    VISONAUT_CAPTURE_JOB_NAME: captureJobName,
  };
  const run = {
    id: Number(runId),
    run_attempt: 1,
    status: "in_progress",
    conclusion: null,
    head_sha: "b".repeat(40),
    run_started_at: "2026-09-22T14:00:00Z",
  };
  const capture = {
    id: 99,
    name: "App / Visual Capture (linux)",
    run_id: Number(runId),
    run_attempt: 1,
    head_sha: run.head_sha,
    status: "completed",
    conclusion: "success",
    started_at: "2026-09-22T14:00:01Z",
    completed_at: "2026-09-22T14:01:00Z",
    runner_id: 10,
    runner_name: "runner",
    labels: ["ubuntu"],
    steps: [
      {
        name: "Capture",
        number: 1,
        status: "completed",
        conclusion: "success",
        started_at: "2026-09-22T14:00:01Z",
        completed_at: "2026-09-22T14:01:00Z",
      },
    ],
  };
  const artifact = {
    id: 55,
    size_in_bytes: 1024,
    name: `visonaut-capture-${runId}-1-linux`,
    expired: false,
  };
  let jobs = [capture];
  let artifacts = [artifact];
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/artifacts")) {
      return Response.json({ total_count: artifacts.length, artifacts });
    }
    if (url.pathname.endsWith("/jobs")) {
      return Response.json({ total_count: jobs.length, jobs });
    }
    return Response.json(run);
  };
  const download = async (_name: string, target: string) => {
    await mkdir(target, { recursive: true });
    await cp(local.directory, target, { recursive: true });
  };
  return {
    local,
    root,
    environment,
    run,
    capture,
    artifact,
    fetchImpl,
    download,
    setJobs: (value: typeof jobs) => {
      jobs = value;
    },
    setArtifacts: (value: typeof artifacts) => {
      artifacts = value;
    },
  };
}

it("selects exact successful source artifacts and validates their image/profile bytes", async () => {
  const test = await setup();
  const sources = await downloadCaptures({
    shards: ["linux"],
    directory: test.root,
    environment: test.environment,
    fetchImpl: test.fetchImpl,
    download: test.download,
  });
  expect(sources[0]?.source).toMatchObject({
    jobName: "App / Visual Capture (linux)",
    workflowAttempt: 1,
    jobId: "99",
    artifactId: "55",
    artifactName: test.artifact.name,
    manifestDigest: await digestJson(test.local.manifest),
  });
});
it.each(["failed", "missing", "duplicate", "extra", "unclosed", "expired"])(
  "rejects a %s required shard before download",
  async (kind) => {
    const test = await setup();
    if (kind === "failed") {
      test.capture.conclusion = "failure";
    }
    if (kind === "missing") {
      test.setJobs([]);
    }
    if (kind === "duplicate") {
      test.setJobs([test.capture, { ...test.capture, id: 100 }]);
    }
    if (kind === "extra") {
      test.setJobs([
        test.capture,
        { ...test.capture, id: 100, name: "App / Visual Capture (safari)" },
      ]);
    }
    if (kind === "unclosed") {
      test.capture.name = "App / Visual Capture (linux";
    }
    if (kind === "expired") {
      test.artifact.expired = true;
    }
    let downloaded = false;
    await expect(
      downloadCaptures({
        shards: ["linux"],
        directory: test.root,
        environment: test.environment,
        fetchImpl: test.fetchImpl,
        download: async () => {
          downloaded = true;
        },
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(downloaded).toBe(false);
  },
);
it("names the limit of a capture artifact that is too large before download", async () => {
  const test = await setup();
  test.artifact.size_in_bytes = CAPTURE_JOB_MAX_BYTES + 1;
  const download = vi.fn(test.download);
  await expect(
    downloadCaptures({
      shards: ["linux"],
      directory: test.root,
      environment: test.environment,
      fetchImpl: test.fetchImpl,
      download,
    }),
  ).rejects.toThrow(
    `The capture artifact ${test.artifact.name} has 1,073,741,825 bytes. The limit is 1,073,741,824 bytes.`,
  );
  expect(download).not.toHaveBeenCalled();
});
it("names the limit when the images of the captures are too large together", async () => {
  const local = await fixture();
  directories.push(local.directory);
  const [capture] = local.manifest.captures;
  if (!capture) {
    throw new Error("Expected fixture capture");
  }
  // The sum is checked before the image file is read.
  capture.image.bytes = CAPTURE_JOB_MAX_BYTES + 1;
  await expect(validateImages(local)).rejects.toThrow(
    "The images of the capture job have at least 1,073,741,825 bytes. The limit is 1,073,741,824 bytes.",
  );
});
it("keeps only a non-rerun shard's verified original attempt", async () => {
  const test = await setup();
  test.environment.GITHUB_RUN_ATTEMPT = "2";
  test.run.run_attempt = 2;
  test.run.run_started_at = "2026-09-22T15:00:00Z";
  const source = { ...test.capture };
  test.capture.run_attempt = 2;
  test.capture.id = 199;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/attempts/1/jobs")) {
      return Response.json({ total_count: 1, jobs: [source] });
    }
    return test.fetchImpl(input, init);
  };
  const sources = await downloadCaptures({
    shards: ["linux"],
    directory: test.root,
    environment: test.environment,
    fetchImpl,
    download: test.download,
  });
  expect(sources[0]?.source).toMatchObject({
    workflowAttempt: 1,
    jobId: "99",
    jobName: "App / Visual Capture (linux)",
    artifactName: test.artifact.name,
  });
});
it("carries a successful second execution after an earlier failed visual attempt", async () => {
  const test = await setup();
  test.environment.GITHUB_RUN_ATTEMPT = "3";
  test.run.run_attempt = 3;
  test.run.run_started_at = "2026-09-22T16:00:00Z";
  const source = { ...test.capture, id: 299, run_attempt: 2 };
  const failed = { ...source, id: 199, run_attempt: 1, conclusion: "failure" };
  test.capture.run_attempt = 3;
  test.capture.id = 399;
  test.artifact.name = `visonaut-capture-${test.environment.GITHUB_RUN_ID}-2-linux`;
  test.local.manifest.run.workflowAttempt = 2;
  test.local.manifest.shard.sourceAttempt = 2;
  await writeFile(test.local.manifestPath, JSON.stringify(test.local.manifest));
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/attempts/1/jobs"))
      return Response.json({ total_count: 1, jobs: [failed] });
    if (url.pathname.includes("/attempts/2/jobs"))
      return Response.json({ total_count: 1, jobs: [source] });
    return test.fetchImpl(input, init);
  };
  const sources = await downloadCaptures({
    shards: ["linux"],
    directory: test.root,
    environment: test.environment,
    fetchImpl,
    download: test.download,
  });
  expect(sources[0]?.source).toMatchObject({
    workflowAttempt: 2,
    jobId: "299",
    artifactName: test.artifact.name,
  });
});
// GitHub copies a carried job into each attempt, with a new ID and the number of
// that attempt: https://github.com/ariakit/visonaut/issues/765
it("finds the original of a capture that two partial reruns carried", async () => {
  const test = await setup();
  test.environment.GITHUB_RUN_ATTEMPT = "3";
  test.run.run_attempt = 3;
  test.run.run_started_at = "2026-09-22T16:00:00Z";
  const original = { ...test.capture };
  const copy = { ...original, id: 199, run_attempt: 2 };
  test.capture.run_attempt = 3;
  test.capture.id = 299;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/attempts/1/jobs")) {
      return Response.json({ total_count: 1, jobs: [original] });
    }
    if (url.pathname.includes("/attempts/2/jobs")) {
      return Response.json({ total_count: 1, jobs: [copy] });
    }
    return test.fetchImpl(input, init);
  };
  const sources = await downloadCaptures({
    shards: ["linux"],
    directory: test.root,
    environment: test.environment,
    fetchImpl,
    download: test.download,
  });
  expect(sources[0]?.source).toMatchObject({
    workflowAttempt: 1,
    jobId: "99",
    artifactName: test.artifact.name,
  });
});
it("refuses two jobs of the earliest attempt with the same execution", async () => {
  const test = await setup();
  test.environment.GITHUB_RUN_ATTEMPT = "2";
  test.run.run_attempt = 2;
  test.run.run_started_at = "2026-09-22T15:00:00Z";
  const original = { ...test.capture };
  test.capture.run_attempt = 2;
  test.capture.id = 199;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/attempts/1/jobs")) {
      return Response.json({ total_count: 2, jobs: [original, { ...original, id: 100 }] });
    }
    return test.fetchImpl(input, init);
  };
  await expect(
    downloadCaptures({
      shards: ["linux"],
      directory: test.root,
      environment: test.environment,
      fetchImpl,
      download: test.download,
    }),
  ).rejects.toThrow("no unique original execution");
});

describe("GitHub failures", () => {
  const downloadWith = async (fail: (jobReads: number) => Response | Error | undefined) => {
    const test = await setup();
    let jobReads = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      if (new URL(String(input)).pathname.endsWith("/jobs")) {
        jobReads += 1;
        const failure = fail(jobReads);
        if (failure instanceof Error) throw failure;
        if (failure) return failure;
      }
      return test.fetchImpl(input, init);
    };
    const result = downloadCaptures({
      shards: ["linux"],
      directory: test.root,
      environment: test.environment,
      fetchImpl,
      download: test.download,
    });
    // The test reads the failure after it reads the number of requests.
    const error = await result.then(
      () => null,
      (reason: unknown) => reason,
    );
    return { error, jobReads };
  };

  it.each([
    ["an HTTP 502", () => new Response("Server Error", { status: 502 })],
    ["a network error", () => new TypeError("fetch failed")],
  ])("continues after %s", async (_name, failure) => {
    const delays = skipBackoffWaits();
    const { error, jobReads } = await downloadWith((read) => (read === 1 ? failure() : undefined));
    expect(error).toBeNull();
    expect(jobReads).toBe(2);
    expect(delays).toHaveLength(1);
  });

  it("stops with the status after 8 failures", async () => {
    const delays = skipBackoffWaits();
    const { error, jobReads } = await downloadWith(() => new Response(null, { status: 502 }));
    expect(error).toMatchObject({
      message: "GitHub capture evidence is unavailable (HTTP 502).",
    });
    expect(jobReads).toBe(8);
    expect(delays.map((delay) => Math.floor(delay / 1000))).toEqual([1, 2, 4, 8, 8, 8, 8]);
  });

  it.each([401, 403, 404, 429])("does not retry HTTP %i", async (status) => {
    const { error, jobReads } = await downloadWith(() => new Response(null, { status }));
    expect(error).toMatchObject({
      message: `GitHub capture evidence is unavailable (HTTP ${status}).`,
    });
    expect(jobReads).toBe(1);
  });

  it("does not print the text of a network error", async () => {
    skipBackoffWaits();
    const { error } = await downloadWith(() => new TypeError("secret-url"));
    expect(error).toMatchObject({ message: "GitHub capture evidence is unavailable." });
  });
});

it("reads small pages of jobs, and reads them again when a job is added", async () => {
  const test = await setup();
  const jobs = [
    test.capture,
    ...Array.from({ length: 30 }, (_, index) => ({
      ...test.capture,
      id: 1000 + index,
      name: `Other ${index}`,
    })),
  ];
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/jobs")) return test.fetchImpl(input, init);
    requests.push(url.search);
    const page = Number(url.searchParams.get("page"));
    if (requests.length === 2) {
      jobs.push({ ...test.capture, id: 2000, name: "Added" });
    }
    return Response.json({
      total_count: jobs.length,
      jobs: jobs.slice((page - 1) * 30, page * 30),
    });
  };
  const sources = await downloadCaptures({
    shards: ["linux"],
    directory: test.root,
    environment: test.environment,
    fetchImpl,
    download: test.download,
  });
  expect(sources).toHaveLength(1);
  expect(requests).toEqual([
    "?filter=latest&per_page=30&page=1",
    "?filter=latest&per_page=30&page=2",
    "?filter=latest&per_page=30&page=1",
    "?filter=latest&per_page=30&page=2",
  ]);
});
it("requires a fresh artifact when a capture shard executed in this rerun", async () => {
  const test = await setup();
  test.environment.GITHUB_RUN_ATTEMPT = "2";
  test.run.run_attempt = 2;
  test.capture.run_attempt = 2;
  await expect(
    downloadCaptures({
      shards: ["linux"],
      directory: test.root,
      environment: test.environment,
      fetchImpl: test.fetchImpl,
      download: test.download,
    }),
  ).rejects.toThrow("expired or is missing");
});
it("rejects mutated image bytes and rendering evidence after download", async () => {
  const test = await setup();
  const capture = test.local.manifest.captures[0];
  if (!capture) {
    throw new Error("Expected fixture capture");
  }
  await writeFile(join(test.local.directory, capture.image.path), "forged");
  await expect(
    downloadCaptures({
      shards: ["linux"],
      directory: test.root,
      environment: test.environment,
      fetchImpl: test.fetchImpl,
      download: test.download,
    }),
  ).rejects.toThrow("digest");
});
