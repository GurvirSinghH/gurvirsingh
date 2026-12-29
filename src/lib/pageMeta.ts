/**
 * Title and description of every page, used for the browser tab title (see Layout)
 * and for the <head> tags written into each prerendered page (scripts/prerender.mjs).
 */

import { externalWriting } from "../data/externalWriting";
import { projects } from "../data/projects";
import { site } from "../data/site";
import { posts } from "./blog";

export interface PageMeta {
  title: string;
  description: string;
  /** Keep the page out of search results and the sitemap. */
  noindex?: boolean;
}

const DEFAULT: PageMeta = {
  title: `${site.name} — AI & Data Science`,
  description:
    "Gurvir Singh — B.Tech CSE student building machine learning tools, now learning physics-informed ML and LLM interpretability.",
};

const NOT_FOUND: PageMeta = {
  title: `Page not found — ${site.name}`,
  description: "The page you are looking for does not exist.",
};

function page(title: string, description: string): PageMeta {
  return { title: `${title} — ${site.name}`, description };
}

const pages: Record<string, PageMeta> = {
  "/": DEFAULT,
  "/projects": page(
    "Projects",
    "Projects I have built or am working on, and ideas I am exploring.",
  ),
  "/blog": page("Blog", "Longer pieces on things I am learning, building, and trying to understand."),
  "/learning": page(
    "Learning",
    "What I am learning right now (physics-informed ML, LLM interpretability and web development) and what I am interested in.",
  ),
  "/about": page(
    "About",
    "About Gurvir Singh: education, interests, programming languages and tools, and contact details.",
  ),
  "/cv": page("CV", "Curriculum vitae of Gurvir Singh (PDF)."),
  // The private Write page (src/pages/Admin.tsx).
  "/admin": { ...page("Write", "Private page for writing and publishing blog posts."), noindex: true },
};

for (const project of projects) {
  if (project.details) {
    pages[project.details] = page(project.title, project.subtitle ?? project.description);
  }
}
for (const post of posts) {
  pages[`/blog/${post.slug}`] = page(post.title, post.description || DEFAULT.description);
}

/** Meta for a path such as "/projects/ghost-battery"; unknown paths get the "not found" meta. */
export function pageMeta(path: string): PageMeta {
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return pages[normalized] ?? NOT_FOUND;
}

export const notFoundMeta = NOT_FOUND;

/** Every page to prerender. */
export const prerenderPaths: string[] = Object.keys(pages);

/** Pages listed in sitemap.xml: all of them, except private pages and the Blog page while it is empty. */
export const sitemapPaths: string[] = prerenderPaths.filter(
  (path) =>
    !pages[path].noindex && (path !== "/blog" || posts.length > 0 || externalWriting.length > 0),
);
