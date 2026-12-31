import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

const postTpl = readFileSync(new URL("../templates/post.html", import.meta.url), "utf8");
const tocMarkup = postTpl.match(/<details\b[\s\S]*?<\/details>/)[0];
const baseUrl = "https://blog.example.com/article?preview-theme=sky";

const environment = installDom(
  `<main id="main" tabindex="0">
    <div id="viewer" x-data="postViewer">
      <span id="progress" x-text="readingProgress"></span>
      ${tocMarkup}
      <article class="terminal-content">
        <h2 id="章节 #2%">Heading</h2>
        <pre data-language="ts"><code>const x = 1;</code></pre>
        <shiki-code><pre><code>ignored</code></pre></shiki-code>
        <ul data-type="taskList">
          <li id="native-task" data-type="taskItem"><label role="checkbox"><input type="checkbox" checked />Done</label></li>
          <li id="custom-task" data-type="taskItem" data-checked="false"><label>Custom</label></li>
        </ul>
      </article>
    </div>
    <script id="halo-page-data" type="application/json">{"pageType":"post","currentPost":{"permalink":"/article"}}</script>
  </main>`,
  baseUrl,
);

const Alpine = (await import("../src/common/alpine.ts")).default;
const { NAVIGATION_COMPLETE_EVENT, NAVIGATION_START_EVENT, NAVIGATION_SUCCESS_EVENT, navigateToUrl } =
  await import("../src/common/navigation.ts");
const { bootstrapRuntime } = await import("../src/common/runtime.ts");
const { initTaskListInteraction } = await import("../src/common/task-list.ts");
const {
  copyArticleLink,
  formatArticleToc,
  getArticleToc,
  scrollMainToBottom,
  scrollMainToTop,
  scrollToArticleHeading,
} = await import("../src/features/article-tools.ts");
const { initCodeBlocks, resolveCodeBlockHeader, setCopyButtonState } = await import("../src/features/code-blocks.ts");
const { dispatchCommand } = await import("../src/features/commands.ts");
const { registerPostViewerComponent } = await import("../src/features/post-viewer.ts");

registerPostViewerComponent();
bootstrapRuntime();
await Promise.resolve();

test.after(() => {
  Alpine.destroyTree(document.body);
  Alpine.stopObservingMutations();
  environment.restore();
});

test("TOC deduplicates duplicate author IDs (C4), updates on DOM mutations, and cancels in-flight visits", async (t) => {
  const content = document.querySelector(".terminal-content");
  const dup1 = Object.assign(document.createElement("h2"), { id: "intro", textContent: "Intro A" });
  const dup2 = Object.assign(document.createElement("h2"), { id: "intro", textContent: "Intro B" });
  content.prepend(dup1, dup2);
  await new Promise((r) => window.requestAnimationFrame(r));

  const items = getArticleToc(content);
  assert.equal(dup1.id, "intro");
  assert.equal(dup2.id, "intro-2");
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.match(formatArticleToc(items), /01\. Intro A\n02\. Intro B/);

  // TOC click cancels an in-flight partial navigation cleanly
  let abortedSignal;
  t.mock.method(globalThis, "fetch", (_u, opts) => {
    abortedSignal = opts.signal;
    return new Promise(() => {});
  });
  navigateToUrl("/slow");
  await t.waitFor(() => assert.ok(abortedSignal));
  document.querySelector("details.reader-toc nav li a").click();
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(abortedSignal.aborted, true);
  assert.equal(window.location.href, `${baseUrl}#intro`);
  dup1.remove();
  dup2.remove();
});

