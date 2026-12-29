/**
 * Settings for the private Write page (/admin). It publishes posts by committing files
 * to this repository on GitHub; Vercel then rebuilds the site with them.
 */

export const REPO = {
  owner: "GurvirSinghH",
  name: "gurvirsingh",
  branch: "main",
} as const;

/** Where blog posts live in the repository (read by src/lib/blog.ts). */
export const POSTS_DIR = "src/content/blog";

/** Where images for a post go: <IMAGES_DIR>/<slug>/<file>, served at /images/blog/<slug>/<file>. */
export const IMAGES_DIR = "public/images/blog";
export const IMAGES_URL = "/images/blog";

/** Images wider than this are scaled down before upload. */
export const IMAGE_MAX_WIDTH = 1600;

/** Browser storage keys. Everything the page stores stays in this browser. */
export const TOKEN_KEY = "gs-write-token";
export const DRAFTS_KEY = "gs-write-drafts";

/** How to create a token, shown on the sign-in screen. */
export const TOKEN_HELP_URL = `https://github.com/${REPO.owner}/${REPO.name}#publishing-posts-from-the-write-page`;
export const NEW_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";
