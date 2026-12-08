import assert from "node:assert/strict";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

const environment = installDom(`<!doctype html><html lang="zh-CN"><body>
  <div id="terminal" x-data="terminalInput" data-reader-tools="collapsed">
    <button id="toggle" x-ref="toolsToggle" @click="toolsOpen = !toolsOpen">Tools</button>
    <input id="cmd" x-ref="cmdInput" x-model="command" @keydown="handleKeydown($event)" @keydown.escape="closeReaderTools($event)" @focus="syncKeyboardHeight()" @blur="clearKeyboardHeight()" />
    <pre id="help" x-show="showHelp" x-text="helpText"></pre>
  </div>
</body></html>`);

const Alpine = (await import("../src/common/alpine.ts")).default;
const { syncHaloDataFromDocument } = await import("../src/common/page-data.ts");
const { RUNTIME_STATUS_EVENT, dispatchPageReady } = await import("../src/common/runtime-events.ts");
const {
  getCurrentIndexPageContent,
  getCurrentUser,
  getDirectoryContent,
  getParentPath,
  getPostName,
  getPostSlug,
  getRefSlug,
  getTaxonomyName,
  getTaxonomySlug,
  mapPostsToDirectoryEntries,
  normalizePath,
  resolvePath,
  syncPathWithUrl,
  virtualPathToUrl,
} = await import("../src/common/virtual-fs.ts");
const { getSuggestions } = await import("../src/features/autocomplete.ts");
const { LIST_HELP, POST_HELP, dispatchCommand } = await import("../src/features/commands.ts");
const { registerTerminalInputComponent, shouldAutoFocusTerminal } = await import("../src/features/terminal-input.ts");

window.haloData = {
  categories: [{ postCount: 1, spec: { displayName: "Halo", slug: "halo" }, status: { permalink: "/topics/halo" } }],
  categoriesLoaded: true,
  currentAuthor: null,
  currentCategory: null,
  currentPage: null,
  currentPost: null,
  currentPosts: [
    {
      metadata: { name: "p1" },
      spec: { publishTime: "2026-07-18T08:00:00Z", slug: "guide", title: "Guide" },
      status: { permalink: "/posts/guide" },
    },
  ],
  currentTag: null,
  homePosts: [
    {
      metadata: { name: "p1" },
      spec: { publishTime: "2026-07-18T08:00:00Z", slug: "guide", title: "Guide" },
      status: { permalink: "/posts/guide" },
    },
  ],
  nextPost: "/posts/next",
  pageType: "index",
  pagination: { hasNext: true, hasPrev: false, nextUrl: "/page/2", prevUrl: null },
  prevPost: null,
  tags: [{ postCount: 2, spec: { displayName: "Pixel", slug: "pixel" }, status: { permalink: "/labels/pixel" } }],
  tagsLoaded: true,
  urls: { archives: "/archives", categories: "/topics", home: "/", tags: "/labels" },
  user: "sky",
};

registerTerminalInputComponent();
Alpine.start();
await Promise.resolve();

test.after(() => {
  Alpine.destroyTree(document.body);
  Alpine.stopObservingMutations();
  environment.restore();
});

