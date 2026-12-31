import { logWarn } from "./logger.ts";
import { resolveNavigationUrl } from "./navigation-policy.ts";

export const HALO_TRACKER_SELECTOR = 'script[src*="/halo-tracker.js"][data-plural][data-name]';
export const POST_COMMENT_SECTION_SELECTOR = '.terminal-comments[data-navigation-exit="full"]';

const POST_GROUP = "content.halo.run";
/* @halo-contract plugin=PluginCommentWidget surface=template-tag,custom:swup contract=3.6.0 */
const COMMENT_MODULE_PATH = "/plugins/PluginCommentWidget/assets/static/comment-widget.js";
const ALLOWED_TRACKER_ATTRS = new Set(["async", "defer", "src", "data-group", "data-plural", "data-name", "nonce"]);
const COMMENT_INIT =
  /^\s*import\s+\{\s*init\s*\}\s+from\s+"([^"]+)";\s*init\(\s*"#([^"]+)",\s*\{\s*group:\s*"content\.halo\.run",\s*kind:\s*"(Post|SinglePage)",\s*name:\s*"([^"]+)",?\s*\}\s*\);\s*$/;

type ContentResourceKind = "Post" | "SinglePage";
type ContentResourcePlural = "posts" | "singlepages";
export interface PostVisit {
  endpoint: string;
  name: string;
  plural?: ContentResourcePlural;
}
export interface PostComments {
  moduleUrl: string;
  containerId: string;
  kind?: ContentResourceKind;
  name: string;
}

export function findPostTracker(
  head: HTMLHeadElement,
  pageUrl: URL,
  resourceName: string,
  expectedPlural: ContentResourcePlural = "posts",
) {
  const candidates = head.querySelectorAll<HTMLScriptElement>(HALO_TRACKER_SELECTOR);
  if (candidates.length !== 1) return null;
  const [script] = candidates;
  const src = resolveNavigationUrl(script.getAttribute("src")!, pageUrl);
  const { group, plural, name } = script.dataset;
  if (
    src?.origin !== pageUrl.origin ||
    !src.pathname.endsWith("/halo-tracker.js") ||
    src.search ||
    src.hash ||
    group !== POST_GROUP ||
    plural !== expectedPlural ||
    name !== resourceName ||
    script.getAttributeNames().some((a) => !ALLOWED_TRACKER_ATTRS.has(a))
  ) {
    return null;
  }
  return {
    script,
    visit: { endpoint: new URL("apis/api.halo.run/v1alpha1/trackers/counter", src).href, name, plural: expectedPlural },
  };
}

export async function recordPostVisit({ endpoint, name, plural = "posts" }: PostVisit) {
  try {
    if (window.localStorage.getItem("haloTracker.disabled")) return;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group: POST_GROUP, plural, name }),
      keepalive: true,
    });
    if (!res.ok) logWarn("Unable to record the article visit.", res.status);
  } catch (error) {
    logWarn("Unable to record the article visit.", error);
  }
}

export function findPostComments(
  section: Element,
  pageUrl: URL,
  resourceName: string,
  expectedKind: ContentResourceKind = "Post",
) {
  const scripts = section.querySelectorAll("script");
  const containers = section.querySelectorAll<HTMLElement>(':scope > div[id^="comment-"]');
  const script = section.querySelector<HTMLScriptElement>(':scope > script[type="module"]:not([src])');
  const container = containers.length === 1 ? containers[0] : null;
  const match = script?.textContent?.match(COMMENT_INIT);
  if (!script || !container || !match || scripts.length !== 1) return null;

  const [, source, containerId, kind, name] = match;
  const moduleUrl = resolveNavigationUrl(source, pageUrl);
  if (
    containerId !== container.id ||
    kind !== expectedKind ||
    name !== resourceName ||
    moduleUrl?.origin !== pageUrl.origin ||
    moduleUrl.pathname !== COMMENT_MODULE_PATH
  ) {
    return null;
  }
  return { script, options: { moduleUrl: moduleUrl.href, containerId, kind: expectedKind, name } };
}

export async function loadPostCommentWidget({ moduleUrl }: PostComments, timeoutMs: number) {
  let timer: number | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error("Timed out loading the official comment widget.")), timeoutMs);
    });
    const { CommentWidget } = await Promise.race([import(/* @vite-ignore */ moduleUrl), timeout]);
    if (typeof CommentWidget !== "function" || !window.customElements.get("comment-widget")) {
      throw new Error("The official comment widget is unavailable.");
    }
  } finally {
    window.clearTimeout(timer);
  }
}

export function hasCommentPageParam(search = window.location.search): boolean {
  const raw = new URLSearchParams(search).get("comment-page")?.trim();
  const page = Number(raw);
  return Number.isInteger(page) && page > 0;
}

export function isHaloCommentHash(rawHash: string): boolean {
  return rawHash === "halo-comment" || Boolean(new URLSearchParams(rawHash).get("halo-comment")?.trim());
}

function mountCommentWidget(container: HTMLElement, kind: ContentResourceKind, name: string) {
  const widget = document.createElement("comment-widget") as HTMLElement & Record<string, string>;
  widget.group = POST_GROUP;
  widget.kind = kind;
  widget.version = "v1alpha1";
  widget.name = name;
  container.append(widget);
}

export function hydrateColdCommentPage(main: HTMLElement | null = document.getElementById("main")) {
  if (!main || !hasCommentPageParam()) return;
  const section = main.querySelector(POST_COMMENT_SECTION_SELECTOR);
  const container = section?.querySelector<HTMLElement>(':scope > div[id^="comment-"]');
  if (!section || !container || container.childElementCount) return;
  const data = window.haloData;
  const post = data?.pageType === "post";
  const expectedName = post ? data.currentPost?.name : data?.pageType === "page" ? data.currentPage?.name : undefined;
  if (!expectedName) return;
  const comments = findPostComments(section, new URL(window.location.href), expectedName, post ? "Post" : "SinglePage");
  if (!comments) return;
  const { kind, name } = comments.options;
  const mount = () => {
    if (container.isConnected && !container.childElementCount && hasCommentPageParam())
      mountCommentWidget(container, kind, name);
  };
  if (window.customElements?.get("comment-widget")) mount();
  else void window.customElements?.whenDefined?.("comment-widget").then(mount);
}

export function observePostComments(main: HTMLElement, { containerId, kind = "Post", name }: PostComments) {
  const container = document.getElementById(containerId);
  if (!container || !main.contains(container)) throw new Error("The article comment container was not found.");
  const listeners = new AbortController();
  let observer: IntersectionObserver | undefined;

  const mount = () => {
    observer?.disconnect();
    if (!container.isConnected || container.childElementCount) return;
    mountCommentWidget(container, kind, name);
  };
  const showForHash = () => {
    const hash = window.location.hash.slice(1);
    if (!isHaloCommentHash(hash)) return false;
    mount();
    if (hash === "halo-comment") {
      window.requestAnimationFrame(() => {
        if (container.isConnected && window.location.hash === "#halo-comment") {
          container.scrollIntoView({ behavior: "instant", block: "start" });
        }
      });
    }
    return true;
  };

  const showForCommentPage = () => (hasCommentPageParam() ? (mount(), true) : false);
  if (!window.IntersectionObserver) mount();
  else if (!showForHash() && !showForCommentPage()) {
    observer = new window.IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && mount());
    observer.observe(container);
  }
  window.addEventListener("popstate", showForCommentPage, { signal: listeners.signal });
  window.addEventListener("hashchange", showForHash, { signal: listeners.signal });
  return () => (observer?.disconnect(), listeners.abort());
}
