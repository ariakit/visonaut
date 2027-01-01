import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CAPTURE_JOB_MAX_BYTES,
  CAPTURE_JOB_MAX_IMAGES,
  CAPTURE_MANIFEST_MAX_BYTES,
} from "@visonaut/protocol";
import { zip } from "./archive-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { downloadCaptureArchive, extractCaptureArchive } from "../src/artifact-archive.js";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

const required = [
  { name: "manifest.json", bytes: Buffer.from("{}") },
  { name: "environment.json", bytes: Buffer.from("{}") },
];
async function fixture(entries: Parameters<typeof zip>[0] = required) {
  const root = await mkdtemp(join(tmpdir(), "visonaut-zip-test-"));
  directories.push(root);
  const archive = join(root, "capture.zip");
  const target = join(root, "capture");
  await writeFile(archive, zip(entries));
  return { archive, target };
}

it("extracts only bounded regular capture files with private permissions", async () => {
  const image = Buffer.from("image");
  const test = await fixture([
    ...required,
    { name: "receipt.json", bytes: Buffer.from("{}") },
    { name: `images/${"a".repeat(64)}.png`, bytes: image },
  ]);
  await extractCaptureArchive(test.archive, test.target);
  expect(await readFile(join(test.target, `images/${"a".repeat(64)}.png`))).toEqual(image);
  expect((await stat(join(test.target, "manifest.json"))).mode & 0o777).toBe(0o600);
});
it.each([
  { name: "../outside", bytes: Buffer.from("attack") },
  { name: "images/../../outside", bytes: Buffer.from("attack") },
  { name: "unrelated.bin", bytes: Buffer.from("attack") },
  { name: "images/link", bytes: Buffer.from("target"), mode: 0o120777 },
  { name: "manifest.json", bytes: Buffer.from("duplicate") },
])("rejects unsafe archive entry %j before creating any output", async (entry) => {
  const test = await fixture([...required, entry]);
  await expect(extractCaptureArchive(test.archive, test.target)).rejects.toThrow(
    "The capture archive is malformed.",
  );
  await expect(stat(test.target)).rejects.toMatchObject({ code: "ENOENT" });
});
function imageEntries(count: number) {
  const bytes = Buffer.from("image");
  return Array.from({ length: count }, (_, index) => ({
    name: `images/${index.toString(16).padStart(64, "0")}.png`,
    bytes,
  }));
}

// The size of the file list is checked before any name in it.
const longName = { name: "a".repeat(65000), bytes: Buffer.from("image") };

