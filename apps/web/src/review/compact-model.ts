import type { ReviewImage, ReviewItem, ReviewModel, ReviewVariant } from "./model.ts";

/** The address of a stored image. An answer names only an image with another address. */
export function reviewImageUrl(id: string) {
  return `/images/${id}`;
}

export interface CompactReviewImage extends Omit<ReviewImage, "url"> {
  /** Only for an image that is not at `reviewImageUrl`, such as a fixture. */
  url?: string;
}

/**
 * The facts that many variants of an answer share. A run has few different
 * ones, so the answer has each of them one time.
 */
export interface ReviewMetadata extends Pick<
  ReviewVariant,
  "label" | "labelParts" | "cli" | "policy" | "threshold"
> {}

/**
 * A variant of an answer. It has no read-only reason and no mark of a deleted
 * decision: the header of a closed run has them one time, and the reader gives
 * them to each variant.
 */
export interface CompactReviewVariant extends Omit<
  ReviewVariant,
  | keyof ReviewMetadata
  | "reference"
  | "candidate"
  | "diff"
  | "rejectDisabledReason"
  | "approveDisabledReason"
  | "decisionDeleted"
> {
  reference: number | null;
  candidate: number | null;
  diff: number | null;
  metadata: number;
}

export interface CompactReviewModel extends Omit<ReviewModel, "items"> {
  format: "compact-review-3";
  images: CompactReviewImage[];
  metadata: ReviewMetadata[];
  items: Array<{ key: string; name: string; variants: CompactReviewVariant[] }>;
}

/** The answer of the second request of a run page: one page of unchanged screenshots. */
export interface CompactCapturePage extends Pick<
  CompactReviewModel,
  "images" | "metadata" | "items"
> {
  format: "review-captures-2";
  page: number;
  pages: number;
}

/** Send shared evidence and policy fields once. */
export function compactReviewModel(model: ReviewModel): CompactReviewModel {
  return { ...model, format: "compact-review-3", ...compactReviewItems(model.items) };
}

export function compactReviewItems(
  list: ReviewItem[],
): Pick<CompactReviewModel, "images" | "metadata" | "items"> {
  const images: CompactReviewImage[] = [];
  const imageIndexes = new Map<string, number>();
  const sources: ReviewImage[] = [];
  const metadata: ReviewMetadata[] = [];
  const metadataIndexes = new Map<string, number>();
  const imageIndex = (image: ReviewImage | null) => {
    if (!image) return null;
    let index = imageIndexes.get(image.id);
    if (index !== undefined) {
      const existing = sources[index];
      if (
        !existing ||
        existing.url !== image.url ||
        existing.width !== image.width ||
        existing.height !== image.height ||
        existing.expired !== image.expired
      ) {
        throw new Error("Shared image identity has inconsistent evidence.");
      }
      return index;
    }
    index = images.length;
    const { url, ...stored } = image;
    images.push(url === reviewImageUrl(image.id) ? stored : image);
    sources.push(image);
    imageIndexes.set(image.id, index);
    return index;
  };
  const items = list.map((item) => ({
    key: item.key,
    name: item.name,
    variants: item.variants.map((variant) => {
      const {
        reference,
        candidate,
        diff,
        label,
        labelParts,
        cli,
        policy,
        threshold,
        rejectDisabledReason: _rejectDisabledReason,
        approveDisabledReason: _approveDisabledReason,
        decisionDeleted: _decisionDeleted,
        ...fields
      } = variant;
      const shared = { label, labelParts, cli, policy, threshold };
      const key = JSON.stringify(shared);
      let index = metadataIndexes.get(key);
      if (index === undefined) {
        index = metadata.length;
        metadata.push(shared);
        metadataIndexes.set(key, index);
      }
      return {
        ...fields,
        reference: imageIndex(reference),
        candidate: imageIndex(candidate),
        diff: imageIndex(diff),
        metadata: index,
      };
    }),
  }));
  return { images, metadata, items };
}
