import Swup, { Location as SwupLocation, updateHistoryRecord, type Visit } from "swup";
import Alpine from "./alpine";
import { logWarn } from "./logger";
import {
  isPartialNavigationCandidate,
  isSameDocumentUrl,
  resolveNavigationUrl,
  withoutHash,
} from "./navigation-policy";
import { readPageDataFromDocument } from "./page-data";
import {
  findPostComments,
  findPostTracker,
  HALO_TRACKER_SELECTOR,
  POST_COMMENT_SECTION_SELECTOR,
  type PostComments,
  type PostVisit,
} from "./post-navigation";
import { dispatchRuntimeStatus } from "./runtime-events";
import type { HaloPageDataPayload, HaloPageType } from "./types";

export const NAVIGATION_START_EVENT = "theme:navigation-start";
export const NAVIGATION_COMPLETE_EVENT = "theme:navigation-complete";
export const NAVIGATION_SUCCESS_EVENT = "theme:navigation-success";
export const NAVIGATION_ERROR_EVENT = "theme:navigation-error";
export const NAVIGATION_SAME_DOCUMENT_EVENT = "theme:navigation-same-document";
export const NAVIGATION_FULL_RELOAD_EVENT = "theme:navigation-full-reload";
export const THEME_SOURCE_HISTORY_DEPTH_KEY = "themeSourceHistoryDepth";

export interface NavigationEventDetail {
  error?: unknown;
  focus: boolean;
  fromEntryKey: string;
  history: boolean;
  pageData?: Partial<HaloPageDataPayload>;
  postComments?: PostComments;
  postVisit?: PostVisit;
  targetEntryKey: string;
  targetUrl: string;
  triggerElement?: Element;
}
export interface FullNavigationEventDetail {
  targetUrl: string;
}
interface NavigateOptions {
  focus?: boolean;
  history?: boolean;
  targetEntryKey?: string;
  triggerElement?: Element;
}
interface PrefetchedEntry {
  at: number;
  html: string;
  url: string;
}

const HTML_CONTENT_TYPE = /(?:^|;)\s*text\/html(?:\s*;|$)/i;
const HISTORY_ENTRY_KEY = "themePartialNavigationKey";
const FULL_NAVIGATION_EXIT_SELECTOR = '[data-navigation-exit="full"]';
const THEME_NAVIGATION_STYLE_ATTRIBUTE = "data-theme-navigation-style";
const PARTIAL_REQUEST_TIMEOUT_MS = 15_000;
const PREFETCH_TTL_MS = 10_000;
const MAX_PREFETCH_ENTRIES = 8;
const THEME_ROUTES = new Set<HaloPageType>([
  "index",
  "archives",
  "categories",
  "category",
  "tags",
  "tag",
  "author",
  "post",
  "page",
]);
const LG_ROOT = "/plugins/PluginLightGallery/assets/static/";
const LG_INIT =
  `document.addEventListener("DOMContentLoaded",function(){document.querySelectorAll(\`#article-content img\`)?.forEach(function(node){if(node){node.dataset.src=node.src;}const galleries=document.querySelectorAll(\`#article-content\`);if(galleries.length>0){galleries.forEach(function(node){lightGallery(node,{selector:"img",});});}});});`.replace(
    /\s+/g,
    "",
  );

let navigationController: PartialPageNavigator | null = null;

declare global {
  interface DocumentEventMap {
    "theme:navigation-complete": CustomEvent<NavigationEventDetail>;
    "theme:navigation-error": CustomEvent<NavigationEventDetail>;
    "theme:navigation-full-reload": CustomEvent<FullNavigationEventDetail>;
    "theme:navigation-same-document": CustomEvent<NavigationEventDetail>;
    "theme:navigation-start": CustomEvent<NavigationEventDetail>;
    "theme:navigation-success": CustomEvent<NavigationEventDetail>;
  }
}

const dispatchNav = (type: string, detail: NavigationEventDetail) =>
  document.dispatchEvent(new CustomEvent<NavigationEventDetail>(type, { detail }));

const readHistoryState = (): Record<string, unknown> =>
  typeof window.history.state === "object" && window.history.state !== null ? window.history.state : {};