it("extracts a shard above the earlier limits of 5,000 files and 8 MiB", async () => {
  const manifest = Buffer.alloc(8 * 1024 * 1024 + 1, " ");
  const test = await fixture([
    { name: "manifest.json", bytes: manifest },
    { name: "environment.json", bytes: Buffer.from("{}") },
    ...imageEntries(5000),
  ]);
  await extractCaptureArchive(test.archive, test.target);
  expect((await stat(join(test.target, "manifest.json"))).size).toBe(manifest.length);
  expect(await readdir(join(test.target, "images"))).toHaveLength(5000);
}, 30000);
it("extracts a large manifest that the archive stores without compression", async () => {
  const manifest = Buffer.alloc(21 * 1024 * 1024, " ");
  const test = await fixture([
    { name: "manifest.json", bytes: manifest, stored: true },
    { name: "environment.json", bytes: Buffer.from("{}") },
  ]);
  await extractCaptureArchive(test.archive, test.target);
  expect((await stat(join(test.target, "manifest.json"))).size).toBe(manifest.length);
});
it.each([
  {
    limit: "manifest size",
    entries: [
      {
        name: "manifest.json",
        bytes: Buffer.from("{}"),
        declaredSize: CAPTURE_MANIFEST_MAX_BYTES + 1,
      },
      { name: "environment.json", bytes: Buffer.from("{}") },
    ],
    message: "manifest.json has 67,108,865 bytes. The limit is 67,108,864 bytes.",
  },
  {
    limit: "image size",
    entries: [
      ...required,
      {
        name: `images/${"b".repeat(64)}.png`,
        bytes: Buffer.from("small"),
        declaredSize: 21 * 1024 * 1024,
      },
    ],
    message: `images/${"b".repeat(64)}.png has 22,020,096 bytes. The limit is 20,971,520 bytes.`,
  },
  {
    limit: "file count",
    entries: [...required, ...imageEntries(CAPTURE_JOB_MAX_IMAGES + 3)],
    message: "The capture archive has 20,005 files. The limit is 20,004 files.",
  },
  {
    limit: "file list size",
    entries: [...required, ...Array.from({ length: 70 }, () => longName)],
    message:
      "The file list of the capture archive has 4,553,341 bytes. The limit is 4,194,304 bytes.",
  },
  {
    limit: "extracted size",
    entries: [
      ...required,
      ...imageEntries(52).map((entry) => ({ ...entry, declaredSize: 20 * 1024 * 1024 })),
    ],
    message:
      "The extracted capture archive has at least 1,090,519,044 bytes. The limit is 1,073,741,824 bytes.",
  },
])("names the $limit limit before creating any output", async ({ entries, message }) => {
  const test = await fixture(entries);
  await expect(extractCaptureArchive(test.archive, test.target)).rejects.toThrow(message);
  await expect(stat(test.target)).rejects.toMatchObject({ code: "ENOENT" });
});
it("limits actual inflation even when the archive lies about expanded size", async () => {
  const test = await fixture([
    ...required,
    { name: `images/${"b".repeat(64)}.png`, bytes: Buffer.alloc(100_000), declaredSize: 5 },
  ]);
  await expect(extractCaptureArchive(test.archive, test.target)).rejects.toThrow(
    "The capture archive is malformed.",
  );
  await expect(stat(join(test.target, `images/${"b".repeat(64)}.png`))).rejects.toMatchObject({
    code: "ENOENT",
  });
});
it("rejects corrupt expanded bytes before writing their file", async () => {
  const test = await fixture([
    ...required,
    { name: `images/${"c".repeat(64)}.png`, bytes: Buffer.from("image"), corrupt: true },
  ]);
  await expect(extractCaptureArchive(test.archive, test.target)).rejects.toThrow(
    "The capture archive is malformed.",
  );
  await expect(stat(join(test.target, `images/${"c".repeat(64)}.png`))).rejects.toMatchObject({
    code: "ENOENT",
  });
});
it("downloads the exact artifact and never forwards credentials across the signed redirect", async () => {
  const root = await mkdtemp(join(tmpdir(), "visonaut-download-test-"));
  directories.push(root);
  const target = join(root, "capture");
  const read = vi.fn<typeof fetch>(async (_input, init) => {
    if (read.mock.calls.length === 1) {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer github-token");
      return new Response(null, {
        status: 302,
        headers: { location: "https://storage.example/capture.zip" },
      });
    }
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    return new Response(zip(required));
  });
  await downloadCaptureArchive({
    url: "https://api.github.com/repos/ariakit/ariakit/actions/artifacts/55/zip",
    token: "github-token",
    directory: target,
    fetchImpl: read,
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[0]?.[0]).toContain("artifacts/55/zip");
  expect(await readFile(join(target, "manifest.json"), "utf8")).toBe("{}");
  await expect(stat(`${target}.zip`)).rejects.toMatchObject({ code: "ENOENT" });
});
it("rejects excessive download length before consuming archive bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "visonaut-download-test-"));
  directories.push(root);
  await expect(
    downloadCaptureArchive({
      url: "https://api.github.com/artifacts/55/zip",
      token: "token",
      directory: join(root, "capture"),
      fetchImpl: async () =>
        new Response("x", { headers: { "content-length": String(CAPTURE_JOB_MAX_BYTES + 1) } }),
    }),
  ).rejects.toThrow(
    "The capture archive has 1,073,741,825 bytes. The limit is 1,073,741,824 bytes.",
  );
});
it("does not call an archive malformed when its download fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "visonaut-download-test-"));
  directories.push(root);
  await expect(
    downloadCaptureArchive({
      url: "https://api.github.com/artifacts/55/zip",
      token: "token",
      directory: join(root, "capture"),
      fetchImpl: async () => new Response("Not found", { status: 404 }),
    }),
  ).rejects.toThrow("The capture archive cannot be downloaded.");
});