test("binary-search scroll-spy, reading progress, and post keyboard shortcuts work accurately", async (t) => {
  const main = document.getElementById("main");
  const viewer = Alpine.$data(document.getElementById("viewer"));
  const content = document.querySelector(".terminal-content");
  const existingH2 = document.getElementById("章节 #2%");
  existingH2.getBoundingClientRect = () => ({ top: 320 });
  const hA = Object.assign(document.createElement("h2"), { textContent: "Alpha" });
  const hB = Object.assign(document.createElement("h3"), { textContent: "Beta" });
  content.prepend(hA, hB);
  await new Promise((r) => window.requestAnimationFrame(r));

  main.getBoundingClientRect = () => ({ top: 0 });
  Object.defineProperty(main, "clientHeight", { configurable: true, value: 500 });
  Object.defineProperty(main, "scrollHeight", { configurable: true, value: 1500 });
  content.getBoundingClientRect = () => ({ top: 0, bottom: 1000, height: 1000 });
  hA.getBoundingClientRect = () => ({ top: -50 });
  hB.getBoundingClientRect = () => ({ top: 40 });

  main.dispatchEvent(new Event("scroll"));
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(viewer.readingProgress, 50);
  assert.equal(viewer.activeHeadingId, hB.id);

  // Hash-override at scroll limit + offscreen bottom hash ignored when scrolled back to top (Bug #5)
  window.location.hash = `#${encodeURIComponent("章节 #2%")}`;
  main.scrollTop = 1000;
  viewer.syncActiveHeading(0, 500, main);
  assert.equal(viewer.activeHeadingId, "章节 #2%");
  existingH2.getBoundingClientRect = () => ({ top: 900 });
  main.scrollTop = 0;
  viewer.syncActiveHeading(0, 500, main);
  assert.equal(viewer.activeHeadingId, hB.id);
  existingH2.getBoundingClientRect = () => ({ top: 320 });
  window.location.hash = "";

  const scrolls = [];
  main.scrollBy = (o) => scrolls.push(["by", o.top]);
  main.scrollTo = (o) => scrolls.push(["to", o.top]);
  for (const [key, shiftKey] of [
    ["j", false],
    ["k", false],
    ["PageDown", false],
    ["PageUp", false],
    [" ", false],
    [" ", true],
    ["Home", false],
    ["End", false],
  ]) {
    window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, shiftKey }));
  }
  assert.deepEqual(scrolls, [
    ["by", 100],
    ["by", -100],
    ["by", 400],
    ["by", -400],
    ["by", 400],
    ["by", -400],
    ["to", 0],
    ["to", 1500],
  ]);

  // Shift+Arrow / Shift+Home / Shift+End must not be intercepted (preserve text selection)
  const beforeShiftCount = scrolls.length;
  for (const key of ["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"]) {
    const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, shiftKey: true });
    window.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false, `Shift+${key} should not be prevented`);
  }
  assert.equal(scrolls.length, beforeShiftCount);

  // Navigation start suspends listener, complete restores it
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_START_EVENT, {
      detail: { focus: false, fromEntryKey: "a", history: false, targetEntryKey: "b", targetUrl: baseUrl },
    }),
  );
  const duringLoad = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "j" });
  window.dispatchEvent(duringLoad);
  assert.equal(duringLoad.defaultPrevented, false);
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_COMPLETE_EVENT, {
      detail: { focus: false, fromEntryKey: "a", history: false, targetEntryKey: "b", targetUrl: baseUrl },
    }),
  );

  const beforeJumpScrolls = scrolls.length;
  scrollMainToTop();
  scrollMainToBottom();
  assert.deepEqual(scrolls.slice(beforeJumpScrolls), [
    ["to", 0],
    ["to", 1500],
  ]);
  assert.equal(scrollToArticleHeading(99), "jump: heading 99 not found");
  assert.equal(scrollToArticleHeading(1), null);

  const origClipboard = Object.getOwnPropertyDescriptor(window.navigator, "clipboard");
  t.after(() => {
    if (origClipboard) Object.defineProperty(window.navigator, "clipboard", origClipboard);
    else delete window.navigator.clipboard;
  });
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: undefined });
  assert.equal(await copyArticleLink(), "Copy unavailable. Link: https://blog.example.com/article");
  let writtenLink = "";
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (value) => (writtenLink = value) },
  });
  assert.equal(await copyArticleLink(), "Copied current article link.");
  assert.equal(writtenLink, "https://blog.example.com/article");
  assert.match((await dispatchCommand("toc", "", "~/blog")).output, /Alpha/);
});

