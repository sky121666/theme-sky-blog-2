import assert from "node:assert/strict";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

const environment = installDom(
  '<!doctype html><html lang="zh-CN"><head><title>Home</title></head><body><p id="navigation-announcer" role="status"></p><main id="main" tabindex="-1"><h2 id="section">Section</h2><img id="legacy-img" class="lozad" data-src="/hero.webp" data-srcset="/hero-2x.webp 2x" data-sizes="100vw" alt="Hero"><script id="halo-page-data" type="application/json">{"pageType":"index","urls":{"home":"/"}}</script></main></body></html>',
  "https://blog.example.com/?preview-theme=theme-sky-blog-2",
);

const { isPartialNavigationCandidate, isSameDocumentUrl, resolveNavigationUrl, withoutHash } =
  await import("../src/common/navigation-policy.ts");
const {
  NAVIGATION_COMPLETE_EVENT,
  NAVIGATION_ERROR_EVENT,
  NAVIGATION_FULL_RELOAD_EVENT,
  NAVIGATION_SAME_DOCUMENT_EVENT,
  NAVIGATION_START_EVENT,
  NAVIGATION_SUCCESS_EVENT,
  PartialPageNavigator,
  headNavigationContractChanged,
  navigateToUrl,
  navigateWithFullReload,
  syncPageMetadata,
} = await import("../src/common/navigation.ts");
const { PAGE_READY_EVENT, RUNTIME_STATUS_EVENT } = await import("../src/common/runtime-events.ts");
const { announceNavigation, bootstrapRuntime, focusNavigationContext } = await import("../src/common/runtime.ts");
const { findPostComments, findPostTracker, loadPostCommentWidget, observePostComments, recordPostVisit } =
  await import("../src/common/post-navigation.ts");
const {
  findReusedContactFormLoader,
  findUnusedLightGalleryResources,
  getHeadNavigationContractSignatures,
  loadMusicCardAssets,
  planMusicCardNavigation,
} = await import("../src/common/head-contract.ts");
const { ensureHomePostsLoaded, fetchRecentHomePosts, readPageDataFromDocument, syncHaloDataFromDocument } =
  await import("../src/common/page-data.ts");
const { registerFileListNavComponent } = await import("../src/features/file-list-nav.ts");

test.after(async () => {
  const Alpine = (await import("../src/common/alpine.ts")).default;
  Alpine.destroyTree(document.body);
  Alpine.stopObservingMutations();
  environment.restore();
});

const LG_INIT = `document.addEventListener("DOMContentLoaded",function(){document.querySelectorAll(\`#article-content img\`)?.forEach(function(node){if(node){node.dataset.src=node.src;}const galleries=document.querySelectorAll(\`#article-content\`);if(galleries.length>0){galleries.forEach(function(node){lightGallery(node,{selector:"img",});});}});});`;
const pageResponse = (markup, url, headers = { "content-type": "text/html; charset=utf-8" }, status = 200) => {
  const res = new Response(markup, { headers, status });
  Object.defineProperty(res, "url", { value: new URL(url, document.baseURI).href });
  return res;
};

test("navigation-policy filters protocols, origins, and excluded auth prefixes", () => {
  const cur = new URL("https://blog.example.com/posts/a#top");
  assert.equal(withoutHash(cur), "https://blog.example.com/posts/a");
  assert.equal(isSameDocumentUrl(cur, new URL("https://blog.example.com/posts/a#b")), true);
  assert.equal(isPartialNavigationCandidate(new URL("https://blog.example.com/archives"), cur), true);
  for (const bad of [
    "https://other.example/a",
    "http://blog.example.com/a",
    "https://blog.example.com/login",
    "https://blog.example.com/signup/step",
  ]) {
    assert.equal(isPartialNavigationCandidate(new URL(bad), cur), false);
  }
  assert.ok(resolveNavigationUrl("mailto:sky@example.com", cur));
  assert.equal(resolveNavigationUrl("javascript:alert(1)", cur), null);
});

test("head contract reconciles metadata and plugin adapters while flagging executable changes", () => {
  document.head.innerHTML = `<title>Old</title><meta name="description" content="old"><link rel="canonical" href="/old"><script type="application/ld+json">{"name":"old"}</script><script src="/contact-form/embed.js"></script><script defer src="https://blog.example.com/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js?build=1"></script><style data-theme-navigation-style>:root{--c:1}</style><style id="inert">.x{}</style>`;
  const nextDoc = new DOMParser().parseFromString(
    `<!doctype html><html lang="en" dir="ltr"><head><title>Next</title><meta name="description" content="next"><meta property="og:title" content="Next"><link rel="canonical" href="/next"><script type="application/ld+json">{"name":"next"}</script><script src="/contact-form/embed.js"></script><style data-theme-navigation-style>:root{--c:1}</style></head><body><main id="main"></main></body></html>`,
    "text/html",
  );
  assert.equal(headNavigationContractChanged(nextDoc, new URL("https://blog.example.com/next")), false);
  syncPageMetadata(nextDoc);
  assert.equal(document.querySelector('meta[name="description"]')?.getAttribute("content"), "next");
  assert.equal(document.documentElement.lang, "en");
  nextDoc.querySelector("style[data-theme-navigation-style]").textContent = ":root{--c:2}";
  assert.equal(headNavigationContractChanged(nextDoc, new URL("https://blog.example.com/next")), true);
});

