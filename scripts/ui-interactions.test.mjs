import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

let reducedMotion = false;
const environment =
  installDom(`<!doctype html><html><head><script type="module" src="https://blog.example.com/themes/theme-sky-blog-2/assets/main.js?v=1.4.0"></script></head><body>
  <header><pre id="ascii" x-data="asciiTitle('SKY', 'Standard')" x-text="asciiArt"></pre></header>
  <span id="tw" x-data="typewriter('ls', 10)" x-text="display"></span>
  <button id="search-btn" data-terminal-action="search">Search</button>
  <button id="copy-btn" data-terminal-action="copy-link">Copy</button>
  <button id="back-btn" data-terminal-action="source-back" data-home-url="/">Back</button>
  <search-modal id="modal" tabindex="-1"></search-modal>
  <main id="main">
    <div id="list" x-data="fileListNav">
      <li class="home-file-row" data-nav-item data-post-record data-post-permalink="/posts/a" :class="{ 'is-selected': isSelected($el) }">
        <a id="first" class="home-file-title" href="/posts/a"><span>First</span></a>
      </li>
      <li class="home-file-row" data-nav-item :class="{ 'is-selected': isSelected($el) }">
        <a id="second" class="home-file-title" href="/posts/b"><span>Second</span></a>
      </li>
    </div>
    <input id="outside" />
  </main>
</body></html>`);

window.matchMedia = (q) => ({
  addEventListener() {},
  matches: q.includes("prefers-reduced-motion") ? reducedMotion : true,
  media: q,
  removeEventListener() {},
});

const standardFlf = readFileSync(new URL("../node_modules/figlet/fonts/Standard.flf", import.meta.url), "utf8");
globalThis.fetch = async () => new Response(standardFlf, { status: 200 });

const Alpine = (await import("../src/common/alpine.ts")).default;
const { getFigletFontUrl, normalizeFigletFont, registerFigletFont } = await import("../src/common/figlet-fonts.ts");
const { isInteractiveEventTarget, shouldIgnoreGlobalKeyboardEvent } = await import("../src/common/keyboard.ts");
const { logError, logWarn } = await import("../src/common/logger.ts");
const { NAVIGATION_COMPLETE_EVENT, NAVIGATION_FULL_RELOAD_EVENT, NAVIGATION_START_EVENT } =
  await import("../src/common/navigation.ts");
const { RUNTIME_STATUS_EVENT, dispatchPageReady } = await import("../src/common/runtime-events.ts");
const { initUiActions } = await import("../src/common/ui-actions.ts");
const { setCopyButtonState } = await import("../src/features/code-blocks.ts");
const { canLoadAsciiTitle, registerAsciiTitleComponent } = await import("../src/features/ascii-title.ts");
const { initContinuity, resetContinuityForTests } = await import("../src/features/continuity.ts");
const { registerFileListNavComponent } = await import("../src/features/file-list-nav.ts");
const { registerTypewriterComponent } = await import("../src/features/typewriter.ts");

registerAsciiTitleComponent();
registerTypewriterComponent();
registerFileListNavComponent();
initContinuity();
initUiActions();
Alpine.start();

test.after(async () => {
  resetContinuityForTests();
  Alpine.destroyTree(document.body);
  Alpine.stopObservingMutations();
  await new Promise((r) => window.setTimeout(r, 0));
  environment.restore();
});