function ensureCurrentHistoryEntryKey() {
  const state = readHistoryState();
  if (typeof state[HISTORY_ENTRY_KEY] === "string" && state[HISTORY_ENTRY_KEY])
    return state[HISTORY_ENTRY_KEY] as string;
  const entryKey = window.crypto.randomUUID();
  window.history.replaceState({ ...state, [HISTORY_ENTRY_KEY]: entryKey }, "", window.location.href);
  return entryKey;
}

export const shouldBypassPartialNavigation = (url: URL) =>
  !isPartialNavigationCandidate(url, new URL(window.location.href));
export const resolveSafeNavigationUrl = (url: string) => resolveNavigationUrl(url, window.location.href);

function resolveProgrammaticNavigationUrl(url: string, current = new URL(window.location.href)) {
  const target = resolveNavigationUrl(url, current);
  const preview = current.searchParams.get("preview-theme");
  if (target?.origin === current.origin && preview !== null && !target.searchParams.has("preview-theme")) {
    target.searchParams.set("preview-theme", preview);
  }
  return target;
}

const isPrimaryClick = (e: MouseEvent) =>
  !e.defaultPrevented && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey;
const reportUnsafeNavigation = () =>
  dispatchRuntimeStatus({
    level: "error",
    message: "Navigation was blocked because the target URL is invalid or uses an unsupported protocol.",
  });
const currentPageRequiresFullNavigationExit = () =>
  Boolean(
    document.head.querySelector(HALO_TRACKER_SELECTOR) ||
    document.getElementById("main")?.querySelector(FULL_NAVIGATION_EXIT_SELECTOR),
  );

function findReusedContactFormLoader(currentHead: HTMLHeadElement, nextHead: HTMLHeadElement, origin: string) {
  const owner = 'script[src="/contact-form/embed.js"]';
  const path = "/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js";
  const sel = `script[defer][src*="${path}?build="]`;
  const loader = currentHead.querySelector<HTMLScriptElement>(sel);
  if (!loader) return undefined;
  const src = resolveNavigationUrl(loader.getAttribute("src") ?? loader.src, origin);
  return src?.origin === origin &&
    src.pathname === path &&
    currentHead.querySelector(owner) &&
    nextHead.querySelector(owner) &&
    !nextHead.querySelector(sel)
    ? loader
    : undefined;
}

function findUnusedLightGalleryResources(nextDoc: Document, pageUrl: URL) {
  if (nextDoc.getElementById("article-content") || document.getElementById("article-content")) return [];
  const init = Array.from(nextDoc.head.querySelectorAll('script[type="text/javascript"]:not([src])')).find(
    (s) =>
      s.getAttributeNames().every((n) => n === "type" || n === "nonce") &&
      s.textContent?.replace(/\s+/g, "") === LG_INIT,
  );
  if (!init) return [];
  const specs = [
    ['link[rel="stylesheet"][href]', "href", "css/lightgallery.min.css", ["href", "rel"]],
    ["script[defer][src]", "src", "js/lightgallery.min.js", ["src", "defer", "nonce"]],
    ["script[defer][src]", "src", "js/plugins/zoom/lg-zoom.min.js", ["src", "defer", "nonce"]],
  ] as const;
  const out: Element[] = [init];
  for (const [sel, attr, sub, allowed] of specs) {
    const expected = new URL(LG_ROOT + sub, pageUrl).href;
    const node = Array.from(nextDoc.head.querySelectorAll(sel)).find(
      (n) =>
        n.getAttributeNames().every((a) => (allowed as readonly string[]).includes(a)) &&
        resolveNavigationUrl(n.getAttribute(attr)!, pageUrl)?.href === expected,
    );
    if (!node) return [];
    out.push(node);
  }
  return out;
}

