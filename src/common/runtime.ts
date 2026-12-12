import { initCodeBlocks } from "../features/code-blocks";
import { initContinuity } from "../features/continuity";
import Alpine from "./alpine";
import { logError, logWarn } from "./logger";
import {
  NAVIGATION_ERROR_EVENT,
  NAVIGATION_FULL_RELOAD_EVENT,
  NAVIGATION_SAME_DOCUMENT_EVENT,
  NAVIGATION_START_EVENT,
  NAVIGATION_SUCCESS_EVENT,
  navigateWithFullReload,
  startPartialNavigation,
  type NavigationEventDetail,
} from "./navigation";
import { syncHaloDataFromDocument } from "./page-data";
import { loadPostCommentWidget, observePostComments, recordPostVisit, type PostComments } from "./post-navigation";
import { dispatchPageReady, dispatchRuntimeStatus } from "./runtime-events";
import { initTaskListInteraction } from "./task-list";
import { initUiActions } from "./ui-actions";

const COMMENT_WIDGET_TIMEOUT_MS = 5000;
const MAX_SCROLL_ENTRIES = 100;

let navigationSequence = 0;
let scrollFrameId: number | null = null;
let fullNavigationPending = false;
let pendingFailure: NavigationEventDetail | null = null;
let disposePostComments: (() => void) | undefined;
const scrollPositions = new Map<string, { top: number; postHref?: string }>();