test("navigator handles hover prefetch, download links, plugin heads, auth change, and aborted history depth", async (t) => {
  window.history.replaceState({}, "", "/?preview-theme=theme-sky-blog-2");
  document.head.innerHTML = `<title>Home</title><script src="/app.js"></script><style data-theme-navigation-style>:root{--c:1}</style>`;
  document.body.innerHTML = `<p id="navigation-announcer" role="status"></p><main id="main"><a id="unsafe-svg" xlink:href="javascript:alert(1)">SVG</a><a id="dl" href="/demo.html" download="demo.html">DL</a><a id="prefetch-link" href="/privacy">Privacy</a></main>`;

  const reloads = [];
  const nav = new PartialPageNavigator((u) => reloads.push(u.href));
  nav.start();
  t.after(() => nav.stop());

  // Unsafe click blocked; download link NOT intercepted
  const badClick = new MouseEvent("click", { bubbles: true, button: 0, cancelable: true });
  document.getElementById("unsafe-svg").dispatchEvent(badClick);
  assert.equal(badClick.defaultPrevented, true);

  const dlClick = new MouseEvent("click", { bubbles: true, button: 0, cancelable: true });
  document.getElementById("dl").dispatchEvent(dlClick);
  assert.equal(dlClick.defaultPrevented, false);

  // Hover prefetch serves instant zero-refetch navigation with SinglePage plugin head
  let fetches = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    fetches += 1;
    if (String(url).includes("/authed")) {
      return pageResponse(
        `<!doctype html><html><head><title>Authed</title><script src="/app.js"></script><style data-theme-navigation-style>:root{--c:1}</style></head><body><main id="main"><script id="halo-page-data" type="application/json">{"pageType":"index","user":"sky"}</script></main></body></html>`,
        url,
      );
    }
    return pageResponse(
      `<!doctype html><html><head><title>Privacy</title><script src="/app.js"></script><style data-theme-navigation-style>:root{--c:1}</style><script src="/halo-tracker.js" data-group="content.halo.run" data-plural="singlepages" data-name="p1"></script><link rel="stylesheet" href="/plugins/plugin-ncm/assets/static/card.css?v=1" data-ncm-card-css><script defer src="/plugins/plugin-ncm/assets/static/card.js?v=1" data-ncm-card-js data-endpoint="/music/card/"></script><link rel="stylesheet" href="/plugins/PluginLightGallery/assets/static/css/lightgallery.min.css"><script defer src="/plugins/PluginLightGallery/assets/static/js/lightgallery.min.js"></script><script defer src="/plugins/PluginLightGallery/assets/static/js/plugins/zoom/lg-zoom.min.js"></script><script type="text/javascript">${LG_INIT}</script></head><body><main id="main"><a id="toc-hash" href="#sec">Sec</a><h2 id="sec">Sec</h2><section class="terminal-comments" data-navigation-exit="full"><h2>[COMMENTS]</h2><div id="comment-p1"></div><script type="module">import { init } from "/plugins/PluginCommentWidget/assets/static/comment-widget.js"; init("#comment-p1", { group: "content.halo.run", kind: "SinglePage", name: "p1" });</script></section><script id="halo-page-data" type="application/json">{"pageType":"page","currentPage":{"name":"p1"},"user":"guest"}</script></main></body></html>`,
      url,
    );
  });

  document.getElementById("prefetch-link").dispatchEvent(new Event("pointerover", { bubbles: true }));
  await t.waitFor(() => assert.equal(fetches, 1));
  const ok = new Promise((r) => document.addEventListener(NAVIGATION_SUCCESS_EVENT, r, { once: true }));
  nav.navigate(new URL("https://blog.example.com/privacy?preview-theme=theme-sky-blog-2"), { focus: true });
  const ev = await ok;
  assert.equal(fetches, 1, "Prefetched HTML reused without second HTTP request");
  assert.equal(ev.detail.postVisit?.plural, "singlepages");
  assert.equal(ev.detail.postComments?.kind, "SinglePage");

  // Counterexample C1 regression: aborting in-flight visit via #hash preserves themePreviousUrl & increments depth to 2
  t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  nav.navigate(new URL("https://blog.example.com/slow?preview-theme=theme-sky-blog-2"));
  await Promise.resolve();
  document
    .getElementById("toc-hash")
    .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
  assert.equal(window.location.hash, "#sec");
  assert.equal(window.history.state.themePreviousUrl, "https://blog.example.com/?preview-theme=theme-sky-blog-2");
  assert.equal(window.history.state.themeSourceHistoryDepth, 2);

  // Auth user change triggers full reload
  window.haloData = { user: "guest" };
  t.mock.method(globalThis, "fetch", async (url) =>
    pageResponse(
      `<!doctype html><html><head><title>Authed</title><script src="/app.js"></script><style data-theme-navigation-style>:root{--c:1}</style></head><body><main id="main"><script id="halo-page-data" type="application/json">{"pageType":"index","user":"sky"}</script></main></body></html>`,
      url,
    ),
  );
  const done = new Promise((r) => document.addEventListener(NAVIGATION_COMPLETE_EVENT, r, { once: true }));
  nav.navigate(new URL("https://blog.example.com/authed?preview-theme=theme-sky-blog-2"));
  await done;
  assert.deepEqual(reloads, ["https://blog.example.com/authed?preview-theme=theme-sky-blog-2"]);
});