function findMusicCardAssets(head: HTMLHeadElement, pageUrl: URL) {
  const styles = head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][data-ncm-card-css]');
  const scripts = head.querySelectorAll<HTMLScriptElement>("script[defer][data-ncm-card-js]");
  if (styles.length !== 1 || scripts.length !== 1) return null;
  const [stylesheet] = styles;
  const [script] = scripts;
  const cssUrl = resolveNavigationUrl(stylesheet.getAttribute("href") ?? "", pageUrl);
  const scriptUrl = resolveNavigationUrl(script.getAttribute("src") ?? "", pageUrl);
  if (
    cssUrl?.origin !== pageUrl.origin ||
    scriptUrl?.origin !== pageUrl.origin ||
    cssUrl.pathname !== "/plugins/plugin-ncm/assets/static/card.css" ||
    scriptUrl.pathname !== "/plugins/plugin-ncm/assets/static/card.js" ||
    !cssUrl.searchParams.get("v") ||
    cssUrl.search !== scriptUrl.search ||
    cssUrl.hash ||
    scriptUrl.hash ||
    script.dataset.endpoint !== "/music/card/" ||
    stylesheet.getAttributeNames().some((n) => !["rel", "href", "data-ncm-card-css"].includes(n)) ||
    script.getAttributeNames().some((n) => !["defer", "src", "data-ncm-card-js", "data-endpoint"].includes(n))
  ) {
    return null;
  }
  return { stylesheet, script, cssUrl: cssUrl.href, scriptUrl: scriptUrl.href };
}

function planMusicCardNavigation(nextHead: HTMLHeadElement, currentUrl: URL, nextUrl: URL, pageType: HaloPageType) {
  const current = findMusicCardAssets(document.head, currentUrl);
  const next = findMusicCardAssets(nextHead, nextUrl);
  const canReuse = current && next && current.cssUrl === next.cssUrl && current.scriptUrl === next.scriptUrl;
  const canKeep = current && !next && THEME_ROUTES.has(pageType);
  const toLoad = !current && next && (pageType === "post" || pageType === "page") ? next : null;
  return {
    ignoreCurrent: current && (canReuse || canKeep) ? [current.stylesheet, current.script] : [],
    ignoreNext: next && (canReuse || toLoad) ? [next.stylesheet, next.script] : [],
    toLoad,
  };
}

function loadMusicCardAssets({ cssUrl, scriptUrl }: { cssUrl: string; scriptUrl: string }) {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: cssUrl });
  link.dataset.ncmCardCss = "";
  const script = Object.assign(document.createElement("script"), { src: scriptUrl, defer: true });
  script.dataset.ncmCardJs = "";
  script.dataset.endpoint = "/music/card/";
  document.head.append(link, script);
}

function isPageMetadataElement(el: Element) {
  const tag = el.tagName.toLowerCase();
  if (tag === "title") return true;
  if (tag === "meta") {
    const n = el.getAttribute("name")?.trim().toLowerCase() ?? "";
    const p = el.getAttribute("property")?.trim().toLowerCase() ?? "";
    return (
      ["author", "description", "keywords", "robots"].includes(n) ||
      n.startsWith("twitter:") ||
      p.startsWith("article:") ||
      p.startsWith("og:")
    );
  }
  if (tag === "link") {
    const rel = new Set((el.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean));
    return ["alternate", "canonical", "next", "prev"].some((v) => rel.has(v));
  }
  return tag === "script" && el.getAttribute("type")?.trim().toLowerCase() === "application/ld+json";
}

function isInertInlineStyleElement(el: Element) {
  return el.tagName.toLowerCase() === "style" && !el.hasAttribute(THEME_NAVIGATION_STYLE_ATTRIBUTE);
}

export function getHeadNavigationContractSignatures(root: Document, baseUrl: URL, ignored: readonly Element[] = []) {
  return Array.from(root.head?.children ?? [])
    .filter((el) => !ignored.includes(el) && !isPageMetadataElement(el) && !isInertInlineStyleElement(el))
    .map((el) => {
      const clone = el.cloneNode(true) as Element;
      clone.removeAttribute("nonce");
      for (const attr of ["href", "src"]) {
        const val = clone.getAttribute(attr)?.trim();
        if (!val) continue;
        try {
          clone.setAttribute(attr, new URL(val, baseUrl).toString());
        } catch {
          // Keep malformed attribute verbatim.
        }
      }
      return clone.outerHTML;
    });
}

export function headNavigationContractChanged(
  nextDocument: Document,
  nextUrl: URL,
  currentUrl = new URL(window.location.href),
  ignored = { current: [] as Element[], next: [] as Element[] },
) {
  const loader = findReusedContactFormLoader(document.head, nextDocument.head, currentUrl.origin);
  const cur = getHeadNavigationContractSignatures(
    document,
    currentUrl,
    loader ? [...ignored.current, loader] : ignored.current,
  );
  const nxt = getHeadNavigationContractSignatures(nextDocument, nextUrl, ignored.next);
  return cur.length !== nxt.length || cur.some((s, i) => s !== nxt[i]);
}