function hydrateLegacyImages(root: ParentNode = document) {
  for (const img of root.querySelectorAll<HTMLImageElement>("img.lozad:is([data-src], [data-srcset])")) {
    if (img.dataset.loaded === "true") continue;
    const { src, srcset, sizes } = img.dataset;
    if (!src?.trim() && !srcset?.trim()) continue;
    if (!img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
    if (sizes?.trim()) img.sizes = sizes;
    if (srcset?.trim()) img.srcset = srcset;
    if (src?.trim()) img.src = src;
    img.dataset.loaded = "true";
    img.classList.add("loaded");
  }
}

function rememberScrollPosition(entryKey: string) {
  const main = document.getElementById("main");
  if (!main || !entryKey) return;
  scrollPositions.delete(entryKey);
  scrollPositions.set(entryKey, {
    top: Math.max(0, main.scrollTop),
    postHref: main.querySelector<HTMLAnchorElement>("[data-post-record] a:focus")?.href,
  });
  if (scrollPositions.size > MAX_SCROLL_ENTRIES) {
    const oldest = scrollPositions.keys().next().value;
    if (oldest !== undefined) scrollPositions.delete(oldest);
  }
}

function cancelPendingScroll() {
  if (scrollFrameId !== null) {
    window.cancelAnimationFrame(scrollFrameId);
    scrollFrameId = null;
  }
}

function findHashTarget() {
  const raw = window.location.hash.slice(1);
  if (!raw) return null;
  try {
    const name = decodeURIComponent(raw);
    return document.getElementById(name) ?? document.getElementsByName(name)[0] ?? null;
  } catch {
    return document.getElementById(raw);
  }
}

export function focusNavigationContext(detail: NavigationEventDetail, hashTarget = findHashTarget()) {
  if (!detail.focus) return;
  const target = hashTarget instanceof HTMLElement ? hashTarget : document.getElementById("main");
  if (!(target instanceof HTMLElement)) return;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

export function announceNavigation() {
  const announcer = document.getElementById("navigation-announcer");
  if (announcer) announcer.textContent = `Loaded ${document.title}`;
}

function restoreScrollPosition(detail: NavigationEventDetail) {
  cancelPendingScroll();
  const saved = detail.history ? scrollPositions.get(detail.targetEntryKey) : undefined;
  const rawHash = window.location.hash.slice(1);
  if (
    !saved &&
    rawHash &&
    (rawHash === "halo-comment" || Boolean(new URLSearchParams(rawHash).get("halo-comment")?.trim()))
  ) {
    const comment = document.querySelector<HTMLElement>(
      '#main comment-widget, #main .terminal-comments > div[id^="comment-"]',
    );
    if (comment) {
      if (!detail.history && detail.fromEntryKey === detail.targetEntryKey) {
        comment.scrollIntoView({ behavior: "auto", block: "start" });
        focusNavigationContext(detail, comment);
      }
      return;
    }
  }
  scrollFrameId = window.requestAnimationFrame(() => {
    scrollFrameId = null;
    const hashTarget = saved ? null : findHashTarget();
    if (hashTarget instanceof HTMLElement) {
      hashTarget.scrollIntoView({ behavior: "auto", block: "start" });
      focusNavigationContext(detail, hashTarget);
      return;
    }
    const main = document.getElementById("main");
    main?.scrollTo({ behavior: "auto", top: saved?.top ?? 0 });
    if (detail.focus && saved?.postHref && main) {
      const links = main.querySelectorAll<HTMLAnchorElement>("[data-post-record] a[href]");
      const previous = Array.from(links).find((link) => link.href === saved.postHref);
      if (previous) return previous.focus({ preventScroll: true });
    }
    focusNavigationContext(detail, null);
  });
}

async function mountPostComments(main: HTMLElement, comments: PostComments, expectedSeq: number) {
  try {
    await loadPostCommentWidget(comments, COMMENT_WIDGET_TIMEOUT_MS);
    if (fullNavigationPending || expectedSeq !== navigationSequence || !main.isConnected) return;
    disposePostComments = observePostComments(main, comments);
  } catch (error) {
    logWarn("Unable to initialize the official comment widget.", error);
  }
}

function bindGlobalEvents() {
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, () => {
    fullNavigationPending = true;
    pendingFailure = null;
    navigationSequence += 1;
    cancelPendingScroll();
  });
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    fullNavigationPending = false;
    const main = document.getElementById("main");
    main?.classList.remove("loading");
    main?.removeAttribute("aria-busy");
  });

  document.addEventListener(NAVIGATION_START_EVENT, (e) => {
    pendingFailure = null;
    navigationSequence += 1;
    rememberScrollPosition(e.detail.fromEntryKey);
    cancelPendingScroll();
    const main = document.getElementById("main");
    main?.classList.add("loading");
    main?.setAttribute("aria-busy", "true");
  });

  document.addEventListener(NAVIGATION_SUCCESS_EVENT, (e) => {
    pendingFailure = null;
    if (fullNavigationPending) return;
    const seq = navigationSequence;
    disposePostComments?.();
    disposePostComments = undefined;
    const main = document.getElementById("main");
    const pageType = syncHaloDataFromDocument(e.detail.pageData)?.pageType ?? "unknown";
    if (main) {
      Alpine.initTree(main);
      initUiActions(main);
      initCodeBlocks(main);
      hydrateLegacyImages(main);
      main.classList.remove("loading");
      main.removeAttribute("aria-busy");
    }
    initTaskListInteraction();
    announceNavigation();
    restoreScrollPosition(e.detail);
    if (e.detail.postVisit) void recordPostVisit(e.detail.postVisit);
    dispatchPageReady({ pageType });
    if (main && e.detail.postComments) void mountPostComments(main, e.detail.postComments, seq);
  });

  document.addEventListener(NAVIGATION_SAME_DOCUMENT_EVENT, (e) => {
    pendingFailure = null;
    if (fullNavigationPending) return;
    const main = document.getElementById("main");
    main?.classList.remove("loading");
    main?.removeAttribute("aria-busy");
    if (e.detail.fromEntryKey !== e.detail.targetEntryKey) rememberScrollPosition(e.detail.fromEntryKey);
    restoreScrollPosition(e.detail);
  });

  document.addEventListener(NAVIGATION_ERROR_EVENT, (e) => {
    if (fullNavigationPending) return;
    pendingFailure = e.detail;
    const main = document.getElementById("main");
    main?.classList.remove("loading");
    main?.removeAttribute("aria-busy");
    logError("Partial navigation failed.", e.detail.error);
    const targetUrl = e.detail.targetUrl;
    dispatchRuntimeStatus({
      level: "error",
      message: "Navigation failed. Retrying with a full page load...",
      ...(targetUrl ? { targetUrl } : {}),
    });
    if (!targetUrl) return;
    window.requestAnimationFrame(() => {
      if (pendingFailure === e.detail) {
        pendingFailure = null;
        navigateWithFullReload(targetUrl);
      }
    });
  });
}

export function bootstrapRuntime() {
  syncHaloDataFromDocument();
  window.Alpine = Alpine;
  Alpine.start();
  hydrateLegacyImages();
  initContinuity();
  bindGlobalEvents();
  startPartialNavigation();
  initTaskListInteraction();
  initUiActions();
  initCodeBlocks();
  document.documentElement.setAttribute("data-theme-ready", "");
}
