import Alpine from "../common/alpine.ts";
import { shouldIgnoreGlobalKeyboardEvent } from "../common/keyboard.ts";
import { getPreferredScrollBehavior } from "../common/motion.ts";
import {
  NAVIGATION_COMPLETE_EVENT,
  NAVIGATION_SAME_DOCUMENT_EVENT,
  NAVIGATION_START_EVENT,
} from "../common/navigation.ts";
import { observeArticleToc, type ArticleTocItem } from "./article-tools.ts";

export function registerPostViewerComponent() {
  Alpine.data("postViewer", () => {
    let rawItems: ArticleTocItem[] = [];
    let headingEls: (HTMLElement | null)[] = [];
    const idToIndex = new Map<string, number>();
    let headingOffsets = new Float64Array(0);
    let hasMissingHeadings = false;
    let layoutValid = false;
    let snapBodyOffsetTop = 0;
    let snapBodyHeight = 0;
    let snapMainHeight = 0;
    let snapMainScrollHeight = 0;
    let lastScrollTop = Number.NaN;

    return {
      activeHeadingId: "",
      keydownHandler: null as ((event: KeyboardEvent) => void) | null,
      navigationCompleteHandler: null as (() => void) | null,
      navigationStartHandler: null as (() => void) | null,
      readingProgress: 0,
      scrollAmount: 100,
      scrollFrameId: null as number | null,
      stopTrackingProgress: null as (() => void) | null,
      stopTrackingToc: null as (() => void) | null,
      tocItems: [] as ArticleTocItem[],

      destroy() {
        this.unbindListeners();
        this.stopTrackingToc?.();
        this.stopTrackingToc = null;
        if (this.navigationStartHandler)
          document.removeEventListener(NAVIGATION_START_EVENT, this.navigationStartHandler);
        if (this.navigationCompleteHandler)
          document.removeEventListener(NAVIGATION_COMPLETE_EVENT, this.navigationCompleteHandler);
        this.navigationStartHandler = this.navigationCompleteHandler = null;
      },

      handleKeydown(event: KeyboardEvent) {
        if (shouldIgnoreGlobalKeyboardEvent(event)) return;
        if (event.shiftKey && event.key !== " ") return;
        const main = document.getElementById("main");
        if (!main) return;
        const pageStep = main.clientHeight * 0.8;
        const byMap: Record<string, number> = {
          ArrowDown: this.scrollAmount,
          j: this.scrollAmount,
          ArrowUp: -this.scrollAmount,
          k: -this.scrollAmount,
          PageDown: pageStep,
          PageUp: -pageStep,
          " ": (event.shiftKey ? -1 : 1) * pageStep,
        };
        if (event.key in byMap) {
          event.preventDefault();
          main.scrollBy({ behavior: getPreferredScrollBehavior(), top: byMap[event.key] });
        } else if (event.key === "End" || event.key === "Home") {
          event.preventDefault();
          main.scrollTo({ behavior: getPreferredScrollBehavior(), top: event.key === "End" ? main.scrollHeight : 0 });
        }
      },

      init() {
        const content = this.$el.querySelector(".terminal-content");
        if (content) this.stopTrackingToc = observeArticleToc(content, (items) => this.updateToc(items));
        this.bindListeners();
        this.navigationStartHandler = () => this.unbindListeners();
        this.navigationCompleteHandler = () => this.bindListeners();
        document.addEventListener(NAVIGATION_START_EVENT, this.navigationStartHandler);
        document.addEventListener(NAVIGATION_COMPLETE_EVENT, this.navigationCompleteHandler);
      },

      bindListeners() {
        if (!this.keydownHandler) {
          this.keydownHandler = (e: KeyboardEvent) => this.handleKeydown(e);
          window.addEventListener("keydown", this.keydownHandler);
        }
        const main = this.$el.closest<HTMLElement>("#main");
        const content = this.$el.querySelector<HTMLElement>(".terminal-content");
        if (this.stopTrackingProgress || !main || !content) return;

        const resolveHeadingEl = (idx: number) => {
          let el = headingEls[idx];
          if (!el || !el.isConnected) {
            const found = document.getElementById(rawItems[idx].id);
            el = headingEls[idx] = found && this.$el.contains(found) ? found : null;
          }
          return el;
        };

        const measureLayout = () => {
          const mainRect = main.getBoundingClientRect();
          const mainTop = mainRect.top + main.clientTop;
          const bodyRect = content.getBoundingClientRect();
          const scrollTop = main.scrollTop;
          snapMainHeight = main.clientHeight;
          snapMainScrollHeight = main.scrollHeight;
          snapBodyOffsetTop = bodyRect.top - mainTop + scrollTop;
          snapBodyHeight = bodyRect.height ?? bodyRect.bottom - bodyRect.top;

          const count = rawItems.length;
          if (headingOffsets.length !== count) headingOffsets = new Float64Array(count);
          hasMissingHeadings = false;
          for (let i = 0; i < count; i += 1) {
            const el = resolveHeadingEl(i);
            if (el) {
              headingOffsets[i] = el.getBoundingClientRect().top - mainTop + scrollTop;
            } else {
              headingOffsets[i] = Number.NaN;
              hasMissingHeadings = true;
            }
          }
          lastScrollTop = scrollTop;
          layoutValid = snapMainHeight > 0 && snapBodyHeight > 0;
        };

        const syncFromSnapshot = (scrollTop: number) => {
          const scrolled = scrollTop + snapMainHeight - snapBodyOffsetTop;
          this.readingProgress =
            snapMainHeight === 0 || scrolled < 0
              ? 0
              : scrolled >= snapBodyHeight
                ? 100
                : Math.floor((scrolled / snapBodyHeight) * 100);

          const count = rawItems.length;
          if (count === 0) {
            if (this.activeHeadingId) this.activeHeadingId = "";
            return;
          }

          const threshold = scrollTop + Math.min(120, Math.max(32, snapMainHeight * 0.25));
          let best = -1;
          if (!hasMissingHeadings) {
            let lo = 0;
            let hi = count - 1;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              if (headingOffsets[mid] <= threshold) {
                best = mid;
                lo = mid + 1;
              } else {
                hi = mid - 1;
              }
            }
          } else {
            for (let i = 0; i < count; i += 1) {
              if (headingOffsets[i] <= threshold) best = i;
            }
          }
          let nextActiveId = best >= 0 ? rawItems[best].id : "";

          if (window.location.hash.length > 1) {
            let decoded = window.location.hash.slice(1);
            try {
              decoded = decodeURIComponent(decoded);
            } catch {
              // Keep raw hash.
            }
            const hashIdx = idToIndex.get(decoded);
            if (hashIdx !== undefined) {
              const targetTop = headingOffsets[hashIdx] - scrollTop;
              const atLimit = snapMainHeight > 0 && Math.ceil(scrollTop + snapMainHeight) >= snapMainScrollHeight;
              const targetVisible = targetTop >= 0 && targetTop < snapMainHeight;
              if (targetVisible && (!nextActiveId || atLimit)) nextActiveId = decoded;
            }
          }

          if (!nextActiveId && snapMainHeight > 0 && headingOffsets[0] - scrollTop < snapMainHeight) {
            nextActiveId = rawItems[0].id;
          }
          if (this.activeHeadingId !== nextActiveId) this.activeHeadingId = nextActiveId;
        };

        let pendingScroll = false;
        const update = () => {
          const wasScroll = pendingScroll;
          pendingScroll = false;
          const scrollTop = main.scrollTop;
          if (!layoutValid || (wasScroll && scrollTop === lastScrollTop)) {
            measureLayout();
          } else {
            lastScrollTop = scrollTop;
          }
          syncFromSnapshot(main.scrollTop);
        };
        const schedule = () => {
          this.scrollFrameId ??= window.requestAnimationFrame(() => {
            this.scrollFrameId = null;
            update();
          });
        };
        const scheduleScroll = () => {
          pendingScroll = true;
          schedule();
        };
        const scheduleRelayout = () => {
          layoutValid = false;
          schedule();
        };

        const observer = window.ResizeObserver ? new window.ResizeObserver(scheduleRelayout) : null;
        for (const el of [main, this.$el, content]) observer?.observe(el);
        main.addEventListener("scroll", scheduleScroll, { passive: true });
        window.addEventListener("resize", scheduleRelayout);
        window.addEventListener("hashchange", schedule);
        document.addEventListener(NAVIGATION_SAME_DOCUMENT_EVENT, schedule);
        this.stopTrackingProgress = () => {
          layoutValid = false;
          observer?.disconnect();
          main.removeEventListener("scroll", scheduleScroll);
          window.removeEventListener("resize", scheduleRelayout);
          window.removeEventListener("hashchange", schedule);
          document.removeEventListener(NAVIGATION_SAME_DOCUMENT_EVENT, schedule);
        };
        layoutValid = false;
        update();
      },

      syncActiveHeading(mainTop?: number, clientHeight?: number, mainEl?: HTMLElement | null) {
        const count = rawItems.length;
        if (count === 0) {
          if (this.activeHeadingId) this.activeHeadingId = "";
          return;
        }

        let rootEl: Element | null = null;
        const resolveEl = (idx: number) => {
          let el = headingEls[idx];
          if (!el || !el.isConnected) {
            rootEl ??= this.$el;
            const found = document.getElementById(rawItems[idx].id);
            el = headingEls[idx] = found && rootEl.contains(found) ? found : null;
          }
          return el;
        };

        const main = mainEl !== undefined ? mainEl : this.$el.closest<HTMLElement>("#main");
        const top = mainTop ?? (main ? main.getBoundingClientRect().top + main.clientTop : 0);
        const height = clientHeight ?? main?.clientHeight ?? 0;
        const activationLine = top + Math.min(120, Math.max(32, height * 0.25));

        let lo = 0;
        let hi = count - 1;
        let best = -1;
        let fallbackLinear = false;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const el = resolveEl(mid);
          if (!el) {
            fallbackLinear = true;
            break;
          }
          if (el.getBoundingClientRect().top <= activationLine) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        if (fallbackLinear) {
          best = -1;
          for (let i = 0; i < count; i += 1) {
            const el = resolveEl(i);
            if (el && el.getBoundingClientRect().top <= activationLine) best = i;
          }
        }
        let nextActiveId = best >= 0 ? rawItems[best].id : "";

        if (window.location.hash.length > 1) {
          let decoded = window.location.hash.slice(1);
          try {
            decoded = decodeURIComponent(decoded);
          } catch {
            // Keep raw hash.
          }
          const hashIdx = idToIndex.get(decoded);
          if (hashIdx !== undefined) {
            const targetEl = resolveEl(hashIdx);
            const atLimit = Boolean(main && height > 0 && Math.ceil(main.scrollTop + height) >= main.scrollHeight);
            const targetTop = targetEl ? targetEl.getBoundingClientRect().top : Infinity;
            const targetVisible = targetTop >= top && targetTop < top + height;
            if (targetVisible && (!nextActiveId || atLimit)) nextActiveId = decoded;
          }
        }

        if (!nextActiveId && height > 0) {
          const first = resolveEl(0);
          if (first && first.getBoundingClientRect().top < top + height) nextActiveId = rawItems[0].id;
        }
        if (this.activeHeadingId !== nextActiveId) this.activeHeadingId = nextActiveId;
      },

      unbindListeners() {
        if (this.keydownHandler) {
          window.removeEventListener("keydown", this.keydownHandler);
          this.keydownHandler = null;
        }
        this.stopTrackingProgress?.();
        this.stopTrackingProgress = null;
        if (this.scrollFrameId !== null) {
          window.cancelAnimationFrame(this.scrollFrameId);
          this.scrollFrameId = null;
        }
      },

      updateToc(items: ArticleTocItem[]) {
        const focused = document.activeElement;
        rawItems = items;
        layoutValid = false;
        idToIndex.clear();
        headingEls = items.map((item, idx) => {
          idToIndex.set(item.id, idx);
          const el = document.getElementById(item.id);
          return el && this.$el.contains(el) ? el : null;
        });
        this.tocItems = items;
        this.syncActiveHeading();
        if (!(focused instanceof HTMLAnchorElement) || !this.$el.contains(focused.closest("details.reader-toc")))
          return;
        void this.$nextTick(() => {
          if (this.stopTrackingToc && focused.isConnected && document.activeElement === document.body) {
            focused.focus({ preventScroll: true });
          }
        });
      },
    };
  });
}
