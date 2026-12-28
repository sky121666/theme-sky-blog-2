import Alpine from "../common/alpine.ts";
import { prefersReducedMotion } from "../common/motion.ts";
import {
  NAVIGATION_FULL_RELOAD_EVENT,
  NAVIGATION_START_EVENT,
  NAVIGATION_SUCCESS_EVENT,
  type NavigationEventDetail,
} from "../common/navigation.ts";
import { PAGE_READY_EVENT } from "../common/runtime-events.ts";

interface SourceTitleRect {
  height: number;
  left: number;
  top: number;
}
interface ContinuitySnapshot {
  fromPageType: string;
  fromPostPermalink: string | null;
  isHistory: boolean;
  replacedAt: number | null;
  sourceTitleRect: SourceTitleRect | null;
}

const RETURN_FLASH_DURATION_MS = 650;
const MAX_ASYNC_FLIP_DELAY_MS = 120;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

let pendingSnapshot: ContinuitySnapshot | null = null;
let activeTitleAnimation: Animation | null = null;
let returnFlashTimerId: number | null = null;
let activeReturnRow: HTMLElement | null = null;
let continuityBound = false;
let transitionGeneration = 0;

function clearActiveEffects() {
  transitionGeneration += 1;
  activeTitleAnimation?.cancel();
  activeTitleAnimation = null;
  if (returnFlashTimerId !== null) {
    window.clearTimeout(returnFlashTimerId);
    returnFlashTimerId = null;
  }
  if (activeReturnRow) {
    delete activeReturnRow.dataset.returnedPost;
    activeReturnRow = null;
  }
}

function measureSourceTitleRect(detail: NavigationEventDetail): SourceTitleRect | null {
  if (detail.history || prefersReducedMotion()) return null;
  let targetPathname: string;
  try {
    targetPathname = new URL(detail.targetUrl, window.location.href).pathname;
  } catch {
    return null;
  }

  const candidate =
    detail.triggerElement?.closest<HTMLElement>(".home-file-row:not(.terminal-directory-row)") ??
    document.querySelector<HTMLElement>("#main .home-file-row.is-selected:not(.terminal-directory-row)");
  if (!candidate) return null;

  const anchor =
    candidate instanceof HTMLAnchorElement ? candidate : candidate.querySelector<HTMLAnchorElement>("a[href]");
  if (!anchor) return null;
  try {
    if (new URL(anchor.href, window.location.href).pathname !== targetPathname) return null;
  } catch {
    return null;
  }

  const titleEl =
    candidate.querySelector<HTMLElement>("[data-source-title], .home-file-title span") ??
    candidate.querySelector<HTMLElement>(".home-file-title") ??
    candidate;
  const rect = titleEl.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? { height: rect.height, left: rect.left, top: rect.top } : null;
}

function findReturnedPostRow(main: HTMLElement, fromPermalink: string): HTMLElement | null {
  let expectedPath: string;
  try {
    expectedPath = new URL(fromPermalink, window.location.href).pathname;
  } catch {
    return null;
  }
  for (const row of main.querySelectorAll<HTMLElement>("[data-post-record][data-post-permalink]")) {
    const raw = row.dataset.postPermalink;
    if (!raw) continue;
    try {
      if (new URL(raw, window.location.href).pathname === expectedPath)
        return row.closest<HTMLElement>(".home-file-row") ?? row;
    } catch {
      // Ignore malformed dataset permalink.
    }
  }
  for (const link of main.querySelectorAll<HTMLAnchorElement>(".home-file-row a[href], a.home-file-row[href]")) {
    try {
      if (new URL(link.href, window.location.href).pathname === expectedPath)
        return link.closest<HTMLElement>(".home-file-row");
    } catch {
      // Ignore malformed href.
    }
  }
  return null;
}

function runForwardTitleFlip(main: HTMLElement, snapshot: ContinuitySnapshot) {
  if (!snapshot.sourceTitleRect) return;
  if (snapshot.replacedAt !== null && window.performance.now() - snapshot.replacedAt > MAX_ASYNC_FLIP_DELAY_MS) return;
  const readerTitle = main.querySelector<HTMLElement>(".reader-title");
  if (!readerTitle || typeof readerTitle.animate !== "function") return;
  const targetRect = readerTitle.getBoundingClientRect();
  if (targetRect.width <= 0 || targetRect.height <= 0) return;

  const dx = clamp(snapshot.sourceTitleRect.left - targetRect.left, -48, 48);
  const dy = clamp(snapshot.sourceTitleRect.top - targetRect.top, -360, 360);
  const scale = clamp(snapshot.sourceTitleRect.height / targetRect.height, 0.52, 1);
  if (Math.abs(dy) > 2 || Math.abs(1 - scale) > 0.04) {
    activeTitleAnimation = readerTitle.animate(
      [
        {
          opacity: 0.78,
          transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(3)})`,
          transformOrigin: "left top",
        },
        { opacity: 1, transform: "translate(0px, 0px) scale(1)", transformOrigin: "left top" },
      ],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    activeTitleAnimation.onfinish = activeTitleAnimation.oncancel = () => (activeTitleAnimation = null);
  }
}

function applyContinuityTransition(main: HTMLElement | null = document.getElementById("main")) {
  const snapshot = pendingSnapshot;
  pendingSnapshot = null;
  if (!main || !snapshot) return;

  const toType = window.haloData?.pageType ?? "unknown";
  const isReader = (t: string) => t === "post" || t === "page";
  const direction = snapshot.isHistory || (isReader(snapshot.fromPageType) && !isReader(toType)) ? "back" : "forward";
  main.dataset.navDirection = direction;
  if (prefersReducedMotion()) return;

  if (direction === "forward" && snapshot.sourceTitleRect && isReader(toType)) {
    const gen = ++transitionGeneration;
    void Alpine.nextTick(() => {
      if (gen === transitionGeneration && main.isConnected) runForwardTitleFlip(main, snapshot);
    });
    return;
  }

  if (direction === "back" && snapshot.fromPostPermalink && !isReader(toType)) {
    const row = findReturnedPostRow(main, snapshot.fromPostPermalink);
    if (row) {
      activeReturnRow = row;
      row.dataset.returnedPost = "true";
      returnFlashTimerId = window.setTimeout(() => {
        if (activeReturnRow === row) {
          delete row.dataset.returnedPost;
          activeReturnRow = null;
        }
        returnFlashTimerId = null;
      }, RETURN_FLASH_DURATION_MS);
    }
  }
}

export function initContinuity() {
  if (continuityBound) return;
  continuityBound = true;

  document.addEventListener(NAVIGATION_START_EVENT, (e) => {
    clearActiveEffects();
    const fromType = window.haloData?.pageType ?? "unknown";
    const fromPermalink =
      fromType === "post"
        ? (window.haloData?.currentPost?.permalink ?? window.location.pathname)
        : fromType === "page"
          ? (window.haloData?.currentPage?.permalink ?? window.location.pathname)
          : null;
    pendingSnapshot = {
      fromPageType: fromType,
      fromPostPermalink: fromPermalink,
      isHistory: e.detail.history,
      replacedAt: null,
      sourceTitleRect: measureSourceTitleRect(e.detail),
    };
  });
  document.addEventListener(NAVIGATION_SUCCESS_EVENT, () => {
    if (pendingSnapshot) pendingSnapshot.replacedAt = window.performance.now();
  });
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, () => ((pendingSnapshot = null), clearActiveEffects()));
  document.addEventListener(PAGE_READY_EVENT, () => applyContinuityTransition());
}

export function resetContinuityForTests() {
  pendingSnapshot = null;
  clearActiveEffects();
}