test("ascii-title, figlet-fonts, typewriter, and logger utilities operate cleanly", async (t) => {
  assert.equal(normalizeFigletFont("UnknownFont"), "Standard");
  assert.equal(
    getFigletFontUrl("Standard"),
    "https://blog.example.com/themes/theme-sky-blog-2/assets/fonts/Standard.flf?v=1.4.0",
  );
  assert.equal(await registerFigletFont("Standard"), "Standard");

  // Subpath + hashed asset filename, stylesheet fallback, and no-asset fallback
  const origScript = document.head.querySelector("script[src]");
  origScript.setAttribute("src", "https://blog.example.com/sub/themes/theme-sky-blog-2/assets/app.9f8e7d.js?v=1.5.0");
  assert.equal(
    getFigletFontUrl("Slant"),
    "https://blog.example.com/sub/themes/theme-sky-blog-2/assets/fonts/Slant.flf?v=1.5.0",
  );
  origScript.remove();
  const cssLink = Object.assign(document.createElement("link"), {
    href: "https://blog.example.com/sub/themes/theme-sky-blog-2/assets/main.css?v=1.5.0",
    rel: "stylesheet",
  });
  document.head.append(cssLink);
  assert.equal(
    getFigletFontUrl("Slant"),
    "https://blog.example.com/sub/themes/theme-sky-blog-2/assets/fonts/Slant.flf?v=1.5.0",
  );
  cssLink.remove();
  assert.equal(getFigletFontUrl("Slant"), "https://blog.example.com/assets/fonts/Slant.flf");
  document.head.append(origScript);
  const ascii = document.getElementById("ascii");
  assert.equal(canLoadAsciiTitle(ascii), true);
  ascii.setAttribute("aria-hidden", "true");
  assert.equal(canLoadAsciiTitle(ascii), true);
  ascii.removeAttribute("aria-hidden");
  ascii.hidden = true;
  assert.equal(canLoadAsciiTitle(ascii), false);
  ascii.hidden = false;
  assert.equal(canLoadAsciiTitle(null), false);
  await t.waitFor(() => assert.ok(ascii.textContent.length > 5));
  dispatchPageReady({ pageType: "post" });
  dispatchPageReady({ pageType: "index" });

  // Font fetch failure fallback branch
  globalThis.fetch = async () => new Response("missing", { status: 404 });
  await assert.rejects(registerFigletFont("Slant"), /HTTP 404/);
  const failAscii = document.createElement("pre");
  failAscii.setAttribute("x-data", "asciiTitle('FALLBACK', 'Slant')");
  document.body.append(failAscii);
  Alpine.initTree(failAscii);
  await t.waitFor(() => assert.equal(Alpine.$data(failAscii).asciiArt, "FALLBACK"));

  const tw = document.getElementById("tw");
  await t.waitFor(() => assert.equal(tw.textContent, "ls"));

  // C19: typewriter preserves Unicode surrogate pairs (emoji) without lone surrogates on intermediate ticks
  const emojiTw = document.createElement("span");
  emojiTw.setAttribute("x-data", "typewriter('🚀ok', 5)");
  emojiTw.setAttribute("x-text", "display");
  document.body.append(emojiTw);
  const snapshots = [];
  const obs = new MutationObserver(() => snapshots.push(emojiTw.textContent));
  obs.observe(emojiTw, { characterData: true, childList: true, subtree: true });
  Alpine.initTree(emojiTw);
  await t.waitFor(() => assert.equal(emojiTw.textContent, "🚀ok"));
  obs.disconnect();
  assert.ok(snapshots.length >= 2, "should capture intermediate typewriter ticks");
  for (const snap of [...snapshots, emojiTw.textContent]) {
    assert.equal(snap.isWellFormed(), true, `lone surrogate detected in "${snap}"`);
  }

  document.documentElement.setAttribute("data-debug", "");
  const logs = [];
  t.mock.method(console, "log", (...a) => logs.push(a));
  t.mock.method(console, "warn", (...a) => logs.push(a));
  t.mock.method(console, "error", (...a) => logs.push(a));
  logWarn("w");
  logError("e");
  assert.equal(logs.length, 2);
  document.documentElement.removeAttribute("data-debug");
});