export function syncPageMetadata(nextDocument: Document) {
  for (const el of Array.from(document.head.children)) {
    if (el.tagName.toLowerCase() !== "title" && isPageMetadataElement(el)) el.remove();
  }
  for (const el of Array.from(nextDocument.head?.children ?? [])) {
    if (el.tagName.toLowerCase() !== "title" && isPageMetadataElement(el))
      document.head.appendChild(document.importNode(el, true));
  }
  for (const attr of ["lang", "dir"]) {
    const val = nextDocument.documentElement.getAttribute(attr);
    if (val) document.documentElement.setAttribute(attr, val);
    else document.documentElement.removeAttribute(attr);
  }
}

export class PartialPageNavigator {
  private client?: Swup;
  private originalScrollRestoration?: ScrollRestoration;
  private displayedUrl = new URL(window.location.href);
  private displayedState: Record<string, unknown> = readHistoryState();
  private currentEntryKey = ensureCurrentHistoryEntryKey();
  private active?: { visit: Visit; detail: NavigationEventDetail; controller: AbortController; sourceHref: string };
  private fullNavigationPending = false;
  private prefetchCache = new Map<string, PrefetchedEntry>();
  private prefetchInFlight = new Map<string, Promise<PrefetchedEntry | null>>();

  constructor(
    private readonly assignLocation: (target: URL) => void = (target) => {
      try {
        window.location.assign(target.href);
      } catch {
        // Ignored in non-navigating test hosts.
      }
    },
  ) {}

