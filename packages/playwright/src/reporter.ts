import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import {
  FIXED_DIGEST,
  createDiscoveryReceipt,
  parseManifest,
  sha256,
  validateManifestProfiles,
} from "@visonaut/protocol";
import type { CandidateDiscovery, Manifest, RunProvenance } from "@visonaut/protocol";
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestError,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";
import { CAPTURE_CONTENT_TYPE, CAPTURE_STARTED_CONTENT_TYPE } from "./visual.js";
import { discoverInventory, inventoryEntry } from "./discovery.js";
import { assertCaptureJobBounds } from "./submit-bounds.js";

export interface ReporterOptions {
  outputFile?: string;
  /** The reporter sends the fixed digest in `planDigest`, so the caller sets none. */
  run: Omit<RunProvenance, "planDigest">;
  shard: Manifest["shard"];
  /** Repository root and expected invocation for workflow-owned collection discovery. */
  discovery?: {
    repositoryRoot: string;
    expectedInvocation?: string[];
    expectedProjects?: string[];
  };
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid capture attachment ${label}`);
  }
  return { ...value };
}

async function attachmentBytes(attachment: TestResult["attachments"][number]): Promise<Buffer> {
  if (attachment.body) {
    return attachment.body;
  }
  if (attachment.path) {
    return readFile(attachment.path);
  }
  throw new Error("Capture attachment has no data");
}

function selectResult(test: TestCase): TestResult {
  const result = test.results.at(-1);
  // An earlier passing result must never conceal a later failed attempt.
  if (
    !result ||
    result.status !== "passed" ||
    test.expectedStatus !== "passed" ||
    result.errors.length
  ) {
    throw new Error(`Test ${test.id} has no final successful attempt`);
  }
  return result;
}

async function playwrightVersion(): Promise<string> {
  const require = createRequire(import.meta.url);
  const packageFile = require.resolve("@playwright/test/package.json");
  const value: unknown = JSON.parse(await readFile(packageFile, "utf8"));
  const packageInfo = record(value, "Playwright package");
  if (typeof packageInfo.version !== "string") {
    throw new Error("Cannot determine Playwright version");
  }
  return packageInfo.version;
}

async function adapterVersion(): Promise<string> {
  const value: unknown = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  const packageInfo = record(value, "adapter package");
  if (typeof packageInfo.version !== "string") {
    throw new Error("Cannot determine adapter version");
  }
  return packageInfo.version;
}

/** Writes only final successful attempts. A failed run produces no manifest. */
export default class VisonautReporter implements Reporter {
  private collectedTests: { test: TestCase; identity: ReturnType<typeof inventoryEntry> }[] = [];
  private discovery?: CandidateDiscovery;
  private outputFile = "";
  private receiptFile = "";
  private errors: TestError[] = [];

  constructor(private readonly options: ReporterOptions) {}

  async onBegin(config: FullConfig, suite: Suite): Promise<void> {
    this.collectedTests = suite.allTests().map((test) => ({
      test,
      identity: inventoryEntry(test, this.options.discovery?.repositoryRoot),
    }));
    this.outputFile = path.resolve(
      config.rootDir,
      this.options.outputFile ?? "visonaut/manifest.json",
    );
    // Failed reruns must not leave an older manifest that a later job can upload.
    this.receiptFile = path.join(path.dirname(this.outputFile), "receipt.json");
    await rm(this.outputFile, { force: true });
    await rm(this.receiptFile, { force: true });
    await rm(path.join(path.dirname(this.outputFile), "images"), { recursive: true, force: true });
    if (this.options.discovery) {
      const { repositoryRoot, expectedInvocation, expectedProjects } = this.options.discovery;
      if (!path.isAbsolute(repositoryRoot)) {
        throw new Error("Trusted discovery requires an absolute repositoryRoot");
      }
      this.discovery = await discoverInventory({
        config,
        suite,
        repositoryRoot,
        expectedInvocation,
        expectedProjects,
      });
    }
  }

  onError(error: TestError): void {
    this.errors.push(error);
  }

  async onEnd(result: FullResult): Promise<{ status: "failed" } | undefined> {
    try {
      if (result.status !== "passed" || this.errors.length) {
        throw new Error("Visonaut refuses a failed or incomplete Playwright run");
      }
      if (!this.collectedTests.length || !this.outputFile) {
        throw new Error("Visonaut reporter did not receive a test suite");
      }
      const tests: Manifest["tests"] = [];
      const captures: unknown[] = [];
      const profiles = new Map<string, unknown>();
      const images = new Set<string>();
      let imageBytes = 0;
      let imageFileBytes = 0;
      const directory = path.dirname(this.outputFile);
      await mkdir(path.join(directory, "images"), { recursive: true });
      for (const { test, identity } of this.collectedTests) {
        const finalResult = selectResult(test);
        tests.push({
          ...identity,
          retry: finalResult.retry,
          status: "passed",
        });
        const metadata = finalResult.attachments.filter(
          (attachment) => attachment.contentType === CAPTURE_CONTENT_TYPE,
        );
        const starts = finalResult.attachments.filter(
          (attachment) => attachment.contentType === CAPTURE_STARTED_CONTENT_TYPE,
        );
        const startedTokens = new Set<string>();
        for (const start of starts) {
          const marker = record(
            JSON.parse((await attachmentBytes(start)).toString("utf8")),
            "capture start",
          );
          if (typeof marker.attemptToken !== "string" || startedTokens.has(marker.attemptToken)) {
            throw new Error("Capture start marker is invalid or duplicated");
          }
          startedTokens.add(marker.attemptToken);
        }
        if (metadata.length !== startedTokens.size) {
          throw new Error("A required capture started but did not complete successfully");
        }
        let expectedOrdinal = 0;
        for (const attachment of metadata) {
          const payload = record(
            JSON.parse((await attachmentBytes(attachment)).toString("utf8")),
            "metadata",
          );
          if (
            typeof payload.attemptToken !== "string" ||
            !startedTokens.delete(payload.attemptToken)
          ) {
            throw new Error("Capture completion does not match its start marker");
          }
          if (payload.ordinal !== expectedOrdinal++) {
            throw new Error("Capture attachments have missing or duplicate ordinals");
          }
          if (typeof payload.imageAttachment !== "string") {
            throw new Error("Capture attachment does not identify image bytes");
          }
          const matches = finalResult.attachments.filter(
            (entry) => entry.name === payload.imageAttachment && entry.contentType === "image/png",
          );
          const imageAttachment = matches[0];
          if (matches.length !== 1 || !imageAttachment) {
            throw new Error("Capture image attachment is missing or ambiguous");
          }
          const bytes = await attachmentBytes(imageAttachment);
          if (
            imageAttachment.path &&
            path.basename(path.dirname(imageAttachment.path)).startsWith("visonaut-attachment-")
          ) {
            await rm(path.dirname(imageAttachment.path), { recursive: true, force: true });
          }
          const image = record(payload.image, "image");
          // A Node.js buffer can have a shared buffer, which the digest does
          // not accept. The copy of one image has a plain buffer.
          const imageDigest = await sha256(Uint8Array.from(bytes));
          if (image.digest !== imageDigest || image.bytes !== bytes.byteLength) {
            throw new Error("Capture image bytes do not match the attachment");
          }
          const capture = record(payload.capture, "capture");
          if (capture.testId !== test.id || capture.testRetry !== finalResult.retry) {
            throw new Error("Capture belongs to another test attempt");
          }
          const profile = record(payload.profile, "profile");
          if (typeof profile.digest !== "string") {
            throw new Error("Capture has no profile digest");
          }
          const previous = profiles.get(profile.digest);
          if (previous && JSON.stringify(previous) !== JSON.stringify(profile)) {
            throw new Error("Conflicting capture profile records");
          }
          profiles.set(profile.digest, profile);
          // Keep one image in memory at a time for large capture shards.
          if (!images.has(imageDigest)) {
            await writeFile(path.join(directory, "images", `${imageDigest}.png`), bytes);
            images.add(imageDigest);
            imageFileBytes += bytes.byteLength;
          }
          imageBytes += bytes.byteLength;
          captures.push({
            ...capture,
            ordinal: captures.length,
            image: { ...image, path: `images/${imageDigest}.png` },
          });
        }
      }
      const manifest = parseManifest({
        schemaVersion: "1.0",
        producer: {
          name: "@visonaut/playwright",
          version: await adapterVersion(),
          nodeVersion: process.versions.node,
          playwrightVersion: await playwrightVersion(),
        },
        run: { ...this.options.run, planDigest: FIXED_DIGEST },
        shard: this.options.shard,
        profiles: [...profiles.values()],
        tests,
        captures,
        ...(this.discovery ? { discovery: this.discovery } : {}),
      });
      await validateManifestProfiles(manifest);
      const manifestText = `${JSON.stringify(manifest)}\n`;
      assertCaptureJobBounds({
        manifestBytes: Buffer.byteLength(manifestText),
        images: images.size,
        imageBytes,
        imageFileBytes,
      });
      const temporary = `${this.outputFile}.${process.pid}.tmp`;
      await writeFile(temporary, manifestText);
      await rename(temporary, this.outputFile);
      if (manifest.discovery) {
        const receipt = await createDiscoveryReceipt(manifest);
        const temporaryReceipt = `${this.receiptFile}.${process.pid}.tmp`;
        await writeFile(temporaryReceipt, `${JSON.stringify(receipt)}\n`);
        await rename(temporaryReceipt, this.receiptFile);
      }
      return undefined;
    } catch (error) {
      await rm(this.outputFile, { force: true });
      if (this.receiptFile) {
        await rm(this.receiptFile, { force: true });
      }
      process.stderr.write(`Visonaut: ${error instanceof Error ? error.message : String(error)}\n`);
      return { status: "failed" };
    } finally {
      for (const { test } of this.collectedTests) {
        for (const result of test.results) {
          for (const attachment of result.attachments) {
            if (
              attachment.contentType === "image/png" &&
              attachment.name.startsWith("visonaut-image-") &&
              attachment.path &&
              path.basename(path.dirname(attachment.path)).startsWith("visonaut-attachment-")
            ) {
              await rm(path.dirname(attachment.path), { recursive: true, force: true });
            }
          }
        }
      }
    }
  }
}

export type { RunProvenance } from "@visonaut/protocol";
