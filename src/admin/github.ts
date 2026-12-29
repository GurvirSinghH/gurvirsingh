/**
 * The few GitHub API calls the Write page needs. Every call is made from the browser with
 * the signed-in token; nothing goes through a server of ours.
 */

import { REPO } from "./config";

const API = "https://api.github.com";
const repoPath = `/repos/${REPO.owner}/${REPO.name}`;

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function messageFor(status: number): string {
  switch (status) {
    case 401:
      return "GitHub didn't accept the token. Check that it was copied in full and hasn't expired.";
    case 403:
      return `This token isn't allowed to do that. It needs Contents: Read and write on the ${REPO.name} repository.`;
    case 404:
      return "GitHub couldn't find that file or repository.";
    case 409:
    case 422:
      return "The repository changed while saving. Try again.";
    default:
      return `GitHub returned an error (${status}). Try again in a minute.`;
  }
}

async function request<T>(
  token: string,
  path: string,
  { raw = false, ...init }: RequestInit & { raw?: boolean } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new GitHubError("Couldn't reach GitHub. Check your connection and try again.", 0);
  }
  if (!response.ok) throw new GitHubError(messageFor(response.status), response.status);
  return (raw ? response.text() : response.json()) as Promise<T>;
}

export interface Account {
  login: string;
}

/** Checks the token belongs to the site's owner and can see the repository. */
export async function verifyToken(token: string): Promise<Account> {
  const user = await request<{ login: string }>(token, "/user");
  if (user.login.toLowerCase() !== REPO.owner.toLowerCase()) {
    throw new GitHubError(
      `This token belongs to @${user.login}. This page only works for @${REPO.owner}.`,
      403,
    );
  }
  const repo = await request<{ permissions?: { push?: boolean } }>(token, repoPath);
  if (repo.permissions && repo.permissions.push === false) {
    throw new GitHubError(`@${user.login} can't make changes to ${REPO.owner}/${REPO.name}.`, 403);
  }
  return { login: user.login };
}

export interface RemoteFile {
  name: string;
  path: string;
  type: string;
}

/** The files in a folder of the repository; an empty list if the folder doesn't exist yet. */
export async function listFolder(token: string, path: string): Promise<RemoteFile[]> {
  try {
    const items = await request<RemoteFile[] | RemoteFile>(
      token,
      `${repoPath}/contents/${path}?ref=${REPO.branch}`,
    );
    return Array.isArray(items) ? items.filter((item) => item.type === "file") : [];
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return [];
    throw error;
  }
}

export function readTextFile(token: string, path: string): Promise<string> {
  return request<string>(token, `${repoPath}/contents/${path}?ref=${REPO.branch}`, { raw: true });
}

export interface FileChange {
  path: string;
  /** New content, base64-encoded. Leave out to delete the file. */
  base64?: string;
}

/**
 * Writes and deletes files as one commit on the branch, so a post and its images go live
 * together and the site is rebuilt once.
 */
export async function commitChanges(token: string, message: string, changes: FileChange[]): Promise<string> {
  const post = <T,>(path: string, body: unknown) =>
    request<T>(token, repoPath + path, { method: "POST", body: JSON.stringify(body) });

  // Upload new contents first; they can be reused if the commit has to be retried.
  const entries = await Promise.all(
    changes.map(async ({ path, base64 }) => {
      if (base64 === undefined) return { path, mode: "100644", type: "blob", sha: null };
      const blob = await post<{ sha: string }>("/git/blobs", { content: base64, encoding: "base64" });
      return { path, mode: "100644", type: "blob", sha: blob.sha };
    }),
  );

  for (let attempt = 1; ; attempt++) {
    const ref = await request<{ object: { sha: string } }>(token, `${repoPath}/git/ref/heads/${REPO.branch}`);
    const head = await request<{ tree: { sha: string } }>(token, `${repoPath}/git/commits/${ref.object.sha}`);
    const tree = await post<{ sha: string }>("/git/trees", { base_tree: head.tree.sha, tree: entries });
    const commit = await post<{ sha: string }>("/git/commits", {
      message,
      tree: tree.sha,
      parents: [ref.object.sha],
    });
    try {
      await request(token, `${repoPath}/git/refs/heads/${REPO.branch}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
      return commit.sha;
    } catch (error) {
      // Someone else changed the branch in the meantime: build on the new head once more.
      if (attempt < 2 && error instanceof GitHubError && error.status === 422) continue;
      throw error;
    }
  }
}