test("full-page post fallback keeps the displayed list as the source in Swup's pushed entry", async (t) => {
  const source = "https://blog.example.com/archives/page/2?preview-theme=theme-sky-blog-2";
  const post = new URL("/posts/example?preview-theme=theme-sky-blog-2", source);
  const env = installDom('<title>Archives</title><script src="/list.js"></script><main id="main"></main>', source);
  const reloads = [];
  const nav = new PartialPageNavigator((url) => reloads.push(url.href));
  t.after(() => {
    nav.stop();
    env.restore();
  });
  t.mock.method(globalThis, "fetch", async (url) =>
    pageResponse(
      '<title>Post</title><main id="main"><script id="halo-page-data" type="application/json">{"pageType":"post"}</script></main>',
      url,
    ),
  );
  nav.start();
  nav.navigate(post);
  await t.waitFor(() => assert.deepEqual(reloads, [post.href]));
  assert.equal(window.location.href, post.href);
  assert.equal(window.history.length, 2);
  assert.equal(window.history.state.source, "swup");
  assert.equal(window.history.state.themePreviousUrl, source);
  assert.equal(window.history.state.themeSourceHistoryDepth, 1);
});

test("runtime accessibility, non-blocking comments, trackers, and page-data TTL cache", async (t) => {
  window.history.replaceState({}, "", "/?preview-theme=theme-sky-blog-2");
  document.body.innerHTML = `<p id="navigation-announcer" role="status"></p><main id="main" tabindex="-1"><h2 id="section">Section</h2><img id="legacy-img" class="lozad" data-src="/hero.webp" data-srcset="/hero-2x.webp 2x" data-sizes="100vw" alt="Hero"><article data-post-record data-post-name="local" data-post-slug="local" data-post-title="Local" data-post-permalink="/local"></article><script id="halo-page-data" type="application/json">{"pageType":"category","categories":[{"spec":{"slug":"halo"},"status":{"permalink":"/topics/halo/"}}],"currentPosts":null}</script></main>`;
  registerFileListNavComponent();
  bootstrapRuntime();

  assert.equal(document.getElementById("legacy-img").dataset.loaded, "true");
  assert.equal(window.haloData?.urls.categories, "/topics");
  assert.equal(window.haloData?.currentPosts[0]?.metadata?.name, "local");

  focusNavigationContext(
    { focus: true, fromEntryKey: "a", history: false, targetEntryKey: "b", targetUrl: "https://blog.example.com/" },
    null,
  );
  announceNavigation();
  assert.equal(document.activeElement, document.getElementById("main"));

  // Non-blocking broken comment widget + scroll history
  const main = document.getElementById("main");
  const scrolls = [];
  t.mock.method(main, "scrollTo", (o) => scrolls.push(o.top));
  main.scrollTop = 180;
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_START_EVENT, {
      detail: {
        focus: true,
        fromEntryKey: "k1",
        history: false,
        targetEntryKey: "k2",
        targetUrl: "https://blog.example.com/p",
      },
    }),
  );
  const ready = [];
  document.addEventListener(PAGE_READY_EVENT, (e) => ready.push(e.detail.pageType), { once: true });
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SUCCESS_EVENT, {
      detail: {
        focus: true,
        fromEntryKey: "k1",
        history: false,
        pageData: { pageType: "post" },
        postComments: {
          containerId: "missing",
          kind: "Post",
          moduleUrl: "data:text/javascript,export const x=1;",
          name: "p",
        },
        targetEntryKey: "k2",
        targetUrl: "https://blog.example.com/p",
      },
    }),
  );
  assert.deepEqual(ready, ["post"]);
  assert.equal(main.hasAttribute("aria-busy"), false);

  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SUCCESS_EVENT, {
      detail: {
        focus: true,
        fromEntryKey: "k2",
        history: true,
        pageData: { pageType: "index" },
        targetEntryKey: "k1",
        targetUrl: "https://blog.example.com/",
      },
    }),
  );
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(scrolls.at(-1), 180);

  // Superseded error cancelled by same-document hash; unsuperseded error reloads
  const full = [];
  const ac = new AbortController();
  t.after(() => ac.abort());
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, (e) => full.push(e.detail.targetUrl), { signal: ac.signal });
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_ERROR_EVENT, {
      detail: {
        error: new Error("x"),
        focus: false,
        fromEntryKey: "k1",
        history: false,
        targetEntryKey: "k3",
        targetUrl: "https://blog.example.com/err",
      },
    }),
  );
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SAME_DOCUMENT_EVENT, {
      detail: {
        focus: false,
        fromEntryKey: "k1",
        history: false,
        targetEntryKey: "k1",
        targetUrl: "https://blog.example.com/#section",
      },
    }),
  );
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.deepEqual(full, []);

  // Comment widget & tracker helpers + page-data TTL cache
  if (!window.customElements.get("comment-widget"))
    window.customElements.define("comment-widget", class extends HTMLElement {});
  await loadPostCommentWidget(
    { containerId: "c", kind: "Post", moduleUrl: "data:text/javascript,export class CommentWidget {}", name: "p" },
    2000,
  );
  const cDiv = Object.assign(document.createElement("div"), { id: "comment-ok" });
  main.append(cDiv);
  window.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  window.history.replaceState({}, "", "/p#halo-comment");
  const dispose = observePostComments(main, { containerId: "comment-ok", kind: "Post", moduleUrl: "x", name: "p" });
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(cDiv.querySelector("comment-widget")?.name, "p");
  dispose();
  delete window.IntersectionObserver;
  window.history.replaceState({}, "", "/?preview-theme=theme-sky-blog-2");

  window.localStorage.setItem("haloTracker.disabled", "1");
  await recordPostVisit({
    endpoint: "https://blog.example.com/apis/api.halo.run/v1alpha1/trackers/counter",
    name: "skip",
  });
  window.localStorage.removeItem("haloTracker.disabled");

  const head = document.createElement("head");
  head.innerHTML =
    '<script src="/halo-tracker.js" data-group="content.halo.run" data-plural="posts" data-name="p"></script>';
  assert.ok(findPostTracker(head, new URL("https://blog.example.com/p"), "p", "posts"));
  const sec = document.createElement("section");
  sec.innerHTML =
    '<h2>C</h2><div id="comment-p"></div><script type="module">import { init } from "/plugins/PluginCommentWidget/assets/static/comment-widget.js"; init("#comment-p", { group: "content.halo.run", kind: "Post", name: "p" });</script>';
  assert.ok(findPostComments(sec, new URL("https://blog.example.com/p"), "p", "Post"));

  let apiCalls = 0;
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (init?.method === "POST") return new Response(null, { status: 200 });
    apiCalls += 1;
    return new Response(JSON.stringify({ items: [{ metadata: { name: "r1" }, spec: { slug: "r1", title: "R1" } }] }), {
      status: 200,
    });
  });
  await recordPostVisit({
    endpoint: "https://blog.example.com/apis/api.halo.run/v1alpha1/trackers/counter",
    name: "p",
  });
  assert.equal((await fetchRecentHomePosts()).length, 1);
  const [p1, p2] = await Promise.all([ensureHomePostsLoaded(), ensureHomePostsLoaded()]);
  assert.equal(apiCalls, 2);
  assert.deepEqual(p1, p2);
  now += 60_000;
  await ensureHomePostsLoaded();
  assert.equal(apiCalls, 2);
  now += 6 * 60_000;
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const warnings = [];
  document.addEventListener(RUNTIME_STATUS_EVENT, (e) => warnings.push(e.detail.level), { signal: ac.signal });
  assert.equal((await ensureHomePostsLoaded())[0]?.metadata?.name, "r1");
  assert.deepEqual(warnings, ["warning"]);
  assert.equal(navigateToUrl("javascript:alert(1)"), false);
  assert.equal(navigateWithFullReload("/logout"), true);
});