  private readonly blockUnsafeClick = (event: MouseEvent) => {
    if (!isPrimaryClick(event)) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href], a[xlink\\:href]") : null;
    const rawHref = anchor?.getAttribute("href") ?? anchor?.getAttribute("xlink:href") ?? null;
    if (anchor && rawHref !== null && !resolveSafeNavigationUrl(rawHref)) {
      event.preventDefault();
      event.stopPropagation();
      reportUnsafeNavigation();
    }
  };

  private readonly handlePrefetchHint = (event: Event) => {
    if (this.fullNavigationPending || currentPageRequiresFullNavigationExit()) return;
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    const rawHref = anchor?.getAttribute("href");
    if (!anchor || !rawHref || anchor.hasAttribute("download")) return;
    const targetAttr = anchor.getAttribute("target")?.toLowerCase();
    if (
      (targetAttr && targetAttr !== "_self") ||
      anchor.closest('[data-no-swup], [data-navigation="full"], [rel~="external"]')
    )
      return;
    if (!resolveSafeNavigationUrl(rawHref)) return;
    const target = this.linkTarget(anchor);
    if (target && withoutHash(target) !== withoutHash(this.displayedUrl) && !shouldBypassPartialNavigation(target)) {
      void this.prefetch(target);
    }
  };

  prefetch(target: URL): Promise<PrefetchedEntry | null> {
    const key = withoutHash(target);
    const hit = this.prefetchCache.get(key);
    if (hit && Date.now() - hit.at < PREFETCH_TTL_MS) return Promise.resolve(hit);
    const inflight = this.prefetchInFlight.get(key);
    if (inflight) return inflight;

    const req = fetch(key, { cache: "no-cache", credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok || !HTML_CONTENT_TYPE.test(res.headers.get("content-type") ?? "")) return null;
        const resolved = new URL(res.url || key, this.displayedUrl);
        if (shouldBypassPartialNavigation(resolved)) return null;
        const entry: PrefetchedEntry = { at: Date.now(), html: await res.text(), url: resolved.href };
        if (!this.client || this.fullNavigationPending) return null;
        this.prefetchCache.delete(key);
        this.prefetchCache.set(key, entry);
        if (this.prefetchCache.size > MAX_PREFETCH_ENTRIES) {
          const oldest = this.prefetchCache.keys().next().value;
          if (oldest) this.prefetchCache.delete(oldest);
        }
        return entry;
      })
      .catch(() => null)
      .finally(() => this.prefetchInFlight.delete(key));
    this.prefetchInFlight.set(key, req);
    return req;
  }

  private async takePrefetched(requestHref: string, signal?: AbortSignal) {
    const key = withoutHash(new URL(requestHref));
    let entry = this.prefetchCache.get(key) ?? null;
    if (entry && Date.now() - entry.at >= PREFETCH_TTL_MS) {
      this.prefetchCache.delete(key);
      entry = null;
    }
    const inflight = !entry ? this.prefetchInFlight.get(key) : undefined;
    if (inflight) {
      if (signal) {
        signal.throwIfAborted();
        let onAbort: (() => void) | undefined;
        try {
          entry = await Promise.race([
            inflight,
            new Promise<never>((_resolve, reject) => {
              onAbort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
              signal.addEventListener("abort", onAbort, { once: true });
            }),
          ]);
        } finally {
          if (onAbort) signal.removeEventListener("abort", onAbort);
        }
      } else {
        entry = await inflight;
      }
    }
    if (!entry) return null;
    this.prefetchCache.delete(key);
    const res = new Response(entry.html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    Object.defineProperty(res, "url", { value: entry.url });
    return res;
  }

  private readonly handlePageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    this.fullNavigationPending = false;
    this.displayedUrl = new URL(window.location.href);
    this.displayedState = readHistoryState();
    this.currentEntryKey = ensureCurrentHistoryEntryKey();
    if (this.client) this.client.location = SwupLocation.fromUrl(this.displayedUrl.href);
  };

  private linkTarget(el: Element) {
    const href = el.getAttribute("href");
    if (!href) return null;
    const rawBase = document.head.querySelector("base[href]")?.getAttribute("href");
    const base = (rawBase && resolveNavigationUrl(rawBase, this.displayedUrl)) || this.displayedUrl;
    const resolved = resolveNavigationUrl(href, base);
    return resolved ? resolveProgrammaticNavigationUrl(resolved.href, this.displayedUrl) : null;
  }

  private ignoreVisit(el?: Element, event?: Event) {
    if (!el || !(event instanceof MouseEvent)) return false;
    const targetAttr = el.getAttribute("target")?.toLowerCase();
    if (!isPrimaryClick(event) || el.hasAttribute("download") || (targetAttr && targetAttr !== "_self")) return true;

    const target = this.linkTarget(el);
    if (!target) {
      event.preventDefault();
      reportUnsafeNavigation();
      return true;
    }
    if (withoutHash(target) === withoutHash(this.displayedUrl)) {
      event.preventDefault();
      this.navigateWithinDocument(target, { focus: event.detail === 0, triggerElement: el });
      return true;
    }
    if (
      this.fullNavigationPending ||
      shouldBypassPartialNavigation(target) ||
      currentPageRequiresFullNavigationExit() ||
      el.closest('[data-no-swup], [data-navigation="full"], [rel~="external"]')
    ) {
      event.preventDefault();
      this.navigateFully(target);
      return true;
    }
    return false;
  }

  start() {
    if (this.client) return;
    document.addEventListener("click", this.blockUnsafeClick, true);
    document.addEventListener("pointerover", this.handlePrefetchHint, { capture: true, passive: true });
    document.addEventListener("touchstart", this.handlePrefetchHint, { capture: true, passive: true });
    window.addEventListener("pageshow", this.handlePageShow);
    this.originalScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";

    const state = readHistoryState();
    if (state.source !== "swup") updateHistoryRecord(null, { index: state.index ?? 1 });
    this.displayedState = readHistoryState();

    const client = new Swup({
      containers: ["#main"],
      cache: false,
      animationSelector: false,
      timeout: 0,
      ignoreVisit: (_url, { el, event }) => this.ignoreVisit(el, event),
      skipPopStateHandling: () => {
        if (this.fullNavigationPending) return true;
        const target = new URL(window.location.href);
        if (withoutHash(target) === withoutHash(this.displayedUrl)) {
          this.navigateWithinDocument(target, { history: true, targetEntryKey: ensureCurrentHistoryEntryKey() });
          return true;
        }
        if (currentPageRequiresFullNavigationExit() || shouldBypassPartialNavigation(target)) {
          this.navigateFully(target);
          return true;
        }
        return false;
      },
    });
    this.client = client;

    client.hooks.replace("link:click", (_visit, { el, event }) => {
      event.preventDefault();
      const target = this.linkTarget(el);
      if (target) this.navigate(target, { focus: event.detail === 0, triggerElement: el });
      else reportUnsafeNavigation();
    });

    client.hooks.on("visit:start", (visit) => {
      this.active?.controller.abort();
      visit.animation.animate = false;
      const detail: NavigationEventDetail = {
        focus:
          typeof visit.meta.focus === "boolean"
            ? visit.meta.focus
            : visit.history.popstate || !visit.trigger.event || (visit.trigger.event as MouseEvent).detail === 0,
        fromEntryKey: this.currentEntryKey,
        history: visit.history.popstate,
        targetEntryKey: visit.history.popstate ? ensureCurrentHistoryEntryKey() : window.crypto.randomUUID(),
        targetUrl: new URL(visit.to.url + visit.to.hash, this.displayedUrl).href,
        triggerElement: visit.trigger.el,
      };
      this.active = { controller: new AbortController(), detail, sourceHref: this.displayedUrl.href, visit };
      dispatchNav(NAVIGATION_START_EVENT, detail);
    });

    client.hooks.on("visit:abort", (visit) => {
      if (this.active?.visit === visit) this.cancelActiveVisit();
    });

    client.hooks.replace("fetch:request", async (visit, { url, options }) => {
      const requestHref = new URL(url, this.displayedUrl).href;
      const response =
        (await this.takePrefetched(requestHref, this.active?.controller.signal)) ??
        (await fetch(requestHref, { ...options, cache: "no-cache", signal: this.active?.controller.signal }));
      if (!response.ok) throw new Error(`Navigation request returned HTTP ${response.status}.`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!HTML_CONTENT_TYPE.test(contentType))
        throw new Error(`Navigation request returned unsupported content type: ${contentType || "unknown"}.`);
      if (shouldBypassPartialNavigation(new URL(response.url || visit.to.url, this.displayedUrl))) {
        throw new Error("Navigation response redirected outside partial-navigation scope.");
      }
      return response;
    });

    client.hooks.replace("page:load", async (visit, args, load) => {
      const active = this.active;
      const timer = window.setTimeout(
        () =>
          active?.controller.abort(new Error(`Navigation request timed out after ${PARTIAL_REQUEST_TIMEOUT_MS} ms.`)),
        PARTIAL_REQUEST_TIMEOUT_MS,
      );
      try {
        const page = await load!(visit, args);
        active?.controller.signal.throwIfAborted();
        return page;
      } catch (error) {
        visit.meta.loadError = active?.controller.signal.reason ?? error;
        return {
          url: this.active?.visit === visit ? visit.to.url : window.location.pathname + window.location.search,
          html: "",
        };
      } finally {
        window.clearTimeout(timer);
      }
    });

    client.hooks.replace("content:replace", (visit) => {
      if (this.active?.visit !== visit) return;
      if (visit.meta.loadError) throw visit.meta.loadError;

      const { detail, sourceHref } = this.active;
      const parsedDocument = visit.to.document!;
      const nextMain = parsedDocument.getElementById("main");
      const main = document.getElementById("main");
      const title = parsedDocument.title.trim();
      if (!title || !main || !nextMain)
        throw new Error("Navigation response is missing required title or #main shell.");

      const pageData = readPageDataFromDocument(nextMain);
      if (!pageData?.pageType) throw new Error("Missing Halo page data.");

      const finalTarget = new URL(visit.to.url, this.displayedUrl);
      finalTarget.hash = visit.to.hash || new URL(detail.targetUrl).hash;

      const contentTarget =
        pageData.pageType === "post" && pageData.currentPost?.name
          ? { kind: "Post" as const, name: pageData.currentPost.name, plural: "posts" as const }
          : pageData.pageType === "page" && pageData.currentPage?.name
            ? { kind: "SinglePage" as const, name: pageData.currentPage.name, plural: "singlepages" as const }
            : null;
      const tracker = contentTarget
        ? findPostTracker(parsedDocument.head, finalTarget, contentTarget.name, contentTarget.plural)
        : null;
      const commentSection = contentTarget ? nextMain.querySelector(POST_COMMENT_SECTION_SELECTOR) : null;
      const comments =
        commentSection && contentTarget
          ? findPostComments(commentSection, finalTarget, contentTarget.name, contentTarget.kind)
          : null;
      const cards = planMusicCardNavigation(parsedDocument.head, this.displayedUrl, finalTarget, pageData.pageType);
      const ignoredHead = tracker
        ? [...cards.ignoreNext, tracker.script, ...findUnusedLightGalleryResources(parsedDocument, finalTarget)]
        : cards.ignoreNext;
      const authUserChanged = Boolean(
        typeof pageData.user === "string" && window.haloData?.user && pageData.user !== window.haloData.user,
      );

      if (
        authUserChanged ||
        (commentSection && !comments) ||
        headNavigationContractChanged(parsedDocument, finalTarget, this.displayedUrl, {
          current: cards.ignoreCurrent,
          next: ignoredHead,
        })
      ) {
        this.navigateFully(finalTarget);
        return;
      }

      detail.pageData = pageData;
      detail.postVisit = tracker?.visit;
      if (comments && commentSection) {
        comments.script.remove();
        commentSection.removeAttribute("data-navigation-exit");
        detail.postComments = comments.options;
      }
      if (cards.toLoad) loadMusicCardAssets(cards.toLoad);

      const historyState = {
        ...readHistoryState(),
        url: finalTarget.pathname + finalTarget.search + finalTarget.hash,
        [HISTORY_ENTRY_KEY]: detail.targetEntryKey,
        ...(visit.history.popstate ? {} : { themePreviousUrl: sourceHref, [THEME_SOURCE_HISTORY_DEPTH_KEY]: 1 }),
      };
      window.history.replaceState(historyState, "", finalTarget);
      this.displayedState = historyState;
      this.displayedUrl = finalTarget;
      this.currentEntryKey = detail.targetEntryKey;
      detail.targetUrl = finalTarget.href;

      Alpine.mutateDom(() => {
        Alpine.destroyTree(main);
        client.replaceContent(visit);
      });
      document.title = title;
      syncPageMetadata(parsedDocument);
      dispatchNav(NAVIGATION_SUCCESS_EVENT, detail);
    });

    client.hooks.replace("content:scroll", () => true);
    client.hooks.on("visit:end", (visit) => this.finishVisit(visit));
    client.hooks.replace("visit:fail", (visit, { error }) => {
      (client as unknown as { navigating: boolean }).navigating = false;
      if (this.active?.visit !== visit) return;
      dispatchNav(NAVIGATION_ERROR_EVENT, { ...this.active.detail, error });
      this.finishVisit(visit);
    });
  }

  private cancelActiveVisit() {
    if (!this.active) return;
    const { visit, controller } = this.active;
    controller.abort();
    this.finishVisit(visit);
  }

  private finishVisit(visit: Visit) {
    if (this.active?.visit !== visit) return;
    const { detail } = this.active;
    this.active = undefined;
    dispatchNav(NAVIGATION_COMPLETE_EVENT, detail);
  }

  stop() {
    this.fullNavigationPending = false;
    this.prefetchCache.clear();
    this.prefetchInFlight.clear();
    this.cancelActiveVisit();
    if (this.originalScrollRestoration) window.history.scrollRestoration = this.originalScrollRestoration;
    void this.client?.destroy();
    this.client = undefined;
    document.removeEventListener("click", this.blockUnsafeClick, true);
    document.removeEventListener("pointerover", this.handlePrefetchHint, true);
    document.removeEventListener("touchstart", this.handlePrefetchHint, true);
    window.removeEventListener("pageshow", this.handlePageShow);
  }

  get currentPageUrl() {
    return this.displayedUrl;
  }

  navigate(target: URL, options: NavigateOptions = {}) {
    if (this.fullNavigationPending) return;
    if (isSameDocumentUrl(target, this.displayedUrl)) return this.navigateWithinDocument(target, options);
    this.start();
    this.client!.navigate(
      target.href,
      { animate: false, meta: { focus: options.focus } },
      { el: options.triggerElement },
    );
  }

  navigateFully(target: URL) {
    if (this.fullNavigationPending) return true;
    this.fullNavigationPending = true;
    this.prefetchCache.clear();
    this.prefetchInFlight.clear();
    this.cancelActiveVisit();
    document.dispatchEvent(
      new CustomEvent<FullNavigationEventDetail>(NAVIGATION_FULL_RELOAD_EVENT, {
        detail: { targetUrl: target.toString() },
      }),
    );
    this.assignLocation(target);
    return true;
  }

  private navigateWithinDocument(target: URL, options: NavigateOptions) {
    if (this.fullNavigationPending) return;
    const pendingAddress = !isSameDocumentUrl(this.displayedUrl, new URL(window.location.href));
    this.cancelActiveVisit();

    const previousUrl = this.displayedUrl;
    const fromEntryKey = this.currentEntryKey;
    const historyNavigation = options.history === true;
    const createsNewEntry = !historyNavigation && (pendingAddress || target.href !== window.location.href);
    const targetEntryKey =
      options.targetEntryKey ??
      (!createsNewEntry && target.href === previousUrl.href ? fromEntryKey : window.crypto.randomUUID());

    if (createsNewEntry) {
      const baseState = pendingAddress ? this.displayedState : readHistoryState();
      const currentDepth = baseState[THEME_SOURCE_HISTORY_DEPTH_KEY];
      const nextDepth =
        typeof currentDepth === "number" && Number.isSafeInteger(currentDepth) && currentDepth > 0
          ? currentDepth + 1
          : typeof baseState.themePreviousUrl === "string" && baseState.themePreviousUrl
            ? 2
            : null;
      const nextState = {
        ...readHistoryState(),
        ...(typeof baseState.themePreviousUrl === "string" ? { themePreviousUrl: baseState.themePreviousUrl } : {}),
        url: target.pathname + target.search + target.hash,
        [HISTORY_ENTRY_KEY]: targetEntryKey,
        ...(nextDepth === null ? {} : { [THEME_SOURCE_HISTORY_DEPTH_KEY]: nextDepth }),
      };
      if (pendingAddress) window.history.replaceState(nextState, "", target);
      else window.history.pushState(nextState, "", target);
      this.displayedState = nextState;
    } else if (historyNavigation) {
      this.displayedState = readHistoryState();
    }

    this.displayedUrl = target;
    if (this.client) this.client.location = SwupLocation.fromUrl(target.href);
    this.currentEntryKey = targetEntryKey;
    dispatchNav(NAVIGATION_SAME_DOCUMENT_EVENT, {
      focus: options.focus === true || historyNavigation,
      fromEntryKey,
      history: historyNavigation,
      targetEntryKey,
      targetUrl: target.toString(),
      ...(options.triggerElement ? { triggerElement: options.triggerElement } : {}),
    });
    if (!historyNavigation && previousUrl.hash !== target.hash) {
      window.dispatchEvent(new window.HashChangeEvent("hashchange", { oldURL: previousUrl.href, newURL: target.href }));
    }
  }
}

