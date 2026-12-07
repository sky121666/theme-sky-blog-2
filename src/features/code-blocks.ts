const COPY_RESET_MS = 1800;
const LANGUAGE_CLASS_PATTERN = /(?:^|\s)(?:language|lang)-([a-z0-9_+#.-]+)/i;
const LANGUAGE_FILENAMES: Readonly<Record<string, string>> = Object.fromEntries(
  "bash,sh,shell,zsh:code.sh|c:main.c|cjs:script.cjs|console:session.sh|cpp,c++:main.cpp|css:style.css|diff:changes.diff|docker,dockerfile:Dockerfile|go,golang:main.go|html:markup.html|ini:config.ini|java:Main.java|javascript,js:script.js|json:data.json|jsonc:data.jsonc|jsx:component.jsx|kotlin,kt:Main.kt|lua:script.lua|markdown,md:notes.md|mjs:script.mjs|php:index.php|plaintext,text,txt:notes.txt|py,python:script.py|rb,ruby:script.rb|rs,rust:main.rs|scss:style.scss|sql:query.sql|svg:graphic.svg|swift:main.swift|toml:config.toml|ts,typescript:snippet.ts|tsx:component.tsx|vue:App.vue|xml:document.xml|yaml,yml:config.yaml"
    .split("|")
    .flatMap((pair) => {
      const [keys, file] = pair.split(":");
      return keys.split(",").map((k) => [k, file] as const);
    }),
);

const copyResetTimers = new WeakMap<HTMLElement, number>();

function extractLanguageToken(el: Element | null): string {
  if (!el) return "";
  const direct = (el.getAttribute("data-language") || el.getAttribute("lang"))?.trim();
  return (direct || (el.getAttribute("class") ?? "").match(LANGUAGE_CLASS_PATTERN)?.[1] || "").toLowerCase();
}

export function resolveCodeBlockHeader(pre: HTMLElement): string {
  const code = pre.querySelector("code");
  const filename = pre.getAttribute("data-filename")?.trim() || code?.getAttribute("data-filename")?.trim();
  if (filename) return `$ cat ${filename}`;
  const lang = extractLanguageToken(code) || extractLanguageToken(pre);
  if (!lang) return "$ cat code";
  if (Object.hasOwn(LANGUAGE_FILENAMES, lang)) return `$ cat ${LANGUAGE_FILENAMES[lang]}`;
  const ext = lang.replace(/[^a-z0-9_+#.-]/gi, "");
  return ext ? `$ cat code.${ext}` : "$ cat code";
}

export function setCopyButtonState(button: HTMLElement, state: "copied" | "failed" | "idle") {
  const timer = copyResetTimers.get(button);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    copyResetTimers.delete(button);
  }
  button.dataset.copyState = state;
  if (state !== "idle") {
    copyResetTimers.set(
      button,
      window.setTimeout(() => (copyResetTimers.delete(button), (button.dataset.copyState = "idle")), COPY_RESET_MS),
    );
  }
}

function extractCodeText(pre: HTMLElement): string {
  const code = pre.querySelector("code");
  if (code) return code.textContent ?? "";
  const clone = pre.cloneNode(true) as HTMLElement;
  clone.querySelector(".terminal-code-bar")?.remove();
  return clone.textContent ?? "";
}

export function initCodeBlocks(root: ParentNode = document) {
  for (const pre of root.querySelectorAll<HTMLElement>(".terminal-content pre")) {
    if (pre.dataset.codeEnhanced === "true" || pre.closest("shiki-code")) continue;
    pre.dataset.codeEnhanced = "true";

    const bar = Object.assign(document.createElement("div"), { className: "terminal-code-bar" });
    const label = Object.assign(document.createElement("span"), {
      className: "terminal-code-label",
      textContent: resolveCodeBlockHeader(pre),
    });
    const btn = Object.assign(document.createElement("button"), { type: "button", className: "terminal-code-copy" });
    btn.dataset.copyState = "idle";
    btn.setAttribute("aria-label", "Copy code block");

    const stack = Object.assign(document.createElement("span"), { className: "terminal-copy-stack" });
    stack.setAttribute("aria-hidden", "true");
    for (const [cls, txt] of [
      ["terminal-copy-idle", "[COPY]"],
      ["terminal-copy-done", "[COPIED]"],
      ["terminal-copy-failed", "[FAILED]"],
    ]) {
      stack.append(Object.assign(document.createElement("span"), { className: cls, textContent: txt }));
    }
    btn.append(stack);
    btn.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
        await navigator.clipboard.writeText(extractCodeText(pre));
        setCopyButtonState(btn, "copied");
      } catch {
        setCopyButtonState(btn, "failed");
      }
    });
    bar.append(label, btn);
    pre.prepend(bar);
  }
}
