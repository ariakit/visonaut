import {
  CAPTURE_JOB_MAX_BYTES,
  CAPTURE_JOB_MAX_IMAGES,
  CAPTURE_MANIFEST_MAX_BYTES,
} from "@visonaut/protocol";

/**
 * The bounds of the Submit image check, which the CLI applies to each capture.
 * A test compares them with imageLimits of @visonaut/compare, which this
 * published package does not bundle.
 */
export const submitBounds = {
  maxEncodedBytes: 2 * 1024 * 1024,
  maxPixels: 2_100_000,
  maxDimension: 8192,
};

export interface SubmitBoundsParams {
  item: string;
  variantKey: string;
  width: number;
  height: number;
  bytes: number;
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

/**
 * Fail at capture time, with the name of the item, for an image that Submit
 * would refuse. Both keys passed validateKey, so they are safe to print.
 */
export function assertSubmitBounds({ item, variantKey, width, height, bytes }: SubmitBoundsParams) {
  const name = `${item} (${variantKey})`;
  const pixels = width * height;
  if (pixels > submitBounds.maxPixels) {
    throw new Error(
      `${name}: ${width}x${height} is ${formatCount(pixels)} pixels. The limit is ${formatCount(submitBounds.maxPixels)}.`,
    );
  }
  if (width > submitBounds.maxDimension || height > submitBounds.maxDimension) {
    throw new Error(
      `${name}: ${width}x${height} has a side above ${formatCount(submitBounds.maxDimension)} pixels.`,
    );
  }
  if (bytes > submitBounds.maxEncodedBytes) {
    throw new Error(
      `${name}: ${formatCount(bytes)} bytes is above the limit of ${formatCount(submitBounds.maxEncodedBytes)} bytes.`,
    );
  }
}

export interface CaptureJobBoundsParams {
  manifestBytes: number;
  /** The count of different image files. */
  images: number;
  /** The sum for all captures, which counts a shared image file each time, as Submit does. */
  imageBytes: number;
  /** The sum for the different image files. */
  imageFileBytes: number;
}

/**
 * Fail in the capture job for a capture bundle that Submit would refuse. Submit
 * also counts the small environment and receipt files, and checks again.
 */
export function assertCaptureJobBounds({
  manifestBytes,
  images,
  imageBytes,
  imageFileBytes,
}: CaptureJobBoundsParams) {
  const advice = "Split the captures into more shards.";
  if (images > CAPTURE_JOB_MAX_IMAGES) {
    throw new Error(
      `The capture job has ${formatCount(images)} images. The limit is ${formatCount(CAPTURE_JOB_MAX_IMAGES)}. ${advice}`,
    );
  }
  if (imageBytes > CAPTURE_JOB_MAX_BYTES) {
    throw new Error(
      `The images of the capture job have ${formatCount(imageBytes)} bytes. The limit is ${formatCount(CAPTURE_JOB_MAX_BYTES)} bytes. ${advice}`,
    );
  }
  if (manifestBytes > CAPTURE_MANIFEST_MAX_BYTES) {
    throw new Error(
      `The manifest of the capture job has ${formatCount(manifestBytes)} bytes. The limit is ${formatCount(CAPTURE_MANIFEST_MAX_BYTES)} bytes. ${advice}`,
    );
  }
  const fileBytes = imageFileBytes + manifestBytes;
  if (fileBytes > CAPTURE_JOB_MAX_BYTES) {
    throw new Error(
      `The files of the capture job have ${formatCount(fileBytes)} bytes. The limit is ${formatCount(CAPTURE_JOB_MAX_BYTES)} bytes. ${advice}`,
    );
  }
}