export function startPartialNavigation() {
  if (navigationController) return;
  try {
    navigationController = new PartialPageNavigator();
    navigationController.start();
  } catch (error) {
    navigationController?.stop();
    navigationController = null;
    logWarn("Unable to initialize swup. Using full-page navigation.", error);
  }
}

export function navigateWithFullReload(url: string) {
  const target = resolveProgrammaticNavigationUrl(url, navigationController?.currentPageUrl);
  if (!target) return (reportUnsafeNavigation(), false);
  if (navigationController && (target.protocol === "http:" || target.protocol === "https:")) {
    return navigationController.navigateFully(target);
  }
  document.dispatchEvent(
    new CustomEvent<FullNavigationEventDetail>(NAVIGATION_FULL_RELOAD_EVENT, {
      detail: { targetUrl: target.toString() },
    }),
  );
  try {
    window.location.assign(target.href);
  } catch {
    // Ignored in non-navigating test hosts.
  }
  return true;
}

export function navigateToUrl(url: string) {
  const current = navigationController?.currentPageUrl ?? new URL(window.location.href);
  const target = resolveProgrammaticNavigationUrl(url, current);
  if (!target) return (reportUnsafeNavigation(), false);
  if (
    shouldBypassPartialNavigation(target) ||
    (currentPageRequiresFullNavigationExit() && !isSameDocumentUrl(target, current)) ||
    !navigationController
  ) {
    return navigateWithFullReload(target.toString());
  }
  navigationController.navigate(target, { focus: true });
  return true;
}