test("file-list keyboard navigation, FLIP continuity, and returned-row highlight", async () => {
  const firstRow = document.querySelector("#list li");
  const firstLink = document.getElementById("first");
  assert.equal(firstRow.classList.contains("is-selected"), true);

  window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
  await Promise.resolve();
  assert.equal(document.activeElement, document.getElementById("second"));

  const outside = document.getElementById("outside");
  let sawInteractive = false;
  outside.addEventListener(
    "keydown",
    (ev) => {
      sawInteractive = isInteractiveEventTarget(ev) && shouldIgnoreGlobalKeyboardEvent(ev);
    },
    { once: true },
  );
  outside.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "j" }));
  assert.equal(sawInteractive, true);

  // Exercise ArrowUp wrap + reducedMotion typewriter branch with real assertions
  window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowUp" }));
  await Promise.resolve();
  assert.equal(document.activeElement, firstLink);
  window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowUp" }));
  await Promise.resolve();
  assert.equal(document.activeElement, document.getElementById("second"));

  reducedMotion = true;
  const rmTw = document.createElement("span");
  rmTw.setAttribute("x-data", "typewriter('fast', 50)");
  rmTw.setAttribute("x-text", "display");
  document.body.append(rmTw);
  Alpine.initTree(rmTw);
  await Alpine.nextTick();
  assert.equal(rmTw.textContent, "fast");
  reducedMotion = false;

  // Forward FLIP + cancellation + back return flash
  const span = firstLink.querySelector("span");
  span.getBoundingClientRect = () => ({ left: 20, top: 200, width: 100, height: 18 });
  window.haloData = { pageType: "index" };
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_START_EVENT, {
      detail: {
        focus: false,
        fromEntryKey: "1",
        history: false,
        targetEntryKey: "2",
        targetUrl: "https://blog.example.com/posts/a",
        triggerElement: firstLink,
      },
    }),
  );

  const main = document.getElementById("main");
  const listBackup = document.getElementById("list");
  listBackup.remove();
  main.innerHTML = '<article><h1 class="reader-title">First</h1></article>';
  const readerTitle = main.querySelector(".reader-title");
  readerTitle.getBoundingClientRect = () => ({ left: 20, top: 60, width: 240, height: 36 });
  let keyframes = null;
  readerTitle.animate = (kf) => ((keyframes = kf), { cancel() {}, oncancel: null, onfinish: null });

  window.haloData = { currentPost: { permalink: "/posts/a" }, pageType: "post" };
  dispatchPageReady({ pageType: "post" });
  await Alpine.nextTick();
  assert.ok(keyframes);

  // Back direction flashes data-returned-post
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_START_EVENT, {
      detail: {
        focus: false,
        fromEntryKey: "2",
        history: true,
        targetEntryKey: "1",
        targetUrl: "https://blog.example.com/",
      },
    }),
  );
  main.replaceChildren(listBackup);
  window.haloData = { pageType: "index" };
  dispatchPageReady({ pageType: "index" });
  assert.equal(main.dataset.navDirection, "back");
  assert.equal(firstRow.dataset.returnedPost, "true");
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_FULL_RELOAD_EVENT, { detail: { targetUrl: "https://blog.example.com/login" } }),
  );
});