test("only sustained hover prefetches, and leaving or stopping cancels pending work", (t) => {
  const env = installDom('<main id="main"><a href="/a">A</a><a href="/b">B</a></main>');
  const nav = new PartialPageNavigator(() => {});
  t.after(() => {
    nav.stop();
    env.restore();
  });
  nav.start();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  t.mock.method(nav, "prefetch", async (url) => calls.push(url.pathname));
  const [a, b] = document.querySelectorAll("a");
  const pointer = (el, type, pointerType = "mouse") =>
    el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, pointerType }));

  pointer(a, "pointerover", "touch");
  a.dispatchEvent(new Event("touchstart", { bubbles: true }));
  t.mock.timers.tick(500);
  assert.deepEqual(calls, []);
  pointer(a, "pointerover");
  t.mock.timers.tick(30);
  pointer(a, "pointerout");
  pointer(b, "pointerover");
  t.mock.timers.tick(30);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(200);
  assert.deepEqual(calls, ["/b"]);
  pointer(b, "pointerout");
  pointer(a, "pointerover");
  nav.stop();
  t.mock.timers.tick(500);
  assert.deepEqual(calls, ["/b"]);
});

test("in-flight prefetch races AbortSignal on cancel and does not repopulate cache after stop", async (t) => {
  const env = installDom(
    '<!doctype html><html><head><title>Home</title></head><body><main id="main"><script type="application/json" id="halo-data">{"pageType":"index"}</script></main></body></html>',
    "https://blog.example.com/",
  );
  t.after(() => env.restore());
  let resolveSlow;
  let prefetchInit;
  t.mock.method(globalThis, "fetch", (_url, init) => {
    prefetchInit = init;
    return new Promise((resolve) => {
      resolveSlow = resolve;
    });
  });
  const nav = new PartialPageNavigator(() => {});
  nav.start();
  const slowUrl = new URL("https://blog.example.com/archives/slow");
  const prefetchPromise = nav.prefetch(slowUrl);
  assert.equal(prefetchInit?.cache, "no-cache");
  assert.equal(new Headers(prefetchInit.headers).get("Cache-Control"), "no-cache");
  assert.equal(prefetchInit.credentials, "same-origin");
  const started = new Promise((resolve) => document.addEventListener(NAVIGATION_START_EVENT, resolve, { once: true }));
  const completed = [];
  document.addEventListener(NAVIGATION_COMPLETE_EVENT, (e) => completed.push(e.detail.targetUrl));
  nav.navigate(slowUrl);
  await started;
  await new Promise((r) => setTimeout(r, 0));
  nav.stop();
  assert.equal(completed.length, 1);
  resolveSlow(new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.equal(await prefetchPromise, null);
  await new Promise((r) => setTimeout(r, 0));

  // C18: malformed href / base[href] does not throw in pointerover prefetch or click handling
  const nav2 = new PartialPageNavigator(() => {});
  nav2.start();
  const base = Object.assign(document.createElement("base"), { href: "http://[" });
  document.head.append(base);
  const bad = document.createElement("a");
  bad.setAttribute("href", "http://[bad");
  document.getElementById("main").append(bad);
  bad.dispatchEvent(new Event("pointerover", { bubbles: true }));
  bad.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  base.remove();
  nav2.stop();
});

test("head-contract plugin adapters reject mismatched assets and preserve malformed attributes", () => {
  const origin = "https://blog.example.com";
  const pageUrl = new URL(`${origin}/archives/demo`);

  // ContactForm loader rejection branches
  const cur = document.createElement("head");
  const nxt = document.createElement("head");
  cur.innerHTML =
    '<script src="/contact-form/embed.js"></script><script defer src="https://evil.example/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js?build=1"></script>';
  nxt.innerHTML = '<script src="/contact-form/embed.js"></script>';
  assert.equal(findReusedContactFormLoader(cur, nxt, origin), undefined);
  cur.innerHTML =
    '<script src="/contact-form/embed.js"></script><script defer src="/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js?build=1"></script>';
  nxt.innerHTML =
    '<script src="/contact-form/embed.js"></script><script defer src="/plugins/PluginContactForm/assets/static/contact-form-loader.iife.js?build=1"></script>';
  assert.equal(findReusedContactFormLoader(cur, nxt, origin), undefined);
  nxt.innerHTML = "";
  assert.equal(findReusedContactFormLoader(cur, nxt, origin), undefined);

  // LightGallery rejection branches (#article-content present, missing zoom script, extra attr)
  const docWithGallery = new DOMParser().parseFromString(
    `<!doctype html><html><head><script type="text/javascript">${LG_INIT}</script></head><body><div id="article-content"></div></body></html>`,
    "text/html",
  );
  assert.deepEqual(findUnusedLightGalleryResources(docWithGallery, pageUrl), []);
  const docIncomplete = new DOMParser().parseFromString(
    `<!doctype html><html><head><link rel="stylesheet" href="/plugins/PluginLightGallery/assets/static/css/lightgallery.min.css"><script defer src="/plugins/PluginLightGallery/assets/static/js/lightgallery.min.js"></script><script type="text/javascript">${LG_INIT}</script></head><body></body></html>`,
    "text/html",
  );
  assert.deepEqual(findUnusedLightGalleryResources(docIncomplete, pageUrl), []);

  // Music card rejection & reuse/load/keep plans
  const prevHead = document.head.innerHTML;
  document.head.innerHTML = "";
  const badHead = document.createElement("head");
  badHead.innerHTML =
    '<link rel="stylesheet" href="/plugins/plugin-ncm/assets/static/card.css#h" data-ncm-card-css><script defer src="/plugins/plugin-ncm/assets/static/card.js" data-ncm-card-js data-endpoint="/wrong/"></script>';
  assert.equal(planMusicCardNavigation(badHead, pageUrl, pageUrl, "post").toLoad, null);

  const validHead = document.createElement("head");
  validHead.innerHTML =
    '<link rel="stylesheet" href="/plugins/plugin-ncm/assets/static/card.css?v=1" data-ncm-card-css><script defer src="/plugins/plugin-ncm/assets/static/card.js?v=1" data-ncm-card-js data-endpoint="/music/card/"></script>';
  const toLoadPlan = planMusicCardNavigation(validHead, pageUrl, pageUrl, "page");
  assert.ok(toLoadPlan.toLoad);
  loadMusicCardAssets(toLoadPlan.toLoad);
  assert.equal(planMusicCardNavigation(validHead, pageUrl, pageUrl, "post").ignoreCurrent.length, 2);
  assert.equal(
    planMusicCardNavigation(document.createElement("head"), pageUrl, pageUrl, "index").ignoreCurrent.length,
    2,
  );

  // Malformed href verbatim + empty href skip + syncPageMetadata lang/dir removal
  const weirdDoc = new DOMParser().parseFromString(
    '<!doctype html><html dir="rtl"><head><link rel="stylesheet" href="http://[bad"><link rel="icon" href="  "></head><body></body></html>',
    "text/html",
  );
  const sigs = getHeadNavigationContractSignatures(weirdDoc, pageUrl);
  assert.ok(sigs.some((s) => s.includes("http://[bad")));
  syncPageMetadata(weirdDoc);
  assert.equal(document.documentElement.getAttribute("dir"), "rtl");
  assert.equal(document.documentElement.hasAttribute("lang"), false);
  const cleanDoc = new DOMParser().parseFromString(
    '<!doctype html><html lang="zh-CN"><head></head><body></body></html>',
    "text/html",
  );
  syncPageMetadata(cleanDoc);
  assert.equal(document.documentElement.hasAttribute("dir"), false);
  document.head.innerHTML = prevHead;
});

test("post-navigation handles disabled tracker, HTTP/network errors, comment timeout, and hash/IO mounts", async (t) => {
  const origin = "https://blog.example.com";
  const pageUrl = new URL(`${origin}/blog/post-1`);

  // Subpath tracker allowed; duplicate/query/hash rejected
  const head = document.createElement("head");
  head.innerHTML =
    '<script src="/blog/halo-tracker.js" data-group="content.halo.run" data-plural="posts" data-name="p1"></script>';
  assert.equal(
    findPostTracker(head, pageUrl, "p1", "posts")?.visit.endpoint,
    "https://blog.example.com/blog/apis/api.halo.run/v1alpha1/trackers/counter",
  );
  head.innerHTML =
    '<script src="/halo-tracker.js?x=1" data-group="content.halo.run" data-plural="posts" data-name="p1"></script>';
  assert.equal(findPostTracker(head, pageUrl, "p1", "posts"), null);
  head.innerHTML = "";
  assert.equal(findPostTracker(head, pageUrl, "p1", "posts"), null);

  // recordPostVisit disabled, HTTP 500, and thrown fetch
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 500 }));
  window.localStorage.setItem("haloTracker.disabled", "1");
  await recordPostVisit({ endpoint: `${origin}/api`, name: "p1" });
  assert.equal(fetchMock.mock.callCount(), 0);
  window.localStorage.removeItem("haloTracker.disabled");
  await recordPostVisit({ endpoint: `${origin}/api`, name: "p1" });
  assert.equal(fetchMock.mock.callCount(), 1);
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("boom");
  });
  await recordPostVisit({ endpoint: `${origin}/api`, name: "p1" });

  // findPostComments wrong child count / mismatched containerId
  const badSec = document.createElement("section");
  badSec.innerHTML = '<div id="comment-x"></div>';
  assert.equal(findPostComments(badSec, pageUrl, "p1", "Post"), null);

  // loadPostCommentWidget timeout & missing export
  await assert.rejects(
    loadPostCommentWidget(
      { containerId: "comment-1", moduleUrl: "data:text/javascript,export default 1;", name: "p1" },
      100,
    ),
    /unavailable/,
  );

  // observePostComments: missing container throws
  const main = document.getElementById("main");
  assert.throws(
    () => observePostComments(main, { containerId: "missing-box", moduleUrl: "", name: "p1" }),
    /not found/,
  );

  // Fallback without IntersectionObserver mounts immediately
  const box = Object.assign(document.createElement("div"), { id: "comment-io" });
  box.scrollIntoView = () => {};
  main.append(box);
  const origIO = window.IntersectionObserver;
  window.IntersectionObserver = undefined;
  const disposeNoIo = observePostComments(main, {
    containerId: "comment-io",
    kind: "SinglePage",
    moduleUrl: "",
    name: "pg1",
  });
  assert.equal(box.childElementCount, 1);
  assert.equal(box.firstElementChild.kind, "SinglePage");
  disposeNoIo();

  // With IntersectionObserver: whitespace #halo-comment=%20 ignored, hashchange #halo-comment mounts & scrolls, IO triggers once
  box.innerHTML = "";
  let ioCallback;
  window.IntersectionObserver = class {
    constructor(cb) {
      ioCallback = cb;
    }
    observe() {}
    disconnect() {}
  };
  window.location.hash = "#halo-comment=%20";
  const disposeIo = observePostComments(main, { containerId: "comment-io", moduleUrl: "", name: "p1" });
  assert.equal(box.childElementCount, 0);
  ioCallback([{ isIntersecting: false }]);
  assert.equal(box.childElementCount, 0);
  window.location.hash = "#halo-comment";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(box.childElementCount, 1);
  ioCallback([{ isIntersecting: true }]);
  assert.equal(box.childElementCount, 1);
  disposeIo();
  window.location.hash = "";
  window.IntersectionObserver = origIO;
  box.remove();
});

