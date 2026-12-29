/**
 * The private Write page (/admin): sign in with a GitHub token, write a post in Markdown
 * with a live preview, and publish it. Publishing commits the post (and its images) to
 * the repository; Vercel then rebuilds the site with it.
 *
 * Loaded on demand by src/pages/AdminRoute.tsx, so none of this reaches other visitors.
 * Nothing here is shown until the token is confirmed to belong to the site's owner.
 * Drafts are kept in this browser only and are not uploaded until published.
 */

import { marked } from "marked";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { DRAFTS_KEY, IMAGES_DIR, IMAGES_URL, POSTS_DIR, TOKEN_HELP_URL, TOKEN_KEY } from "../admin/config";
import { commitChanges, GitHubError, listFolder, readTextFile, verifyToken, type FileChange } from "../admin/github";
import { ACCEPTED_IMAGES, altFromFileName, imageFileName, prepareImage, type PendingImage } from "../admin/images";
import {
  base64FromBytes,
  base64FromText,
  buildPostFile,
  DATE,
  parsePostFile,
  parseTags,
  SLUG,
  slugify,
  todayInIndia,
  wordCount,
  type PostDraft,
} from "../admin/postFile";
import PageHeader from "../components/PageHeader";
import SectionHeading from "../components/SectionHeading";
import { site } from "../data/site";
import { formatDate } from "../lib/formatDate";

/* ---------- storage (this browser only) ---------- */

function savedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeToken(token: string, remember: boolean) {
  try {
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  } catch {
    // Storage blocked: the sign-in lasts until the page is closed.
  }
}

function forgetToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing stored.
  }
}

interface Draft extends PostDraft {
  id: string;
  /** Slug of the live post this draft changes; null for a post that isn't published yet. */
  publishedSlug: string | null;
  /** True once the address was typed by hand, so it stops following the title. */
  slugEdited: boolean;
  /** When the draft was last saved in this browser (ms since 1970). */
  savedAt: number;
}

function loadDrafts(): Record<string, Draft> {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Draft>) : {};
  } catch {
    return {};
  }
}

function storeDrafts(drafts: Record<string, Draft>) {
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    // Storage full or blocked: drafts last until the page is closed.
  }
}

/* ---------- helpers ---------- */

interface LivePost {
  /** Path of the post's file in the repository. */
  path: string;
  post: PostDraft;
}

const errorText = (error: unknown) =>
  error instanceof GitHubError ? error.message : "Something went wrong. Try again.";

const isEmpty = (draft: Draft) => !draft.title.trim() && !draft.body.trim() && !draft.description.trim();

const sameAsLive = (draft: Draft, live: LivePost | undefined) =>
  !!live && buildPostFile(draft) === buildPostFile(live.post);

const clock = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);

const siteHost = site.url.replace(/^https?:\/\//, "");

const fieldClass =
  "w-full border border-rule-strong bg-wash px-3 py-2.5 text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";
const labelClass = "font-mono text-[0.7rem] font-medium tracking-[0.14em] text-faint uppercase";

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="mt-2">{children}</div>
      {error ? (
        <p id={`${id}-error`} className="mt-2 text-sm text-signal">
          {error}
        </p>
      ) : (
        hint && <p className="mt-2 text-sm text-faint">{hint}</p>
      )}
    </div>
  );
}