test("ui-actions handle SearchWidget focus & style, source-back depth, and copy-link", async () => {
  const modal = document.getElementById("modal");
  const shadow = modal.attachShadow({ mode: "open" });
  shadow.innerHTML = '<div class="modal__wrapper" style="display:none"></div>';
  const wrapper = shadow.querySelector(".modal__wrapper");
  const searchBtn = document.getElementById("search-btn");

  window.SearchWidget = {
    open() {
      const form = document.createElement("search-form");
      form.attachShadow({ mode: "open" });
      wrapper.replaceChildren(form);
      wrapper.style.display = "flex";
      modal.focus();
    },
  };
  searchBtn.focus();
  searchBtn.click();
  assert.ok(wrapper.querySelector("search-form").shadowRoot.querySelector("style[data-theme-search-selected]"));
  wrapper.style.display = "none";
  window.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Escape" }));
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(document.activeElement, searchBtn);

  let copied = "";
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (v) => (copied = v) },
  });
  window.haloData = { currentPost: { permalink: "/posts/a" }, pageType: "post" };
  const copyBtn = document.getElementById("copy-btn");
  copyBtn.click();
  await Promise.resolve();
  assert.equal(copied, "https://blog.example.com/posts/a");
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: undefined });
  copyBtn.click();
  await Promise.resolve();
  assert.equal(copyBtn.dataset.copyState, "failed");
  setCopyButtonState(copyBtn, "idle");

  window.history.replaceState({}, "", "/archives");
  window.history.pushState(
    { themePreviousUrl: "https://blog.example.com/archives", themeSourceHistoryDepth: 1 },
    "",
    "/posts/a",
  );
  window.history.pushState(
    { themePreviousUrl: "https://blog.example.com/archives", themeSourceHistoryDepth: 2 },
    "",
    "/posts/a#sec",
  );
  const popped = new Promise((r) => window.addEventListener("popstate", r, { once: true }));
  document.getElementById("back-btn").click();
  await popped;
  assert.equal(window.location.pathname, "/archives");

  // C13: depth >= history.length navigates directly to source.href instead of stepping back 1 hash
  window.history.pushState(
    { themePreviousUrl: "https://blog.example.com/tags", themeSourceHistoryDepth: window.history.length + 5 },
    "",
    "/posts/a#deep",
  );
  const deepNav = new Promise((r) => document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, r, { once: true }));
  document.getElementById("back-btn").click();
  assert.equal((await deepNav).detail.targetUrl, "https://blog.example.com/tags");

  // C13: SearchWidget focus restoration cancels immediately when navigation starts
  const other = copyBtn;
  searchBtn.focus();
  searchBtn.click();
  other.focus();
  wrapper.style.display = "none";
  document.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { targetUrl: "/posts/b" } }));
  document.dispatchEvent(new CustomEvent(NAVIGATION_COMPLETE_EVENT, { detail: { targetUrl: "/posts/b" } }));
  window.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Escape" }));
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(document.activeElement, other);

  // Async search-form mount: observer injects style once then disconnects; navigation also cleans up pending observer
  wrapper.replaceChildren();
  window.SearchWidget = {
    open() {
      wrapper.style.display = "flex";
    },
  };
  searchBtn.click();
  const asyncForm = document.createElement("search-form");
  asyncForm.attachShadow({ mode: "open" });
  wrapper.append(asyncForm);
  await Promise.resolve();
  assert.ok(asyncForm.shadowRoot.querySelector("style[data-theme-search-selected]"));
  // Removing and re-appending after disconnect should not re-inject until SearchWidget opens again
  const secondForm = document.createElement("search-form");
  secondForm.attachShadow({ mode: "open" });
  wrapper.replaceChildren(secondForm);
  await Promise.resolve();
  assert.equal(secondForm.shadowRoot.querySelector("style[data-theme-search-selected]"), null);
  // Pending observer cancels cleanly on navigation start
  wrapper.replaceChildren();
  searchBtn.click();
  document.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { targetUrl: "/posts/c" } }));
  document.dispatchEvent(new CustomEvent(NAVIGATION_COMPLETE_EVENT, { detail: { targetUrl: "/posts/c" } }));

  // C15: fileListNav Enter passes through download and target="_blank" without preventDefault
  const first = document.getElementById("first");
  first.setAttribute("download", "a.txt");
  first.focus();
  const dlEv = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" });
  window.dispatchEvent(dlEv);
  assert.equal(dlEv.defaultPrevented, false);
  first.removeAttribute("download");
  first.setAttribute("target", "_blank");
  const blankEv = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" });
  window.dispatchEvent(blankEv);
  assert.equal(blankEv.defaultPrevented, false);
  first.removeAttribute("target");

  // Unsafe link enter triggers runtime error status
  firstLinkSetUnsafe: {
    first.setAttribute("href", "javascript:void(0)");
    const status = new Promise((r) => document.addEventListener(RUNTIME_STATUS_EVENT, r, { once: true }));
    first.focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    assert.equal((await status).detail.level, "error");
    break firstLinkSetUnsafe;
  }
});