test("virtual-fs normalizes paths without root escape (C3) and round-trips slash titles (C2)", async () => {
  assert.equal(normalizePath("~"), "~/blog");
  assert.equal(normalizePath("~/blogger"), "~/blog/blogger");
  assert.equal(normalizePath("~/blog../.."), "~/blog");
  assert.equal(normalizePath("~/blog/categories/../tags/./pixel"), "~/blog/tags/pixel");
  assert.equal(resolvePath("../tags", "~/blog/categories"), "~/blog/tags");
  assert.equal(getParentPath("~/blog"), "~/blog");
  assert.equal(getTaxonomyName({}), "unknown");
  assert.equal(getTaxonomySlug({ spec: { slug: "a/b" } }), "a-b");
  assert.equal(getPostName({}), "untitled");
  assert.equal(getPostSlug({ spec: { title: "CI/CD Guide" } }), "CI-CD Guide");
  assert.equal(getRefSlug({ title: "x/y" }), "x-y");
  assert.equal(getCurrentUser(), "sky");

  // Slash-containing post title autocompletes and resolves cleanly via cd & ls
  const slashPost = { spec: { title: "CI/CD 实践" }, status: { permalink: "/posts/cicd" } };
  window.haloData.currentPosts = [slashPost];
  window.haloData.homePosts = [slashPost];
  assert.equal(mapPostsToDirectoryEntries([slashPost])[0].slug, "CI-CD 实践");
  assert.ok(getSuggestions("cd CI", "~/blog").includes("cd CI-CD 实践"));
  assert.deepEqual(await dispatchCommand("cd", "CI-CD 实践", "~/blog"), { navigate: "/posts/cicd" });
  assert.match((await dispatchCommand("ls", "CI-CD 实践", "~/blog")).output, /CI\/CD 实践/);

  assert.equal(virtualPathToUrl("~/blog/categories/halo"), "/topics/halo");
  assert.equal(virtualPathToUrl("~/blog/categories/new cat"), "/topics/new%20cat");
  assert.equal(virtualPathToUrl("~/blog/tags/.."), null);
  assert.equal(getCurrentIndexPageContent().length, 1);
  assert.equal(getDirectoryContent("~/blog/archives"), null);

  for (const [pageType, extra, expected] of [
    ["archives", {}, "~/blog/archives"],
    ["category", { currentCategory: { slug: "halo" } }, "~/blog/categories/halo"],
    ["tag", { currentTag: { slug: "pixel" } }, "~/blog/tags/pixel"],
    ["author", { currentAuthor: { slug: "sky" } }, "~/blog/authors/sky"],
    ["post", { currentPost: { slug: "guide" } }, "~/blog/guide"],
    ["page", { currentPage: { slug: "about" } }, "~/blog/pages/about"],
  ]) {
    window.haloData = { ...window.haloData, pageType, ...extra };
    assert.equal(syncPathWithUrl(), expected);
  }
});

test("commands and autocomplete cover cd, ls, jump strict ints (C5), pagination, search, and lazy cache", async (t) => {
  assert.ok(LIST_HELP.includes("pd / npage") && POST_HELP.includes("jump <n>"));
  syncHaloDataFromDocument({
    categories: [{ spec: { displayName: "Halo", slug: "halo" }, status: { permalink: "/topics/halo" } }],
    currentPosts: [{ spec: { slug: "visible", title: "Visible" }, status: { permalink: "/posts/visible" } }],
    nextPost: "/posts/next",
    pageType: "index",
    pagination: { hasNext: true, hasPrev: false, nextUrl: "/page/2", prevUrl: null },
    tags: null,
    urls: { archives: "/archives", categories: "/topics", home: "/", tags: "/labels" },
    user: "sky",
  });

  assert.ok(getSuggestions("p", "~/blog").includes("pd"));
  assert.deepEqual(getSuggestions("toc", "~/blog", false), []);
  assert.ok(getSuggestions("cd ", "~/blog").includes("cd categories/"));
  assert.deepEqual(await dispatchCommand("pd", "", "~/blog"), { navigate: "/page/2" });
  assert.match((await dispatchCommand("pu", "", "~/blog")).output, /Already at the first page/);
  assert.deepEqual(await dispatchCommand("next", "", "~/blog"), { navigate: "/posts/next" });
  assert.match((await dispatchCommand("prev", "", "~/blog")).output, /No previous article/);
  assert.match((await dispatchCommand("unknown", "", "~/blog")).output, /command not found/);

  // Strict integer check for jump (Counterexample C5)
  window.haloData.pageType = "post";
  for (const invalid of ["0", "-1", "1abc", "1.5", ""]) {
    assert.equal((await dispatchCommand("jump", invalid, "~/blog")).output, "jump: usage: jump <number>");
  }

  // Lazy root cache fetch on explicit ~/blog path
  window.haloData.pageType = "index";
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      items: [{ spec: { slug: "remote-post", title: "Remote" }, status: { permalink: "/posts/remote" } }],
    }),
  );
  assert.match((await dispatchCommand("cd", "remote-post", "~/blog")).output, /no such file/);
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.deepEqual(await dispatchCommand("cd", "~/blog/remote-post", "~/blog"), { navigate: "/posts/remote" });
  assert.equal(fetchMock.mock.callCount(), 1);

  window.SearchWidget = { open() {} };
  assert.match((await dispatchCommand("search", "halo", "~/blog")).output, /halo/);
  window.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Escape" }));
  await new Promise((r) => window.requestAnimationFrame(r));
  delete window.SearchWidget;
  assert.match((await dispatchCommand("search", "", "~/blog")).output, /not loaded/);
});