test("code-blocks wrap raw pre idempotently, skip shiki-code, and task-list toggles states", async () => {
  initCodeBlocks();
  const pre = document.querySelector(".terminal-content > pre");
  const shikiPre = document.querySelector("shiki-code pre");
  assert.equal(pre.querySelectorAll(".terminal-code-bar").length, 1);
  assert.equal(pre.querySelector(".terminal-code-label").textContent, "$ cat snippet.ts");
  assert.equal(shikiPre.querySelector(".terminal-code-bar"), null);

  const customPre = document.createElement("pre");
  customPre.setAttribute("data-filename", "demo.rs");
  assert.equal(resolveCodeBlockHeader(customPre), "$ cat demo.rs");

  const barePre = Object.assign(document.createElement("pre"), {
    className: "language-zig",
    textContent: "const z = 2;",
  });
  document.querySelector(".terminal-content").append(barePre);
  initCodeBlocks();
  assert.equal(barePre.querySelector(".terminal-code-label").textContent, "$ cat code.zig");
  let bareCopied = "";
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (v) => (bareCopied = v) },
  });
  barePre.querySelector(".terminal-code-copy").click();
  await Promise.resolve();
  assert.equal(bareCopied, "const z = 2;");
  setCopyButtonState(barePre.querySelector(".terminal-code-copy"), "idle");

  let copied = "";
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (v) => (copied = v) },
  });
  const copyBtn = pre.querySelector(".terminal-code-copy");
  copyBtn.click();
  await Promise.resolve();
  assert.equal(copied, "const x = 1;");
  assert.equal(copyBtn.dataset.copyState, "copied");
  setCopyButtonState(copyBtn, "idle");
  assert.equal(copyBtn.dataset.copyState, "idle");

  initTaskListInteraction();
  const nativeTask = document.getElementById("native-task");
  assert.equal(nativeTask.getAttribute("data-checked"), "true");
  assert.equal(nativeTask.querySelector("label").hasAttribute("role"), false);
  const customTask = document.getElementById("custom-task");
  const customLabel = customTask.querySelector("label");
  customLabel.click();
  assert.equal(customTask.getAttribute("data-checked"), "true");
  customLabel.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: " " }));
  assert.equal(customTask.getAttribute("data-checked"), "false");
});

test("returning from a post restores the focused list link without removing it from tab order", async () => {
  // Let previously queued hash navigations finish before simulating the return.
  const nextFrame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
  await nextFrame();
  const main = document.getElementById("main");
  const row = document.createElement("li");
  row.dataset.postRecord = "";
  const link = Object.assign(document.createElement("a"), { href: "/posts/second", textContent: "Second" });
  row.append(link);
  main.append(row);
  link.focus();
  const leave = { focus: true, fromEntryKey: "list", targetEntryKey: "post", targetUrl: link.href, history: false };
  document.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: leave }));
  const replacement = row.cloneNode(true);
  row.replaceWith(replacement);
  const back = {
    focus: true,
    fromEntryKey: "post",
    targetEntryKey: "list",
    targetUrl: baseUrl,
    history: true,
    pageData: { pageType: "archives" },
  };
  document.dispatchEvent(new CustomEvent(NAVIGATION_SUCCESS_EVENT, { detail: back }));
  await nextFrame();
  assert.equal(document.activeElement, replacement.firstElementChild);
  assert.equal(document.activeElement.tabIndex, 0);

  replacement.remove();
  document.dispatchEvent(new CustomEvent(NAVIGATION_SUCCESS_EVENT, { detail: back }));
  await nextFrame();
  assert.equal(document.activeElement, main);
});