test("runtime handles BFCache restore, scroll eviction, hash fallback, error retry cancel, and comment failure", async (t) => {
  const main = document.getElementById("main");
  main.scrollTo = ({ top }) => {
    main.scrollTop = top;
  };
  main.classList.add("loading");
  main.setAttribute("aria-busy", "true");

  // Non-persisted pageshow ignored; persisted clears loading & aria-busy
  window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: false }));
  assert.equal(main.hasAttribute("aria-busy"), true);
  window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: true }));
  assert.equal(main.hasAttribute("aria-busy"), false);
  assert.equal(main.classList.contains("loading"), false);

  // Scroll LRU eviction (>100 entries) & same-document hash scrolling with malformed percent-encoding + <a name>
  for (let i = 0; i < 105; i += 1) {
    main.scrollTop = i;
    document.dispatchEvent(
      new CustomEvent(NAVIGATION_START_EVENT, {
        detail: { focus: false, fromEntryKey: `k-${i}`, history: false, targetEntryKey: `k-${i + 1}`, targetUrl: "/" },
      }),
    );
  }
  const named = Object.assign(document.createElement("a"), { name: "named-anchor" });
  named.scrollIntoView = () => {};
  const commentDiv = document.createElement("div");
  commentDiv.className = "terminal-comments";
  const cBox = Object.assign(document.createElement("div"), { id: "comment-live" });
  cBox.scrollIntoView = () => {};
  commentDiv.append(cBox);
  const rawImg = Object.assign(document.createElement("img"), { className: "lozad" });
  rawImg.dataset.src = "   ";
  const loadedImg = Object.assign(document.createElement("img"), { className: "lozad" });
  loadedImg.dataset.src = "/a.png";
  loadedImg.dataset.loaded = "true";
  main.append(named, commentDiv, rawImg, loadedImg);

  // Same-entry #halo-comment scrolls immediately; different-entry returns early
  window.location.hash = "#halo-comment";
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SAME_DOCUMENT_EVENT, {
      detail: {
        focus: true,
        fromEntryKey: "same",
        history: false,
        targetEntryKey: "same",
        targetUrl: "/#halo-comment",
      },
    }),
  );
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SAME_DOCUMENT_EVENT, {
      detail: { focus: false, fromEntryKey: "a", history: false, targetEntryKey: "b", targetUrl: "/#halo-comment" },
    }),
  );

  // Named anchor + malformed URI hash fallback
  window.location.hash = "#named-anchor";
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SAME_DOCUMENT_EVENT, {
      detail: { focus: true, fromEntryKey: "x", history: false, targetEntryKey: "y", targetUrl: "/#named-anchor" },
    }),
  );
  await new Promise((r) => window.requestAnimationFrame(r));
  window.location.hash = "#%E0%A4%A";
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SAME_DOCUMENT_EVENT, {
      detail: { focus: false, fromEntryKey: "y", history: false, targetEntryKey: "z", targetUrl: "/#%E0%A4%A" },
    }),
  );
  await new Promise((r) => window.requestAnimationFrame(r));
  window.location.hash = "";

  // NAVIGATION_SUCCESS with failing comment module logs warning without blocking aria-busy
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_SUCCESS_EVENT, {
      detail: {
        focus: true,
        fromEntryKey: "k-104",
        history: true,
        pageData: { pageType: "post", urls: { home: "/" } },
        postComments: { containerId: "comment-live", moduleUrl: "data:text/javascript,export const x=1;", name: "p1" },
        targetEntryKey: "k-104",
        targetUrl: "/post-1",
      },
    }),
  );
  assert.equal(main.hasAttribute("aria-busy"), false);
  await new Promise((r) => setTimeout(r, 15));

  // NAVIGATION_ERROR retry cancelled if superseded by NAVIGATION_START, and ignored with empty targetUrl
  const reloads = [];
  const onReload = (e) => reloads.push(e.detail.targetUrl);
  document.addEventListener(NAVIGATION_FULL_RELOAD_EVENT, onReload);
  t.after(() => document.removeEventListener(NAVIGATION_FULL_RELOAD_EVENT, onReload));
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_ERROR_EVENT, {
      detail: {
        error: new Error("net"),
        focus: false,
        fromEntryKey: "1",
        history: false,
        targetEntryKey: "2",
        targetUrl: "/retry",
      },
    }),
  );
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_START_EVENT, {
      detail: { focus: false, fromEntryKey: "2", history: false, targetEntryKey: "3", targetUrl: "/other" },
    }),
  );
  await new Promise((r) => window.requestAnimationFrame(r));
  assert.equal(reloads.length, 0);
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_ERROR_EVENT, {
      detail: {
        error: new Error("empty"),
        focus: false,
        fromEntryKey: "3",
        history: false,
        targetEntryKey: "4",
        targetUrl: "",
      },
    }),
  );

  // Full reload flag suppresses subsequent error/same-document/success events until pageshow persisted
  document.dispatchEvent(new CustomEvent(NAVIGATION_FULL_RELOAD_EVENT, { detail: { targetUrl: "/logout" } }));
  document.dispatchEvent(
    new CustomEvent(NAVIGATION_ERROR_EVENT, {
      detail: {
        error: new Error("ignored"),
        focus: false,
        fromEntryKey: "4",
        history: false,
        targetEntryKey: "5",
        targetUrl: "/x",
      },
    }),
  );
  window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: true }));
  focusNavigationContext({ focus: false, fromEntryKey: "1", history: false, targetEntryKey: "2", targetUrl: "/" });
  named.remove();
  commentDiv.remove();
  rawImg.remove();
  loadedImg.remove();
});