test("terminal-input component handles history, Tab cycling, Escape cancellation, mobile viewport, and destroy", async () => {
  const el = document.getElementById("terminal");
  const input = document.getElementById("cmd");
  const term = Alpine.$data(el);

  window.haloData.pageType = "index";
  window.haloData.currentPosts = [{ spec: { slug: "guide" } }, { spec: { slug: "guide-2" } }];
  term.command = "cd guide";
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Tab" }));
  assert.equal(term.command, "cd guide-2");

  // Instant microtask ls still exposes Loading... synchronously and cancels cleanly on Escape
  term.command = "ls";
  const pending = term.executeCommand();
  assert.equal(term.output, "Loading...");
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }));
  await pending;
  assert.equal(term.output, "");
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowUp" }));
  assert.equal(term.command, "ls");

  // Mobile reader tools Escape & visualViewport keyboard height
  const origMM = window.matchMedia;
  window.matchMedia = () => ({ addEventListener() {}, matches: true, removeEventListener() {} });
  window.visualViewport = Object.assign(new EventTarget(), { height: 412, scale: 1 });
  term.toolsOpen = true;
  input.focus();
  term.syncKeyboardHeight();
  assert.equal(document.body.style.getPropertyValue("--terminal-keyboard-height"), "412px");
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }));
  assert.equal(term.toolsOpen, false);
  window.matchMedia = origMM;

  assert.equal(shouldAutoFocusTerminal("post"), false);
  assert.equal(shouldAutoFocusTerminal("index"), false);
  document.dispatchEvent(new CustomEvent(RUNTIME_STATUS_EVENT, { detail: { level: "warning", message: "offline" } }));
  assert.equal(term.output, "[WARNING] offline");

  // Exercise history ArrowDown, applyResult({ newPath }), error catch, empty page, invalid date, copy
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
  assert.equal(term.command, "");
  term.applyResult({ newPath: "~/blog/tags" });
  assert.equal(term.currentPath, "~/blog/tags");
  window.haloData.currentPosts = [{ spec: { publishTime: "invalid-date", slug: "bad-date", title: "BadDate" } }];
  assert.match((await dispatchCommand("ls", "", "~/blog")).output, /— {2}BadDate/);

  // C16: malformed <html lang> falls back safely instead of throwing RangeError
  const prevLang = document.documentElement.lang;
  document.documentElement.lang = "zh_CN";
  window.haloData.currentPosts = [{ spec: { publishTime: "2026-06-01T12:30:00Z", slug: "ok-date", title: "OkDate" } }];
  assert.match((await dispatchCommand("ls", "", "~/blog")).output, /OkDate/);
  document.documentElement.lang = prevLang;

  // C14: executeCommand preserves consecutive spaces in arguments & cancels in-flight ls on page-ready
  term.currentPath = "~/blog";
  window.haloData.currentPosts = [
    { metadata: { name: null }, spec: { slug: null, title: "A  B" }, status: { permalink: "/posts/ab" } },
  ];
  term.command = "cd A  B";
  const reloads = [];
  const onReload = (e) => reloads.push(e.detail.targetUrl);
  document.addEventListener("theme:navigation-full-reload", onReload);
  await term.executeCommand();
  document.removeEventListener("theme:navigation-full-reload", onReload);
  assert.equal(reloads[0], "https://blog.example.com/posts/ab");

  term.command = "ls";
  const staleLs = term.executeCommand();
  dispatchPageReady({ pageType: "archives" });
  await staleLs;
  assert.equal(term.output, "");
  term.output = "Loading...";
  term.applyResult({});
  assert.equal(term.output, "");
  const emptyMarker = document.createElement("div");
  emptyMarker.setAttribute("data-empty-page", "");
  document.body.append(emptyMarker);
  assert.match((await dispatchCommand("pd", "", "~/blog")).output, /No items on this page/);
  emptyMarker.remove();
  window.haloData.pageType = "post";
  assert.match((await dispatchCommand("copy", "", "~/blog")).output, /Copy|Link:/);

  // Exercise cd .., back, top, bottom, clear, empty ls, unloaded taxonomy branches
  window.haloData.pageType = "index";
  window.haloData.categoriesLoaded = false;
  assert.deepEqual(await dispatchCommand("cd", "categories", "~/blog"), { navigate: "/topics" });
  assert.match((await dispatchCommand("ls", "categories", "~/blog")).output, /not loaded/);
  window.haloData.categoriesLoaded = true;
  window.haloData.categories = [];
  assert.equal((await dispatchCommand("ls", "categories", "~/blog")).output, "(empty directory)");
  assert.deepEqual(await dispatchCommand("cd", "..", "~/blog/categories"), { navigate: "/" });
  assert.deepEqual(await dispatchCommand("cd", ".", "~/blog"), {});
  assert.deepEqual(await dispatchCommand("clear", "", "~/blog"), {});
  assert.deepEqual(await dispatchCommand("top", "", "~/blog"), {});
  assert.deepEqual(await dispatchCommand("bottom", "", "~/blog"), {});
  assert.deepEqual(await dispatchCommand("back", "", "~/blog"), {});

  const brokenMain = Object.assign(document.createElement("main"), { id: "main" });
  brokenMain.scrollTo = () => {
    throw new Error("boom");
  };
  document.body.append(brokenMain);
  term.command = "top";
  await term.executeCommand();
  assert.match(term.output, /Command failed unexpectedly/);
  brokenMain.remove();

  window.haloData.pageType = "page";
  dispatchPageReady({ pageType: "page" });
  term.command = "help";
  await term.executeCommand();
  assert.match(term.helpText, /^Standalone Page Commands:/);
  term.destroy();
});

