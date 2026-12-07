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
const { ensureHomePostsLoaded, fetchRecentHomePosts } = await import("../src/common/page-data.ts");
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