test("page-data handles malformed JSON, archives flattening, DOM record dedup, and API error cases", async (t) => {
  const host = document.createElement("div");
  host.innerHTML = '<script id="halo-page-data" type="application/json">{bad json</script>';
  assert.equal(readPageDataFromDocument(host), null);
  host.innerHTML = '<div id="halo-page-data">{}</div>';
  assert.equal(readPageDataFromDocument(host), null);
  assert.equal(syncHaloDataFromDocument(null), undefined);

  const arch = syncHaloDataFromDocument({
    categories: [{ metadata: { name: "c1" }, spec: { slug: "dev" }, status: { permalink: "/topics/dev/" } }],
    currentPosts: [
      { metadata: { name: "direct" } },
      { months: [{ posts: [{ metadata: { name: "nested" } }, "skip"] }, null] },
      "bad",
    ],
    pageType: "archives",
    tags: [{ metadata: { name: "t1" }, spec: { slug: "js" }, status: { permalink: "/custom" } }],
    user: 123,
  });
  assert.equal(arch.currentPosts.length, 2);
  assert.equal(arch.urls.categories, "/topics");
  assert.equal(arch.urls.tags, "/tags");
  assert.equal(arch.user, "guest");
  assert.equal(syncHaloDataFromDocument({ currentPosts: "nope", pageType: "weird" }).pageType, "unknown");

  // DOM record reading & dedup
  const main = document.getElementById("main");
  const baseCount = syncHaloDataFromDocument({ pageType: "tag" }).currentPosts.length;
  const r1 = document.createElement("div");
  r1.dataset.postRecord = "";
  r1.dataset.postName = "dup-unique";
  const r2 = r1.cloneNode(true);
  const emptyRec = document.createElement("div");
  emptyRec.dataset.postRecord = "";
  main.append(r1, r2, emptyRec);
  assert.equal(syncHaloDataFromDocument({ pageType: "tag" }).currentPosts.length, baseCount + 1);
  r1.remove();
  r2.remove();
  emptyRec.remove();

  // API error branches & stale rejection dropped after epoch invalidation
  t.mock.method(globalThis, "fetch", async () => new Response("err", { status: 503 }));
  await assert.rejects(fetchRecentHomePosts(), /HTTP 503/);
  t.mock.method(globalThis, "fetch", async () => Response.json({ notItems: [] }));
  await assert.rejects(fetchRecentHomePosts(), /items array/);

  let rejectStale;
  window.history.replaceState({}, "", "/");
  syncHaloDataFromDocument({ currentPosts: [{ metadata: { name: "a" } }], pageType: "index", urls: { home: "/" } });
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((_res, rej) => {
        rejectStale = rej;
      }),
  );
  const req = ensureHomePostsLoaded();
  syncHaloDataFromDocument({ currentPosts: [{ metadata: { name: "b" } }], pageType: "index", urls: { home: "/" } });
  rejectStale(new Error("late failure"));
  assert.equal((await req)[0].metadata.name, "b");
});