test("virtual-fs covers fallback chains, all pageTypes in syncPathWithUrl, and nested/taxonomy URLs", async () => {
  assert.equal(getTaxonomyName({}), "unknown");
  assert.equal(getTaxonomySlug({ spec: { displayName: "A/B" } }), "A-B");
  assert.equal(getPostName({}), "untitled");
  assert.equal(getPostSlug({}), "untitled");
  assert.equal(getRefSlug(null), "unknown");
  assert.equal(getCurrentUser(), window.haloData?.user || "user");
  assert.equal(getParentPath("~/blog"), "~/blog");
  assert.equal(normalizePath("~/custom"), "~/blog/custom");
  assert.equal(resolvePath("sub", "~/blog/"), "~/blog/sub");

  window.haloData = {
    categories: [
      { metadata: { name: "c1" }, spec: { displayName: "Dev", slug: "dev" }, status: { permalink: "/cats/dev" } },
    ],
    categoriesLoaded: true,
    currentAuthor: { name: "sky", permalink: "/authors/sky" },
    currentCategory: { slug: "dev", permalink: "/cats/dev" },
    currentPage: { slug: "about", permalink: "/about" },
    currentPost: { slug: "hello", permalink: "/posts/hello" },
    currentPosts: [
      { metadata: { name: "p1" }, spec: { slug: "in-cat", title: "InCat" }, status: { permalink: "/posts/in-cat" } },
    ],
    currentTag: { slug: "ts", permalink: "/tags/ts" },
    homePosts: [],
    pageType: "category",
    tags: [],
    tagsLoaded: true,
    urls: { archives: "/archives", categories: "/cats/", home: "/", tags: "/tags/" },
    user: "",
  };
  assert.equal(getCurrentUser(), "user");
  assert.equal(getDirectoryContent("~/blog/categories/dev").length, 1);
  assert.equal(getDirectoryContent("~/blog/categories/other"), null);
  assert.equal(getDirectoryContent("~/blog/unknown/sub"), null);
  assert.equal(virtualPathToUrl("invalid"), null);
  assert.equal(virtualPathToUrl("~/blog/categories/dev"), "/cats/dev");
  assert.equal(virtualPathToUrl("~/blog/categories/new"), "/cats/new");
  assert.equal(virtualPathToUrl("~/blog/tags/new"), "/tags/new");
  assert.equal(virtualPathToUrl("~/blog/authors/sky"), "/authors/sky");
  assert.equal(virtualPathToUrl("~/blog/authors/other"), null);
  assert.equal(virtualPathToUrl("~/blog/pages/about"), "/about");
  assert.equal(virtualPathToUrl("~/blog/pages/other"), null);
  assert.equal(virtualPathToUrl("~/blog/categories/dev/in-cat"), "/posts/in-cat");
  assert.equal(virtualPathToUrl("~/blog/hello"), "/posts/hello");
  window.haloData.currentPost = { title: "NoSlug", permalink: "/posts/noslug" };
  assert.equal(virtualPathToUrl("~/blog/NoSlug"), "/posts/noslug");

  const expectedPaths = [
    ["archives", "~/blog/archives"],
    ["author", "~/blog/authors/sky"],
    ["categories", "~/blog/categories"],
    ["category", "~/blog/categories/dev"],
    ["post", "~/blog/NoSlug"],
    ["page", "~/blog/pages/about"],
    ["tag", "~/blog/tags/ts"],
    ["tags", "~/blog/tags"],
    ["index", "~/blog"],
  ];
  for (const [pt, expected] of expectedPaths) {
    window.haloData.pageType = pt;
    assert.equal(syncPathWithUrl(), expected);
  }
  window.haloData.currentAuthor = null;
  window.haloData.pageType = "author";
  assert.equal(syncPathWithUrl(), "~/blog/authors");
  window.haloData.currentPage = null;
  window.haloData.currentPost = null;
  window.haloData.pageType = "page";
  assert.equal(syncPathWithUrl(), "~/blog/pages");

  // commands/autocomplete edges: ls directory not loaded on page, single entry grammar, next/prev article, help lists
  assert.ok(LIST_HELP.includes("List Page Commands:"));
  assert.ok(POST_HELP.includes("Post Page Commands:"));
  window.haloData.pageType = "archives";
  assert.match((await dispatchCommand("ls", "", "~/blog/archives")).output, /1 entry on this page/);
  assert.match((await dispatchCommand("ls", "categories/dev", "~/blog")).output, /not loaded/);
  assert.match((await dispatchCommand("next", "", "~/blog")).output, /No next article/);
  assert.match((await dispatchCommand("prev", "", "~/blog")).output, /No previous article/);
  window.haloData.nextPost = "/p/2";
  window.haloData.prevPost = "/p/0";
  assert.deepEqual(await dispatchCommand("next", "", "~/blog"), { navigate: "/p/2" });
  assert.deepEqual(await dispatchCommand("prev", "", "~/blog"), { navigate: "/p/0" });
  assert.deepEqual(getSuggestions("help x", "~/blog"), []);
  assert.deepEqual(getSuggestions("cd missing/x", "~/blog"), []);
  assert.ok(getSuggestions("cd ", "~/blog/categories/").includes("cd dev/"));
});
