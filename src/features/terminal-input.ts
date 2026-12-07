import Alpine from "../common/alpine";
import { logError } from "../common/logger";
import { navigateToUrl } from "../common/navigation";
import {
  PAGE_READY_EVENT,
  RUNTIME_STATUS_EVENT,
  type PageReadyDetail,
  type RuntimeStatusDetail,
} from "../common/runtime-events";
import { syncPathWithUrl } from "../common/virtual-fs";
import { getSuggestions } from "./autocomplete";
import { dispatchCommand, getCommandHelp, isListingCommand, type CommandResult } from "./commands";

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
    historyIndex: -1,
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
        event.preventDefault();
        this.navigateHistory(event.key === "ArrowDown" ? 1 : -1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        void this.executeCommand();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.executionId += 1;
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
        if (shouldAutoFocusTerminal()) (this.$refs.cmdInput as HTMLInputElement | undefined)?.focus();
      });
    },

    navigateHistory(direction: number) {
      if (this.history.length === 0) return;
      this.historyIndex = Math.max(0, this.historyIndex + direction);
      if (this.historyIndex >= this.history.length) {
        this.historyIndex = this.history.length;
        this.command = "";
      } else {
        this.command = this.history[this.historyIndex];
      }
    },
  }));
}