test("PartialPageNavigator handles prefetch TTL/LRU/filters, popstate skip, fetch failures, and mailto", async (t) => {
  const env = installDom(
    '<!doctype html><html><head><title>Home</title></head><body><main id="main"><a id="a-same" href="#s">s</a><a id="a-blank" href="/x" target="_blank">b</a><a id="a-noswup" href="/x" data-no-swup>n</a><a id="a-dl" href="/x" download>d</a><script id="halo-page-data" type="application/json">{"pageType":"index"}</script></main></body></html>',
    "https://blog.example.com/",
  );
  t.after(() => env.restore());
  const assigned = [];
  const nav = new PartialPageNavigator((u) => assigned.push(u.href));
  nav.start();
  nav.start(); // idempotent

  // Prefetch filters: Save-Data, download, target=_blank, data-no-swup, same-document
  let fetchCount = 0;
  let now = 10_000;
  t.mock.method(Date, "now", () => now);
  const fetchPage = t.mock.method(globalThis, "fetch", async (u) => {
    fetchCount += 1;
    const href = String(u);
    if (href.includes("404")) return new Response("", { status: 404, headers: { "content-type": "text/html" } });
    if (href.includes("json"))
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    if (href.includes("redir")) return pageResponse("<html></html>", "https://blog.example.com/login");
    if (href.includes("err")) throw new Error("offline");
    if (href.includes("nomain")) return pageResponse("<html><head><title>T</title></head><body></body></html>", href);
    if (href.includes("nodata"))
      return pageResponse("<html><head><title>T</title></head><body><main id='main'></main></body></html>", href);
    return pageResponse(
      `<html><head><title>P</title></head><body><main id="main"><script id="halo-page-data" type="application/json">{"pageType":"archives"}</script></main></body></html>`,
      href,
    );
  });

  Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
  const goodA = Object.assign(document.createElement("a"), { href: "/p-1" });
  document.getElementById("main").append(goodA);
  goodA.dispatchEvent(new Event("pointerover", { bubbles: true }));
  delete navigator.connection;
  for (const id of ["a-same", "a-blank", "a-noswup", "a-dl"]) {
    document.getElementById(id).dispatchEvent(new Event("pointerover", { bubbles: true }));
  }
  assert.equal(fetchCount, 0);

  // Prefetch error/rejection/TTL/LRU eviction (>8 entries)
  assert.equal(await nav.prefetch(new URL("https://blog.example.com/404")), null);
  assert.equal(await nav.prefetch(new URL("https://blog.example.com/json")), null);
  assert.equal(await nav.prefetch(new URL("https://blog.example.com/redir")), null);
  assert.equal(await nav.prefetch(new URL("https://blog.example.com/err")), null);
  for (let i = 0; i < 10; i += 1) {
    assert.ok(await nav.prefetch(new URL(`https://blog.example.com/lru-${i}`)));
  }
  const beforeHit = fetchCount;
  assert.ok(await nav.prefetch(new URL("https://blog.example.com/lru-9")));
  assert.equal(fetchCount, beforeHit);
  // Expire TTL then navigate -> re-fetches cleanly
  now += 20_000;
  const ok = new Promise((r) => document.addEventListener(NAVIGATION_SUCCESS_EVENT, r, { once: true }));
  nav.navigate(new URL("https://blog.example.com/lru-9"));
  await ok;
  assert.equal(fetchCount, beforeHit + 1);
  const [, init] = fetchPage.mock.calls.at(-1).arguments;
  const headers = new Headers(init.headers);
  assert.equal(init.cache, "no-cache");
  assert.equal(headers.get("Cache-Control"), "no-cache");
  assert.equal(headers.get("X-Requested-With"), "swup");
  assert.match(headers.get("Accept"), /text\/html/);
  assert.equal(init.signal.aborted, false);

  // fetch:request / content:replace error branches trigger NAVIGATION_ERROR
  for (const path of ["/404", "/json", "/redir", "/nomain", "/nodata"]) {
    const errEv = new Promise((r) => document.addEventListener(NAVIGATION_ERROR_EVENT, r, { once: true }));
    nav.navigate(new URL(`https://blog.example.com${path}`));
    await errEv;
  }

  // popstate same-document & excluded path + pageshow persisted recovery
  window.history.pushState({}, "", "/lru-9#h1");
  const sameEv = new Promise((r) => document.addEventListener(NAVIGATION_SAME_DOCUMENT_EVENT, r, { once: true }));
  window.dispatchEvent(new window.PopStateEvent("popstate"));
  await sameEv;
  window.history.pushState({}, "", "/login");
  window.dispatchEvent(new window.PopStateEvent("popstate"));
  assert.equal(assigned.at(-1), "https://blog.example.com/login");
  // Duplicate navigateFully is no-op until BFCache pageshow
  nav.navigateFully(new URL("https://blog.example.com/logout"));
  assert.equal(assigned.length, 1);
  window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: false }));
  nav.navigate(new URL("https://blog.example.com/ignored"));
  window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted: true }));

  // Non-HTTP mailto full reload branch
  assert.equal(navigateWithFullReload("mailto:test@example.com"), true);
  nav.stop();
});
