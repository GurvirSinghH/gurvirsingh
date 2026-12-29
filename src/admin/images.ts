/**
 * Images added to a post. They stay in the browser until the post is published, then go
 * up in the same commit as the post.
 */

import { IMAGE_MAX_WIDTH } from "./config";

export const ACCEPTED_IMAGES = "image/png,image/jpeg,image/webp,image/gif";

export interface PendingImage {
  /** File name in the post's image folder, e.g. "results-chart.webp". */
  name: string;
  blob: Blob;
  /** Temporary address used to show the image in the preview. */
  previewUrl: string;
  /** The post's slug when the image was added: its path in the text uses it. */
  slug: string;
}

/**
 * Scales a large photo down to IMAGE_MAX_WIDTH and re-saves it as WebP, so posts load
 * quickly. GIFs (which may be animated) and small images are kept as they are.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; extension: string }> {
  const original = { blob: file as Blob, extension: extensionOf(file) };
  if (file.type === "image/gif" || typeof createImageBitmap !== "function") return original;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return original;
  }
  const scale = Math.min(1, IMAGE_MAX_WIDTH / bitmap.width);
  if (scale === 1 && file.size <= 400_000) {
    bitmap.close();
    return original;
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob || blob.type !== "image/webp" || (scale === 1 && blob.size >= file.size)) return original;
  return { blob, extension: "webp" };
}

function extensionOf(file: File): string {
  const fromType = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[file.type];
  return fromType ?? file.name.split(".").pop()?.toLowerCase() ?? "img";
}

/** A tidy, unused file name: "My Chart (1).PNG" → "my-chart-1.png". */
export function imageFileName(original: string, extension: string, taken: Set<string>): string {
  const base =
    original
      .replace(/\.[^.]+$/, "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "image";
  let name = `${base}.${extension}`;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}.${extension}`;
  return name;
}

/** Alt text suggested from a file name: "results-chart.png" → "Results chart". */
export function altFromFileName(original: string): string {
  const words = original.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Image";
}
