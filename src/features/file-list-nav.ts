import Alpine from "../common/alpine.ts";
import { isInteractiveEventTarget, shouldIgnoreGlobalKeyboardEvent } from "../common/keyboard.ts";
import { getPreferredScrollBehavior } from "../common/motion.ts";
import {
  NAVIGATION_COMPLETE_EVENT,
  NAVIGATION_START_EVENT,
  navigateToUrl,
  navigateWithFullReload,
} from "../common/navigation.ts";

export function registerFileListNavComponent() {
  Alpine.data("fileListNav", () => ({
    focusInHandler: null as ((event: FocusEvent) => void) | null,
    items: [] as HTMLElement[],
    keydownHandler: null as ((event: KeyboardEvent) => void) | null,
    navigationCompleteHandler: null as (() => void) | null,
    navigationStartHandler: null as (() => void) | null,
    selectedIndex: -1,

    bindListeners() {
      if (!this.keydownHandler) {
        this.keydownHandler = (e) => this.handleKeydown(e);
        window.addEventListener("keydown", this.keydownHandler);
      }
      if (!this.focusInHandler) {
        this.focusInHandler = (e) => this.handleFocusIn(e);
        window.addEventListener("focusin", this.focusInHandler);
      }
    },

    destroy() {
      this.unbindListeners();
      if (this.navigationStartHandler)
        document.removeEventListener(NAVIGATION_START_EVENT, this.navigationStartHandler);
      if (this.navigationCompleteHandler)
        document.removeEventListener(NAVIGATION_COMPLETE_EVENT, this.navigationCompleteHandler);
      this.navigationStartHandler = this.navigationCompleteHandler = null;
    },

    handleFocusIn(event: FocusEvent) {
      const focused = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-nav-item]") : null;
      const idx = focused ? this.items.indexOf(focused) : -1;
      if (idx >= 0) this.selectedIndex = idx;
      else if (isInteractiveEventTarget(event)) this.selectedIndex = -1;
    },

    handleKeydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      const inCurrentList =
        event.target instanceof Element && this.$el.contains(event.target) && event.target.closest("[data-nav-item]");
      if ((shouldIgnoreGlobalKeyboardEvent(event) && !inCurrentList) || this.items.length === 0) return;

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        this.selectedIndex =
          event.key === "ArrowDown"
            ? (this.selectedIndex + 1) % this.items.length
            : this.selectedIndex < 0
              ? this.items.length - 1
              : (this.selectedIndex - 1 + this.items.length) % this.items.length;
        this.scrollToSelected();
        return;
      }
      if (event.key !== "Enter") return;

      const item = this.items[this.selectedIndex];
      const link = item instanceof HTMLAnchorElement ? item : item?.querySelector<HTMLAnchorElement>("a[href]");
      const targetAttr = link?.getAttribute("target")?.toLowerCase();
      if (!link?.href || link.hasAttribute("download") || (targetAttr && targetAttr !== "_self")) return;

      event.preventDefault();
      if (link.closest('[data-no-swup], [data-navigation="full"], [rel~="external"]'))
        navigateWithFullReload(link.href);
      else navigateToUrl(link.href);
    },

    init() {
      this.items = Array.from(this.$el.querySelectorAll<HTMLElement>("[data-nav-item]"));
      if (this.items.length > 0) this.selectedIndex = 0;
      this.bindListeners();
      this.navigationStartHandler = () => this.unbindListeners();
      this.navigationCompleteHandler = () => this.bindListeners();
      document.addEventListener(NAVIGATION_START_EVENT, this.navigationStartHandler);
      document.addEventListener(NAVIGATION_COMPLETE_EVENT, this.navigationCompleteHandler);
    },

    isSelected(item: HTMLElement) {
      return this.items[this.selectedIndex] === item;
    },

    scrollToSelected() {
      const current = this.items[this.selectedIndex];
      if (!current) return;
      const target =
        current instanceof HTMLAnchorElement
          ? current
          : current.querySelector<HTMLElement>('a[href], button, [tabindex]:not([tabindex="-1"])');
      target?.focus({ preventScroll: true });
      current.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: "nearest" });
    },

    unbindListeners() {
      if (this.keydownHandler) {
        window.removeEventListener("keydown", this.keydownHandler);
        this.keydownHandler = null;
      }
      if (this.focusInHandler) {
        window.removeEventListener("focusin", this.focusInHandler);
        this.focusInHandler = null;
      }
    },
  }));
}
