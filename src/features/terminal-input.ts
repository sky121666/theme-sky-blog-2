import Alpine from "../common/alpine.ts";
import { logError } from "../common/logger.ts";
import { navigateToUrl } from "../common/navigation.ts";
import {
  PAGE_READY_EVENT,
  RUNTIME_STATUS_EVENT,
  type PageReadyDetail,
  type RuntimeStatusDetail,
} from "../common/runtime-events.ts";
import { syncPathWithUrl } from "../common/virtual-fs.ts";
import { getSuggestions } from "./autocomplete.ts";
import { dispatchCommand, getCommandHelp, isListingCommand, type CommandResult } from "./commands.ts";

const READER_TYPES = new Set(["page", "post"]);

export function shouldAutoFocusTerminal(pageType = window.haloData?.pageType) {
  if (pageType && READER_TYPES.has(pageType)) return false;
  return typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 768px) and (pointer: fine)").matches;
}

export function registerTerminalInputComponent() {
  Alpine.data("terminalInput", (currentPath = "~/blog") => ({
    command: "",
    completionState: { candidates: [] as string[], index: 0 },
    currentPath,
    executionId: 0,
    history: [] as string[],
    historyDraft: "",
    historyIndex: -1,
    inputEvents: new AbortController(),
    output: "",
    pageReadyHandler: null as ((event: CustomEvent<PageReadyDetail>) => void) | null,
    runtimeStatusHandler: null as ((event: CustomEvent<RuntimeStatusDetail>) => void) | null,
    showHelp: false,
    toolsOpen: false,
    viewportResizeHandler: null as (() => void) | null,

    closeReaderTools(event: KeyboardEvent) {
      if (
        this.toolsOpen &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        window.matchMedia("(width < 48rem)").matches
      ) {
        event.preventDefault();
        this.toolsOpen = false;
        (this.$refs.toolsToggle as HTMLButtonElement | undefined)?.focus({ preventScroll: true });
      }
    },

    syncKeyboardHeight() {
      const vp = window.visualViewport;
      if (
        vp &&
        vp.scale === 1 &&
        document.activeElement === this.$refs.cmdInput &&
        window.matchMedia("(width < 48rem)").matches
      ) {
        document.body.style.setProperty("--terminal-keyboard-height", `${vp.height}px`);
      } else {
        this.clearKeyboardHeight();
      }
    },

    clearKeyboardHeight() {
      document.body.style.removeProperty("--terminal-keyboard-height");
    },

    autoComplete() {
      const input = this.command;
      if (!input.trim()) return false;
      if (input !== this.completionState.candidates[this.completionState.index]) {
        const candidates = [...new Set(getSuggestions(input, String(this.currentPath)))];
        const exact = candidates.indexOf(input);
        if (exact !== -1) {
          candidates.splice(exact, 1);
          if (candidates.length > 0) candidates.push(input);
        }
        this.completionState = { candidates, index: -1 };
      }
      const index = this.completionState.index + 1;
      const next = this.completionState.candidates[index];
      if (next === undefined) return false;
      this.completionState.index = index;
      this.command = next;
      return true;
    },

    async executeCommand() {
      const raw = this.command.trim();
      if (!raw) return;
      if (this.history[this.history.length - 1] !== raw) this.history.push(raw);
      this.historyDraft = "";
      this.historyIndex = this.history.length;
      const executionId = ++this.executionId;
      const spaceIdx = raw.search(/\s/);
      const cmd = spaceIdx === -1 ? raw : raw.slice(0, spaceIdx);
      const args = spaceIdx === -1 ? "" : raw.slice(spaceIdx).trimStart();

      this.command = "";
      this.completionState = { candidates: [], index: 0 };
      this.showHelp = false;
      this.output = "";

      try {
        if (isListingCommand(cmd)) {
          this.output = "Loading...";
          await Promise.resolve();
          if (executionId !== this.executionId) return;
        }
        const result = await dispatchCommand(cmd, args, String(this.currentPath));
        if (executionId === this.executionId) this.applyResult(result);
      } catch (error) {
        if (executionId !== this.executionId) return;
        logError("Terminal command failed.", error);
        this.output = "Command failed unexpectedly. Please try again.";
      }
    },

    applyResult(result: CommandResult) {
      if (result.navigate) navigateToUrl(result.navigate);
      else if (result.newPath) {
        this.currentPath = result.newPath;
        this.output = "";
      } else if (result.showHelp) this.showHelp = true;
      else this.output = result.output ?? "";
    },

    get helpText() {
      return this.showHelp ? getCommandHelp() : "";
    },

    handleKeydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        this.navigateHistory(event.key === "ArrowDown" ? 1 : -1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        void this.executeCommand();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.executionId += 1;
        this.historyDraft = "";
        this.historyIndex = this.history.length;
        this.completionState.candidates = [];
        this.command = this.output = "";
        this.showHelp = false;
        (this.$refs.cmdInput as HTMLInputElement | undefined)?.blur();
      } else if (
        event.key === "Tab" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        this.autoComplete()
      ) {
        event.preventDefault();
      }
    },

    destroy() {
      this.executionId += 1;
      this.inputEvents.abort();
      if (this.viewportResizeHandler) {
        window.visualViewport?.removeEventListener("resize", this.viewportResizeHandler);
        this.viewportResizeHandler = null;
        this.clearKeyboardHeight();
      }
      if (this.pageReadyHandler) {
        document.removeEventListener(PAGE_READY_EVENT, this.pageReadyHandler);
        this.pageReadyHandler = null;
      }
      if (this.runtimeStatusHandler) {
        document.removeEventListener(RUNTIME_STATUS_EVENT, this.runtimeStatusHandler);
        this.runtimeStatusHandler = null;
      }
    },

    init() {
      this.currentPath = syncPathWithUrl();
      this.viewportResizeHandler = () => this.syncKeyboardHeight();
      window.visualViewport?.addEventListener("resize", this.viewportResizeHandler);

      this.pageReadyHandler = (event) => {
        this.executionId += 1;
        if (this.output === "Loading...") this.output = "";
        this.toolsOpen = false;
        this.currentPath = syncPathWithUrl();
        this.completionState.candidates = [];
        // Closing scrolled help on navigation must leave the command line in view.
        if (this.showHelp) this.$el.scrollTop = 0;
        this.showHelp = false;
        if (READER_TYPES.has(event.detail.pageType)) (this.$refs.cmdInput as HTMLInputElement | undefined)?.blur();
      };
      document.addEventListener(PAGE_READY_EVENT, this.pageReadyHandler);

      this.runtimeStatusHandler = (event) => {
        this.showHelp = false;
        this.output = `[${event.detail.level.toUpperCase()}] ${event.detail.message}`;
      };
      document.addEventListener(RUNTIME_STATUS_EVENT, this.runtimeStatusHandler);

      this.$nextTick(() => {
        const input = this.$refs.cmdInput as HTMLInputElement | undefined;
        if (!input) return;
        // The block cursor only represents a collapsed selection at the end of the line.
        const options = { signal: this.inputEvents.signal };
        let composing = false;
        const syncCaret = (event: Event) => {
          if (event.type === "compositionstart") composing = true;
          if (event.type === "compositionend") composing = false;
          input.toggleAttribute("data-editing", composing || input.selectionStart !== input.value.length);
        };
        for (const type of ["selectionchange", "compositionstart", "compositionend"]) {
          input.addEventListener(type, syncCaret, options);
        }
        // Blur resets native scrolling, but the prompt still displays the end of a long command.
        const alignOnPress = () => {
          if (input.value && document.activeElement !== input && !this.toolsOpen) input.scrollLeft = input.scrollWidth;
        };
        input.addEventListener("pointerdown", alignOnPress, options);
        if (shouldAutoFocusTerminal()) input.focus();
      });
    },

    navigateHistory(direction: number) {
      if (this.history.length === 0) return;
      if (this.historyIndex === this.history.length) {
        if (direction > 0) return;
        this.historyDraft = this.command;
      }
      this.historyIndex = Math.min(this.history.length, Math.max(0, this.historyIndex + direction));
      this.command = this.history[this.historyIndex] ?? this.historyDraft;
    },
  }));
}
