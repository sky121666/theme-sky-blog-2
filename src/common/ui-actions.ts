import { setCopyButtonState } from "../features/code-blocks.ts";
import { logWarn } from "./logger.ts";
import {
  NAVIGATION_FULL_RELOAD_EVENT,
  NAVIGATION_START_EVENT,
  navigateToUrl,
  THEME_SOURCE_HISTORY_DEPTH_KEY,
} from "./navigation.ts";

const SEARCH_RESTORE_TIMEOUT_MS = 60_000;
let cancelSearchFocusRestoration: (() => void) | null = null;
let cancelSearchStyleObservation: (() => void) | null = null;

function armSearchFocusRestoration(trigger: HTMLElement) {
  cancelSearchFocusRestoration?.();
  let timeoutId: number | null = null;
  let frameId: number | null = null;
  const cleanup = () => {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    if (frameId !== null) window.cancelAnimationFrame(frameId);
    window.removeEventListener("click", scheduleCheck, true);
    window.removeEventListener("keyup", onKeyUp, true);
    document.removeEventListener(NAVIGATION_START_EVENT, cleanup);
    document.removeEventListener(NAVIGATION_FULL_RELOAD_EVENT, cleanup);
    if (cancelSearchFocusRestoration === cleanup) cancelSearchFocusRestoration = null;
  };
  const scheduleCheck = () => {
    frameId ??= window.requestAnimationFrame(() => {
      frameId = null;
      const modal = document.querySelector("search-modal");
      const wrapper = modal?.shadowRoot?.querySelector<HTMLElement>(".modal__wrapper");
      if (!modal || wrapper?.style.display === "none") {
        cleanup();
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
      }
    });
  };
  const onKeyUp = (e: KeyboardEvent) => e.key === "Escape" && scheduleCheck();
  window.addEventListener("click", scheduleCheck, true);
  window.addEventListener("keyup", onKeyUp, true);
  document.addEventListener(NAVIGATION_START_EVENT, cleanup, { once: true });
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, cleanup, { once: true });
  timeoutId = window.setTimeout(cleanup, SEARCH_RESTORE_TIMEOUT_MS);
  cancelSearchFocusRestoration = cleanup;
}

export function disconnectSearchModalObserver() {
  cancelSearchStyleObservation?.();
}

function styleSearchSelectedResults() {
  const modal = document.querySelector("search-modal")?.shadowRoot;
  if (!modal) return;
  const injectStyle = () => {
    const form = modal.querySelector("search-form")?.shadowRoot;
    if (!form) return false;
    if (!form.querySelector("[data-theme-search-selected]")) {
      const style = document.createElement("style");
      style.dataset.themeSearchSelected = "";
      style.textContent = `[data-index]:is([class~="!bg-primary"],.bg-primary){--halo-search-widget-primary-color:color-mix(in srgb,#101610 82%,var(--terminal-text));box-shadow:inset 2px 0 var(--terminal-text);}`;
      form.append(style);
    }
    return true;
  };
  cancelSearchStyleObservation?.();
  if (injectStyle()) return;

  let timeoutId: number | null = null;
  const observer = new MutationObserver(() => {
    if (!modal.host.isConnected || injectStyle()) cleanup();
  });
  const cleanup = () => {
    observer.disconnect();
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    document.removeEventListener(NAVIGATION_START_EVENT, cleanup);
    document.removeEventListener(NAVIGATION_FULL_RELOAD_EVENT, cleanup);
    if (cancelSearchStyleObservation === cleanup) cancelSearchStyleObservation = null;
  };
  observer.observe(modal, { childList: true, subtree: true });
  document.addEventListener(NAVIGATION_START_EVENT, cleanup, { once: true });
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, cleanup, { once: true });
  timeoutId = window.setTimeout(cleanup, SEARCH_RESTORE_TIMEOUT_MS);
  cancelSearchStyleObservation = cleanup;
}

/* @halo-contract plugin=PluginSearchWidget surface=js-api contract=1.8.0 */
export function openSearchWidget(
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null,
) {
  const searchWidget = (window as unknown as { SearchWidget?: { open?: () => void } }).SearchWidget;
  if (typeof searchWidget?.open === "function") {
    if (trigger) armSearchFocusRestoration(trigger);
    searchWidget.open();
    styleSearchSelectedResults();
    return true;
  }
  logWarn("Official Halo SearchWidget is not loaded.");
  return false;
}

function returnToSource(trigger: HTMLElement) {
  const state = window.history.state;
  const previousUrl =
    typeof state?.themePreviousUrl === "string" && state.themePreviousUrl ? state.themePreviousUrl : document.referrer;
  try {
    const source = new URL(previousUrl);
    if (window.history.length > 1 && source.origin === window.location.origin && source.href !== window.location.href) {
      const depth = state?.[THEME_SOURCE_HISTORY_DEPTH_KEY];
      if (Number.isSafeInteger(depth) && depth >= window.history.length) navigateToUrl(source.href);
      else if (Number.isSafeInteger(depth) && depth > 1) window.history.go(-depth);
      else window.history.back();
      return;
    }
  } catch {
    // Direct entry without same-origin history.
  }
  navigateToUrl(trigger.dataset.homeUrl || window.haloData?.urls.home || "/");
}

async function copyCurrentPageLink(trigger: HTMLElement) {
  const permalink = window.haloData?.currentPost?.permalink || window.haloData?.currentPage?.permalink;
  const href = new URL(permalink || window.location.href, window.location.href).href;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(href);
    setCopyButtonState(trigger, "copied");
  } catch {
    setCopyButtonState(trigger, "failed");
  }
}

export function initUiActions(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-terminal-action]")) {
    if (el.dataset.terminalActionBound === "true") continue;
    el.dataset.terminalActionBound = "true";
    el.addEventListener("click", () => {
      const action = el.getAttribute("data-terminal-action");
      if (action === "search") openSearchWidget(el);
      else if (action === "source-back") returnToSource(el);
      else if (action === "copy-link") void copyCurrentPageLink(el);
    });
  }
}