function Badge({ tone, children }: { tone: "live" | "draft" | "changed"; children: ReactNode }) {
  const dot = {
    live: "bg-cerulean",
    draft: "border border-faint",
    changed: "bg-signal",
  }[tone];
  return (
    <span className="inline-flex items-center gap-2 border border-rule-strong px-2.5 py-1 font-mono text-[0.64rem] font-medium tracking-[0.14em] whitespace-nowrap text-ink uppercase">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

/* ---------- page ---------- */

type Auth =
  | { state: "checking" }
  | { state: "signed-out"; error?: string }
  | { state: "signed-in"; token: string; login: string };

export default function Admin() {
  const [auth, setAuth] = useState<Auth>({ state: "checking" });

  useEffect(() => {
    const token = savedToken();
    if (!token) {
      setAuth({ state: "signed-out" });
      return;
    }
    let active = true;
    verifyToken(token).then(
      (account) => active && setAuth({ state: "signed-in", token, login: account.login }),
      (error) => {
        if (!active) return;
        // A rejected token is forgotten; a network problem keeps it for the next try.
        if (error instanceof GitHubError && error.status !== 0) forgetToken();
        setAuth({ state: "signed-out", error: errorText(error) });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  if (auth.state === "checking") {
    return (
      <PageHeader title="Write" eyebrow="Private">
        <p>Checking your sign-in…</p>
      </PageHeader>
    );
  }

  if (auth.state === "signed-out") {
    return (
      <SignIn
        error={auth.error}
        onSignedIn={(token, login) => setAuth({ state: "signed-in", token, login })}
      />
    );
  }

  return (
    <Desk
      token={auth.token}
      login={auth.login}
      onSignOut={() => {
        forgetToken();
        setAuth({ state: "signed-out" });
      }}
    />
  );
}

/* ---------- sign in ---------- */

function SignIn({ error, onSignedIn }: { error?: string; onSignedIn: (token: string, login: string) => void }) {
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(error);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setMessage("Paste your GitHub token first.");
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const account = await verifyToken(value);
      storeToken(value, remember);
      onSignedIn(value, account.login);
    } catch (err) {
      setMessage(errorText(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Write" eyebrow="Private">
        <p>
          This page is only for {site.name}. Sign in with your GitHub token to write and publish blog
          posts.
        </p>
      </PageHeader>

      <form onSubmit={submit} className="max-w-xl space-y-6" noValidate>
        <Field
          id="write-token"
          label="GitHub token"
          hint="Kept only in this browser, and only ever sent to GitHub."
        >
          <input
            id="write-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            className={`${fieldClass} font-mono text-sm`}
          />
        </Field>

        <label htmlFor="write-remember" className="flex items-center gap-3 text-muted">
          <input
            id="write-remember"
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="size-4 accent-[var(--color-accent)]"
          />
          Stay signed in on this device
        </label>

        {message && (
          <p role="alert" className="border-l-2 border-signal pl-3 text-ink">
            {message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <a href={TOKEN_HELP_URL} className="link">
            How to make a token
          </a>
        </div>
      </form>
    </>
  );
}

/* ---------- signed in: posts and editor ---------- */

function Desk({ token, login, onSignOut }: { token: string; login: string; onSignOut: () => void }) {
  const [live, setLive] = useState<Record<string, LivePost> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(loadDrafts);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);

  const loadLive = useCallback(async () => {
    setLoadError(null);
    try {
      const files = (await listFolder(token, POSTS_DIR)).filter((file) => file.name.endsWith(".md"));
      const entries = await Promise.all(
        files.map(async (file) => {
          const post = parsePostFile(await readTextFile(token, file.path), file.name.replace(/\.md$/, ""));
          return [post.slug, { path: file.path, post }] as const;
        }),
      );
      setLive(Object.fromEntries(entries));
    } catch (error) {
      setLoadError(errorText(error));
    }
  }, [token]);

  useEffect(() => {
    loadLive();
  }, [loadLive]);

  const saveDraft = useCallback((draft: Draft) => {
    setDrafts((previous) => {
      const next = { ...previous, [draft.id]: { ...draft, savedAt: Date.now() } };
      storeDrafts(next);
      return next;
    });
  }, []);

  const dropDraft = useCallback((id: string) => {
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[id];
      storeDrafts(next);
      return next;
    });
  }, []);

  function startNew() {
    const id = `new-${Date.now().toString(36)}`;
    const draft: Draft = {
      id,
      publishedSlug: null,
      slugEdited: false,
      savedAt: Date.now(),
      title: "",
      slug: "",
      date: todayInIndia(),
      description: "",
      tags: [],
      body: "",
    };
    setDrafts((previous) => ({ ...previous, [id]: draft }));
    setNotice(null);
    setOpenId(id);
  }

  function openLive(slug: string) {
    const id = `post-${slug}`;
    const post = live?.[slug]?.post;
    if (!post) return;
    if (!drafts[id]) {
      setDrafts((previous) => ({
        ...previous,
        [id]: { ...post, id, publishedSlug: slug, slugEdited: true, savedAt: Date.now() },
      }));
    }
    setNotice(null);
    setOpenId(id);
  }

  function close(draft: Draft) {
    const livePost = draft.publishedSlug ? live?.[draft.publishedSlug] : undefined;
    if ((!draft.publishedSlug && isEmpty(draft)) || sameAsLive(draft, livePost)) dropDraft(draft.id);
    else saveDraft(draft);
    setOpenId(null);
  }

  const open = openId ? drafts[openId] : undefined;
  if (open) {
    const livePost = open.publishedSlug ? live?.[open.publishedSlug] : undefined;
    const taken = new Set(Object.keys(live ?? {}).filter((slug) => slug !== open.publishedSlug));
    return (
      <Editor
        key={open.id}
        draft={open}
        live={livePost}
        takenSlugs={taken}
        token={token}
        onChange={saveDraft}
        onClose={close}
        onDelete={() => {
          dropDraft(open.id);
          setOpenId(null);
          setNotice("Draft deleted.");
        }}
        onPublished={(post, path, wasLive) => {
          setLive((previous) => ({ ...previous, [post.slug]: { path, post } }));
          dropDraft(open.id);
          setOpenId(null);
          setNotice(
            <>
              {wasLive ? "Changes to " : "Published "}
              <strong className="text-ink">“{post.title}”</strong>
              {wasLive ? " are published. " : ". "}
              They'll be live at{" "}
              <a href={`${site.url}/blog/${post.slug}`} className="link">
                {siteHost}/blog/{post.slug}
              </a>{" "}
              in about a minute, once the site finishes rebuilding.
            </>,
          );
        }}
        onUnpublished={(post) => {
          setLive((previous) => {
            const next = { ...previous };
            delete next[post.slug];
            return next;
          });
          dropDraft(open.id);
          setOpenId(null);
          setNotice(
            <>
              <strong className="text-ink">“{post.title}”</strong> is unpublished. It disappears from the
              site in about a minute.
            </>,
          );
        }}
      />
    );
  }

  const localDrafts = Object.values(drafts)
    .filter((draft) => !draft.publishedSlug && !isEmpty(draft))
    .sort((a, b) => b.savedAt - a.savedAt);
  const livePosts = Object.values(live ?? {}).sort(
    (a, b) => b.post.date.localeCompare(a.post.date) || a.post.title.localeCompare(b.post.title),
  );

  return (
    <>
      <PageHeader title="Write" eyebrow="Private">
        <p>Signed in as @{login}. Write a new post, or change one that's already on the site.</p>
      </PageHeader>

      <div className="mb-12 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" onClick={startNew}>
          New post
        </button>
        <button type="button" className="btn" onClick={onSignOut}>
          Sign out
        </button>
      </div>

      <div aria-live="polite">
        {notice && <p className="mb-12 max-w-3xl border-l-2 border-cerulean pl-4 text-lg text-muted">{notice}</p>}
      </div>

      {localDrafts.length > 0 && (
        <section aria-labelledby="write-drafts" className="mb-14">
          <SectionHeading id="write-drafts">Drafts on this device</SectionHeading>
          <ul className="border-t border-rule">
            {localDrafts.map((draft) => (
              <PostRow
                key={draft.id}
                title={draft.title || "Untitled draft"}
                meta={`Saved ${formatDate(new Date(draft.savedAt).toISOString().slice(0, 10))}, ${clock(draft.savedAt)}`}
                badge={<Badge tone="draft">Draft</Badge>}
                actions={
                  <button type="button" className="btn" onClick={() => setOpenId(draft.id)}>
                    Continue<span className="sr-only">: {draft.title || "untitled draft"}</span>
                  </button>
                }
              />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="write-published">
        <SectionHeading id="write-published">Published</SectionHeading>
        {loadError ? (
          <div className="flex flex-wrap items-center gap-4">
            <p role="alert" className="text-ink">
              {loadError}
            </p>
            <button type="button" className="btn" onClick={loadLive}>
              Try again
            </button>
          </div>
        ) : live === null ? (
          <p className="text-muted">Loading your posts from GitHub…</p>
        ) : livePosts.length === 0 ? (
          <p className="text-muted">Nothing published yet. Start with New post.</p>
        ) : (
          <ul className="border-t border-rule">
            {livePosts.map(({ post }) => {
              const changed = drafts[`post-${post.slug}`];
              return (
                <PostRow
                  key={post.slug}
                  title={post.title}
                  meta={`${post.date && DATE.test(post.date) ? formatDate(post.date) : "No date"} · /blog/${post.slug}`}
                  badge={
                    changed && !sameAsLive(changed, live[post.slug]) ? (
                      <Badge tone="changed">Changes not published</Badge>
                    ) : (
                      <Badge tone="live">Live</Badge>
                    )
                  }
                  actions={
                    <>
                      <button type="button" className="btn" onClick={() => openLive(post.slug)}>
                        Edit<span className="sr-only">: {post.title}</span>
                      </button>
                      <a className="btn" href={`/blog/${post.slug}`}>
                        View<span className="sr-only">: {post.title}</span> <span aria-hidden="true">↗</span>
                      </a>
                    </>
                  }
                />
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

function PostRow({
  title,
  meta,
  badge,
  actions,
}: {
  title: string;
  meta: string;
  badge: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className="grid gap-x-8 gap-y-3 border-b border-rule py-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <h3 className="font-display text-[clamp(1.6rem,3vw,2.4rem)] leading-[0.95] font-bold break-words text-ink">
          {title}
        </h3>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[0.72rem] tracking-[0.1em] text-faint uppercase">
          {badge}
          <span className="normal-case tracking-normal">{meta}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </li>
  );
}

/* ---------- editor ---------- */

type Status =
  | { kind: "idle" }
  | { kind: "saved"; at: number }
  | { kind: "busy"; text: string }
  | { kind: "error"; text: string };

type FieldErrors = Partial<Record<"title" | "slug" | "date" | "body" | "images", string>>;

interface EditorProps {
  draft: Draft;
  live: LivePost | undefined;
  takenSlugs: Set<string>;
  token: string;
  onChange: (draft: Draft) => void;
  onClose: (draft: Draft) => void;
  onDelete: () => void;
  onPublished: (post: PostDraft, path: string, wasLive: boolean) => void;
  onUnpublished: (post: PostDraft) => void;
}

function Editor({
  draft,
  live,
  takenSlugs,
  token,
  onChange,
  onClose,
  onDelete,
  onPublished,
  onUnpublished,
}: EditorProps) {
  const [d, setD] = useState(draft);
  const [tagsText, setTagsText] = useState(draft.tags.join(", "));
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirming, setConfirming] = useState<"unpublish" | "delete" | "leave" | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = status.kind === "busy";
  const slug = d.publishedSlug ?? d.slug;
  const imagesInText = pending.filter((img) => d.body.includes(`${IMAGES_URL}/${img.slug}/${img.name}`));

  // Save the draft in this browser shortly after each change.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      onChange(d);
      setStatus((s) => (s.kind === "busy" ? s : { kind: "saved", at: Date.now() }));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [d, onChange]);

  // Free the preview copies of images when leaving the editor.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => () => pendingRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl)), []);

  // Ask before closing the tab while images are waiting to be uploaded or a publish is running.
  useEffect(() => {
    if (imagesInText.length === 0 && !busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [imagesInText.length, busy]);

  function update(patch: Partial<Draft>) {
    setD((previous) => {
      const next = { ...previous, ...patch };
      if (patch.title !== undefined && !previous.slugEdited && !previous.publishedSlug) {
        next.slug = slugify(patch.title);
      }
      return next;
    });
    if (confirming === "leave") setConfirming(null);
  }

  const html = useMemo(() => {
    let out = marked.parse(d.body, { async: false, gfm: true }) as string;
    for (const img of pending) out = out.replaceAll(`${IMAGES_URL}/${img.slug}/${img.name}`, img.previewUrl);
    return out;
  }, [d.body, pending]);

  const words = wordCount(d.body);

  /* --- formatting toolbar --- */

  function edit(change: (value: string, start: number, end: number) => { value: string; start: number; end: number }) {
    const el = textRef.current;
    if (!el) return;
    const result = change(el.value, el.selectionStart, el.selectionEnd);
    update({ body: result.value });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(result.start, result.end);
    });
  }

  const wrap = (before: string, after = before, placeholder = "text") =>
    edit((value, start, end) => {
      const selected = value.slice(start, end) || placeholder;
      return {
        value: value.slice(0, start) + before + selected + after + value.slice(end),
        start: start + before.length,
        end: start + before.length + selected.length,
      };
    });

  const prefixLines = (prefix: string) =>
    edit((value, start, end) => {
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      const lines = value.slice(lineStart, end).split("\n");
      const block = lines.map((line) => prefix + line).join("\n");
      return {
        value: value.slice(0, lineStart) + block + value.slice(end),
        start: start + prefix.length,
        end: end + prefix.length * lines.length,
      };
    });

  // Inserts text as its own block, with a blank line before and after it.
  const insertBlock = (text: string) =>
    edit((value, start, end) => {
      const before = value.slice(0, start).replace(/[ \t]+$/, "");
      const after = value.slice(end).replace(/^[ \t]+/, "");
      const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
      const tail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
      const insert = lead + text + tail;
      const caret = before.length + insert.length;
      return { value: before + insert + after, start: caret, end: caret };
    });

  const addLink = () =>
    edit((value, start, end) => {
      const text = value.slice(start, end) || "link text";
      const url = "https://";
      const urlStart = start + text.length + 3;
      return {
        value: `${value.slice(0, start)}[${text}](${url})${value.slice(end)}`,
        start: urlStart,
        end: urlStart + url.length,
      };
    });

  const addCode = () => {
    const el = textRef.current;
    const multiline = el ? el.value.slice(el.selectionStart, el.selectionEnd).includes("\n") : false;
    if (multiline) wrap("```\n", "\n```", "code");
    else wrap("`", "`", "code");
  };

  const tools: { label: string; text: string; run: () => void; shortcut?: string }[] = [
    { label: "Heading", text: "H2", run: () => prefixLines("## ") },
    { label: "Bold", text: "B", run: () => wrap("**"), shortcut: "Ctrl+B" },
    { label: "Italic", text: "I", run: () => wrap("_"), shortcut: "Ctrl+I" },
    { label: "Link", text: "Link", run: addLink, shortcut: "Ctrl+K" },
    { label: "Quote", text: "Quote", run: () => prefixLines("> ") },
    { label: "Bulleted list", text: "List", run: () => prefixLines("- ") },
    { label: "Code", text: "Code", run: addCode },
    { label: "Image", text: "Image", run: () => fileRef.current?.click() },
  ];

  function onTextKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "b") wrap("**");
    else if (key === "i") wrap("_");
    else if (key === "k") addLink();
    else return;
    event.preventDefault();
  }

  // Ctrl/Cmd+S saves the draft at once.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onChange(d);
        setStatus((s) => (s.kind === "busy" ? s : { kind: "saved", at: Date.now() }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [d, onChange]);

  /* --- images --- */

  async function addImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (!SLUG.test(slug)) {
      setErrors((e) => ({ ...e, images: "Add a title (or an address) before adding images." }));
      return;
    }
    setErrors((e) => ({ ...e, images: undefined }));
    const taken = new Set(pending.map((img) => img.name));
    if (live) {
      try {
        for (const file of await listFolder(token, `${IMAGES_DIR}/${slug}`)) taken.add(file.name);
      } catch {
        // If the folder can't be read, names still won't clash with images added here.
      }
    }
    const added: PendingImage[] = [];
    const snippets: string[] = [];
    const skipped: string[] = [];
    for (const file of Array.from(files)) {
      if (!ACCEPTED_IMAGES.split(",").includes(file.type) || file.size > 15_000_000) {
        skipped.push(file.name);
        continue;
      }
      const { blob, extension } = await prepareImage(file);
      const name = imageFileName(file.name, extension, taken);
      taken.add(name);
      added.push({ name, blob, previewUrl: URL.createObjectURL(blob), slug });
      snippets.push(`![${altFromFileName(file.name)}](${IMAGES_URL}/${slug}/${name})`);
    }
    if (skipped.length > 0) {
      setErrors((e) => ({
        ...e,
        images: `Not added: ${skipped.join(", ")}. Use PNG, JPEG, WebP or GIF images under 15 MB.`,
      }));
    }
    if (added.length === 0) return;
    setPending((previous) => [...previous, ...added]);
    insertBlock(snippets.join("\n\n"));
  }

  /* --- publish, unpublish, delete --- */

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!d.title.trim()) next.title = "Give the post a title.";
    if (!SLUG.test(slug)) next.slug = "Use only lowercase letters, numbers and hyphens, like my-first-post.";
    else if (!d.publishedSlug && takenSlugs.has(slug)) next.slug = "Another post already uses this address.";
    if (!DATE.test(d.date) || Number.isNaN(Date.parse(d.date))) next.date = "Pick a date.";
    if (!d.body.trim()) next.body = "Write something first.";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function publish() {
    if (!validate()) {
      setStatus({ kind: "error", text: "Fix the fields marked below, then publish." });
      return;
    }
    // Images added before the address changed are moved to the final address.
    let body = d.body;
    const uploads: PendingImage[] = [];
    for (const img of pending) {
      const from = `${IMAGES_URL}/${img.slug}/${img.name}`;
      if (!body.includes(from)) continue;
      body = body.replaceAll(from, `${IMAGES_URL}/${slug}/${img.name}`);
      uploads.push(img);
    }
    const post: PostDraft = {
      title: d.title.trim(),
      slug,
      date: d.date,
      description: d.description.trim(),
      tags: d.tags,
      body,
    };
    const path = live?.path ?? `${POSTS_DIR}/${slug}.md`;
    setStatus({ kind: "busy", text: live ? "Publishing changes…" : "Publishing…" });
    try {
      const changes: FileChange[] = [{ path, base64: base64FromText(buildPostFile(post)) }];
      for (const img of uploads) {
        changes.push({
          path: `${IMAGES_DIR}/${slug}/${img.name}`,
          base64: base64FromBytes(new Uint8Array(await img.blob.arrayBuffer())),
        });
      }
      await commitChanges(token, `${live ? "Update" : "Publish"} blog post: ${post.title}`, changes);
      onPublished(post, path, Boolean(live));
    } catch (error) {
      setStatus({ kind: "error", text: errorText(error) });
    }
  }

  async function unpublish() {
    if (!live) return;
    setConfirming(null);
    setStatus({ kind: "busy", text: "Unpublishing…" });
    try {
      const images = await listFolder(token, `${IMAGES_DIR}/${live.post.slug}`);
      await commitChanges(token, `Unpublish blog post: ${live.post.title}`, [
        { path: live.path },
        ...images.map((file) => ({ path: file.path })),
      ]);
      onUnpublished(live.post);
    } catch (error) {
      setStatus({ kind: "error", text: errorText(error) });
    }
  }

  function leave() {
    if (imagesInText.length > 0 && confirming !== "leave") {
      setConfirming("leave");
      return;
    }
    onClose(d);
  }

  const statusText =
    status.kind === "busy" || status.kind === "error"
      ? status.text
      : status.kind === "saved"
        ? `Draft saved on this device at ${clock(status.at)}`
        : live
          ? "Editing a published post"
          : "New post";

  return (
    <div>
      <div className="sticky top-[4.5rem] z-10 -mx-1 mb-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-rule bg-page/90 px-1 py-3 backdrop-blur-md sm:py-4">
        <button type="button" className="btn px-3 py-2.5 sm:px-5 sm:py-3" onClick={leave} disabled={busy}>
          <span aria-hidden="true">←</span> All posts
        </button>
        <p
          aria-live="polite"
          className={`order-last w-full min-w-0 text-sm sm:order-none sm:w-auto sm:flex-1 sm:text-center ${
            status.kind === "error" ? "text-signal" : "text-faint"
          }`}
        >
          {statusText}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn px-3 py-2.5 sm:px-5 sm:py-3"
            disabled={busy}
            onClick={() => {
              onChange(d);
              setStatus({ kind: "saved", at: Date.now() });
            }}
          >
            Save draft
          </button>
          <button type="button" className="btn btn-primary px-3 py-2.5 sm:px-5 sm:py-3" onClick={publish} disabled={busy}>
            {busy ? "Working…" : live ? "Publish changes" : "Publish"}
          </button>
        </div>
      </div>

      {confirming === "leave" && (
        <div role="alert" className="mb-8 flex flex-wrap items-center gap-4 border-l-2 border-signal pl-4">
          <p className="text-ink">
            {imagesInText.length === 1 ? "An image you added isn't" : "Images you added aren't"} uploaded
            yet. If you leave now, the draft keeps the text but loses the {imagesInText.length === 1 ? "image" : "images"}.
          </p>
          <button type="button" className="btn" onClick={leave}>
            Leave anyway
          </button>
          <button type="button" className="btn" onClick={() => setConfirming(null)}>
            Stay
          </button>
        </div>
      )}

      <div className="grid gap-7">
        <div>
          <label htmlFor="post-title" className="sr-only">
            Title
          </label>
          <input
            id="post-title"
            value={d.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Title"
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "post-title-error" : undefined}
            className="w-full border-0 border-b border-rule-strong bg-transparent pb-3 font-display text-[clamp(2.4rem,6vw,4.5rem)] leading-[0.95] font-extrabold text-ink uppercase placeholder:text-faint focus:border-ink focus:outline-none"
          />
          {errors.title && (
            <p id="post-title-error" className="mt-2 text-sm text-signal">
              {errors.title}
            </p>
          )}
        </div>

        <div className="grid gap-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field
            id="post-slug"
            label="Address"
            error={errors.slug}
            hint={
              d.publishedSlug
                ? "The address can't change after publishing, so links to the post keep working."
                : `${siteHost}/blog/${slug || "…"}`
            }
          >
            <div className="flex min-w-0">
              <span className="grid place-items-center border border-r-0 border-rule-strong px-3 font-mono text-sm text-faint">
                /blog/
              </span>
              <input
                id="post-slug"
                value={slug}
                readOnly={Boolean(d.publishedSlug)}
                onChange={(e) =>
                  update({
                    slug: e.target.value.toLowerCase().replace(/\s+/g, "-"),
                    slugEdited: e.target.value.trim() !== "",
                  })
                }
                spellCheck={false}
                aria-invalid={Boolean(errors.slug)}
                className={`${fieldClass} min-w-0 font-mono text-sm ${d.publishedSlug ? "text-muted" : ""}`}
              />
            </div>
          </Field>
          <Field id="post-date" label="Date" error={errors.date} hint="Shown on the post.">
            <input
              id="post-date"
              type="date"
              value={d.date}
              onChange={(e) => update({ date: e.target.value })}
              aria-invalid={Boolean(errors.date)}
              className={`${fieldClass} font-mono text-sm`}
            />
          </Field>
        </div>

        <Field
          id="post-description"
          label="Short description"
          hint="One or two sentences. Shown on the post's card and in link previews."
        >
          <textarea
            id="post-description"
            rows={2}
            value={d.description}
            onChange={(e) => update({ description: e.target.value })}
            className={`${fieldClass} resize-y`}
          />
        </Field>

        <Field id="post-tags" label="Tags" hint="Separate with commas, for example: ml, physics">
          <input
            id="post-tags"
            value={tagsText}
            onChange={(e) => {
              setTagsText(e.target.value);
              update({ tags: parseTags(e.target.value) });
            }}
            className={fieldClass}
          />
        </Field>
      </div>

      <section aria-label="Post text" className="mt-12">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
          <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1.5">
            {tools.map((tool) => (
              <button
                key={tool.label}
                type="button"
                onClick={tool.run}
                title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
                aria-label={tool.label}
                className="border border-rule-strong px-2.5 py-1.5 font-mono text-[0.7rem] font-medium tracking-[0.1em] text-muted uppercase transition-colors hover:border-ink hover:text-ink"
              >
                {tool.text}
              </button>
            ))}
            <input
              ref={fileRef}
              id="post-images"
              type="file"
              accept={ACCEPTED_IMAGES}
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                addImages(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          <div role="tablist" aria-label="Show" className="flex gap-1 lg:hidden">
            {(["write", "preview"] as const).map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                onClick={() => setTab(name)}
                className={`px-3 py-1.5 font-mono text-[0.7rem] font-medium tracking-[0.12em] uppercase ${
                  tab === name ? "bg-ink text-page" : "text-muted hover:text-ink"
                }`}
              >
                {name === "write" ? "Write" : "Preview"}
              </button>
            ))}
          </div>
          <p className="font-mono text-[0.72rem] tracking-[0.08em] text-faint">
            {words} {words === 1 ? "word" : "words"} · {Math.max(1, Math.round(words / 200))} min read
          </p>
        </div>

        {errors.images && <p className="mt-3 text-sm text-signal">{errors.images}</p>}
        {imagesInText.length > 0 && (
          <p className="mt-3 text-sm text-faint">
            {imagesInText.length === 1 ? "1 image is" : `${imagesInText.length} images are`} waiting. They
            upload together with the post when you publish.
          </p>
        )}

        <div className="mt-5 grid gap-8 lg:grid-cols-2">
          <div className={tab === "preview" ? "hidden lg:block" : ""}>
            <label htmlFor="post-body" className={`block ${labelClass}`}>
              Text, in Markdown
            </label>
            <textarea
              id="post-body"
              ref={textRef}
              value={d.body}
              onChange={(e) => update({ body: e.target.value })}
              onKeyDown={onTextKey}
              aria-invalid={Boolean(errors.body)}
              aria-describedby={errors.body ? "post-body-error" : undefined}
              placeholder={"Start writing.\n\n## A heading\n\n**Bold**, _italic_, [a link](https://…)"}
              className={`${fieldClass} mt-2 min-h-[30rem] resize-y font-mono text-[0.92rem] leading-relaxed`}
            />
            {errors.body && (
              <p id="post-body-error" className="mt-2 text-sm text-signal">
                {errors.body}
              </p>
            )}
          </div>

          <div className={tab === "write" ? "hidden lg:block" : ""}>
            <p className={labelClass}>Preview</p>
            <div className="mt-2 min-h-[30rem] border border-rule px-5 py-6 sm:px-8">
              {d.title.trim() && (
                <p className="font-display text-[clamp(2rem,4vw,3.2rem)] leading-[0.92] font-extrabold break-words text-ink uppercase">
                  {d.title}
                </p>
              )}
              {d.body.trim() ? (
                <div className="article mt-6" dangerouslySetInnerHTML={{ __html: html }} />
              ) : (
                <p className="mt-6 text-muted">Nothing to preview yet.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="More" className="mt-16 border-t border-rule pt-6">
        {live ? (
          confirming === "unpublish" ? (
            <div role="alert" className="flex flex-wrap items-center gap-4">
              <p className="text-ink">
                Remove “{live.post.title}” from the site? /blog/{live.post.slug} stops working and its images
                are deleted.
              </p>
              <button type="button" className="btn" onClick={unpublish} disabled={busy}>
                Unpublish
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="text-muted underline underline-offset-4 hover:text-signal"
              onClick={() => setConfirming("unpublish")}
              disabled={busy}
            >
              Unpublish this post
            </button>
          )
        ) : confirming === "delete" ? (
          <div role="alert" className="flex flex-wrap items-center gap-4">
            <p className="text-ink">Delete this draft from this device? It can't be brought back.</p>
            <button type="button" className="btn" onClick={onDelete}>
              Delete draft
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(null)}>
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="text-muted underline underline-offset-4 hover:text-signal"
            onClick={() => setConfirming("delete")}
          >
            Delete this draft
          </button>
        )}
      </section>
    </div>
  );
}
