/**
 * Reading and writing blog post files: Markdown with a YAML frontmatter block, in the
 * format plugins/markdownContent.ts expects (title, slug, date, description, tags).
 */

import { parse, stringify } from "yaml";

export interface PostDraft {
  title: string;
  slug: string;
  /** "YYYY-MM-DD" */
  date: string;
  description: string;
  tags: string[];
  /** The post's text, in Markdown. */
  body: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The text of the .md file for a post. */
export function buildPostFile(post: PostDraft): string {
  const front: Record<string, unknown> = {
    title: post.title.trim(),
    slug: post.slug,
    date: post.date,
  };
  if (post.description.trim()) front.description = post.description.trim();
  if (post.tags.length > 0) front.tags = post.tags;
  return `---\n${stringify(front).trimEnd()}\n---\n\n${post.body.trim()}\n`;
}

/** Reads a post file back into its fields. Missing fields come back empty. */
export function parsePostFile(text: string, fallbackSlug: string): PostDraft {
  const match = FRONTMATTER.exec(text);
  const data = (match ? parse(match[1]) : {}) ?? {};
  const body = match ? text.slice(match[0].length) : text;
  const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? "");
  const rawTags = data.tags ?? [];
  return {
    title: String(data.title ?? ""),
    slug: typeof data.slug === "string" ? data.slug : fallbackSlug,
    date,
    description: typeof data.description === "string" ? data.description : "",
    tags: (Array.isArray(rawTags) ? rawTags : [rawTags]).map(String),
    body: body.replace(/^\s*\n/, "").trimEnd(),
  };
}

/** "How I Built Steve!" → "how-i-built-steve" */
export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

/** "ml, Physics ,ml" → ["ml", "physics"] */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(",")) {
    const tag = part.trim().toLowerCase();
    if (tag) seen.add(tag);
  }
  return [...seen];
}

/** Today's date in India, as "YYYY-MM-DD". */
export function todayInIndia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function wordCount(markdown: string): number {
  return markdown.replace(/[#>*_`~[\]()!-]/g, " ").match(/\S+/g)?.length ?? 0;
}

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function base64FromText(text: string): string {
  return base64FromBytes(new TextEncoder().encode(text));
}
