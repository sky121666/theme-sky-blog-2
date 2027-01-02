import Alpine from "../common/alpine.ts";
import { loadFiglet, registerFigletFont } from "../common/figlet-fonts.ts";
import { logError } from "../common/logger.ts";
import { PAGE_READY_EVENT, type PageReadyDetail } from "../common/runtime-events.ts";

const MEDIA_QUERY = "(min-width: 768px)";

export function canLoadAsciiTitle(element?: HTMLElement | null) {
  if (!element?.isConnected || !window.matchMedia(MEDIA_QUERY).matches) return false;
  for (let cur: HTMLElement | null = element; cur; cur = cur.parentElement) {
    if (cur.hidden || (cur !== element && cur.getAttribute("aria-hidden") === "true")) return false;
    const style = window.getComputedStyle(cur);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

export function registerAsciiTitleComponent() {
  Alpine.data("asciiTitle", (title: string = "", font: string = "Standard") => ({
    $el: undefined as HTMLElement | undefined,
    asciiArt: "",
    font,
    mediaQuery: null as MediaQueryList | null,
    mediaQueryChangeHandler: null as ((event: MediaQueryListEvent) => void) | null,
    pageReadyHandler: null as ((event: CustomEvent<PageReadyDetail>) => void) | null,
    renderGeneration: 0,
    title,

    destroy() {
      this.renderGeneration += 1;
      if (this.mediaQuery && this.mediaQueryChangeHandler) {
        this.mediaQuery.removeEventListener("change", this.mediaQueryChangeHandler);
      }
      if (this.pageReadyHandler) document.removeEventListener(PAGE_READY_EVENT, this.pageReadyHandler);
      this.mediaQuery = this.mediaQueryChangeHandler = this.pageReadyHandler = null;
    },

    async init() {
      this.mediaQuery = window.matchMedia(MEDIA_QUERY);
      this.mediaQueryChangeHandler = (e) => e.matches && void this.load();
      this.mediaQuery.addEventListener("change", this.mediaQueryChangeHandler);
      this.pageReadyHandler = (e) => {
        if (e.detail.pageType === "post" || e.detail.pageType === "page") {
          if (this.$el) delete this.$el.dataset.asciiReady;
        } else if (!this.asciiArt) {
          void Alpine.nextTick(() => void this.load());
        }
      };
      document.addEventListener(PAGE_READY_EVENT, this.pageReadyHandler);
      await this.load();
    },

    async load() {
      if (!this.title || this.asciiArt || !canLoadAsciiTitle(this.$el)) return;
      const gen = ++this.renderGeneration;
      let selectedFont;
      let figlet;
      try {
        [selectedFont, figlet] = await Promise.all([registerFigletFont(this.font), loadFiglet()]);
      } catch (error) {
        if (gen === this.renderGeneration) {
          logError("Failed to load Figlet font.", error);
          this.asciiArt = this.title;
        }
        return;
      }
      if (gen !== this.renderGeneration) return;

      figlet.text(
        this.title,
        { font: selectedFont, horizontalLayout: "default", verticalLayout: "default" },
        (error, result) => {
          if (gen !== this.renderGeneration) return;
          if (!error && result) {
            const first = !this.asciiArt;
            this.asciiArt = result;
            if (first && this.$el) {
              const el = this.$el;
              el.dataset.asciiReady = "true";
              el.addEventListener("animationend", () => delete el.dataset.asciiReady, { once: true });
            }
            return;
          }
          logError("Failed to render ASCII title.", error);
          this.asciiArt = this.title;
        },
      );
    },
  }));
}