test("continuity covers edge guards, anchor rows, async delay cutoff, return timer, and fallback links", async (t) => {
  const main = document.getElementById("main");
  const startNav = (detail) => document.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail }));

  // Malformed targetUrl & missing candidate row & zero-size rect & mismatched pathname
  window.haloData = { pageType: "index" };
  main.innerHTML = "";
  startNav({ focus: false, fromEntryKey: "1", history: false, targetEntryKey: "2", targetUrl: "http://[" });
  dispatchPageReady({ pageType: "post" });

  // Direct a.home-file-row without <span> (falls back to .home-file-title / candidate) + mismatched pathname
  main.innerHTML =
    '<a id="row-a" class="home-file-row is-selected" href="/posts/one"><div class="home-file-title">One</div></a>';
  const rowA = document.getElementById("row-a");
  startNav({
    focus: false,
    fromEntryKey: "1",
    history: false,
    targetEntryKey: "2",
    targetUrl: "https://blog.example.com/posts/other",
  });
  rowA.querySelector(".home-file-title").getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  startNav({
    focus: false,
    fromEntryKey: "1",
    history: false,
    targetEntryKey: "2",
    targetUrl: "https://blog.example.com/posts/one",
  });

  // Valid rect via is-selected fallback, then tiny delta skipped, then stale replacedAt > 120ms skipped
  rowA.querySelector(".home-file-title").getBoundingClientRect = () => ({ left: 10, top: 60, width: 120, height: 24 });
  startNav({
    focus: false,
    fromEntryKey: "1",
    history: false,
    targetEntryKey: "2",
    targetUrl: "https://blog.example.com/posts/one",
  });
  main.innerHTML = '<h1 class="reader-title">One</h1>';
  const titleEl = main.querySelector(".reader-title");
  titleEl.getBoundingClientRect = () => ({ left: 10, top: 61, width: 120, height: 24 });
  let animated = false;
  titleEl.animate = () => ((animated = true), { cancel() {}, oncancel: null, onfinish: null });
  window.haloData = { currentPage: { permalink: "/posts/one" }, pageType: "page" };
  dispatchPageReady({ pageType: "page" });
  await Alpine.nextTick();
  assert.equal(animated, false);

  // Exceeding MAX_ASYNC_FLIP_DELAY_MS skips animation
  let perfNow = 1000;
  t.mock.method(window.performance, "now", () => perfNow);
  main.innerHTML = '<a class="home-file-row is-selected" href="/posts/two">Two</a>';
  main.querySelector("a").getBoundingClientRect = () => ({ left: 10, top: 200, width: 100, height: 18 });
  window.haloData = { pageType: "index" };
  startNav({
    focus: false,
    fromEntryKey: "1",
    history: false,
    targetEntryKey: "2",
    targetUrl: "https://blog.example.com/posts/two",
  });
  document.dispatchEvent(new CustomEvent("theme:navigation-success", { detail: {} }));
  perfNow = 1500;
  main.innerHTML = '<h1 class="reader-title">Two</h1>';
  const t2 = main.querySelector(".reader-title");
  t2.getBoundingClientRect = () => ({ left: 10, top: 40, width: 200, height: 36 });
  t2.animate = () => ((animated = true), { cancel() {}, oncancel: null, onfinish: null });
  window.haloData = { pageType: "post" };
  dispatchPageReady({ pageType: "post" });
  await Alpine.nextTick();
  assert.equal(animated, false);

  // Back from page -> list with malformed data-post-permalink, falling back to plain a[href] + timer auto-clear
  const origSetTimeout = window.setTimeout;
  let flashCb = null;
  t.mock.method(window, "setTimeout", (fn, ms) => (ms === 650 ? ((flashCb = fn), 999) : origSetTimeout(fn, ms)));
  t.mock.method(window, "clearTimeout", () => {});
  window.haloData = { currentPage: { permalink: "/about" }, pageType: "page" };
  startNav({
    focus: false,
    fromEntryKey: "2",
    history: false,
    targetEntryKey: "3",
    targetUrl: "https://blog.example.com/",
  });
  main.innerHTML =
    '<ul><li class="home-file-row" data-post-record data-post-permalink="http://[bad"><a href="http://[bad">x</a></li><li id="match-row" class="home-file-row"><a href="/about">About</a></li></ul>';
  window.haloData = { pageType: "index" };
  dispatchPageReady({ pageType: "index" });
  const matchRow = document.getElementById("match-row");
  assert.equal(matchRow.dataset.returnedPost, "true");
  flashCb?.();
  assert.equal(matchRow.dataset.returnedPost, undefined);

  // Direct-entry returnToSource fallback to homeUrl & missing SearchWidget warning
  window.history.replaceState({}, "", "/standalone");
  const homeNav = new Promise((r) => document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, r, { once: true }));
  document.getElementById("back-btn").click();
  assert.equal((await homeNav).detail.targetUrl, "https://blog.example.com/");
  delete window.SearchWidget;
  document.getElementById("search-btn").click();
});
