import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

const environment = installDom(
  '<!doctype html><html lang="zh-CN"><head><title>PBT</title></head><body><main id="main"><div id="viewer" x-data="postViewer"><article class="terminal-content" id="art"></article></div></main></body></html>',
  "https://blog.example.com/?preview-theme=theme-sky-blog-2",
);

const Alpine = (await import("../src/common/alpine.ts")).default;
const { headNavigationContractChanged, syncPageMetadata } = await import("../src/common/head-contract.ts");
const { isPartialNavigationCandidate, isSameDocumentUrl, resolveNavigationUrl, withoutHash } =
  await import("../src/common/navigation-policy.ts");
const { NAVIGATION_COMPLETE_EVENT, NAVIGATION_START_EVENT, NAVIGATION_SUCCESS_EVENT, PartialPageNavigator } =
  await import("../src/common/navigation.ts");
const { ensureHomePostsLoaded, syncHaloDataFromDocument } = await import("../src/common/page-data.ts");
const { findPostComments, findPostTracker } = await import("../src/common/post-navigation.ts");
const { dispatchPageReady } = await import("../src/common/runtime-events.ts");
const { getParentPath, mapPostsToDirectoryEntries, normalizePath, resolvePath } =
  await import("../src/common/virtual-fs.ts");
const { getArticleToc } = await import("../src/features/article-tools.ts");
const { registerAsciiTitleComponent } = await import("../src/features/ascii-title.ts");
const { getSuggestions } = await import("../src/features/autocomplete.ts");
const { initCodeBlocks } = await import("../src/features/code-blocks.ts");
const { dispatchCommand } = await import("../src/features/commands.ts");
const { initContinuity, resetContinuityForTests } = await import("../src/features/continuity.ts");
const { registerPostViewerComponent } = await import("../src/features/post-viewer.ts");

registerPostViewerComponent();
registerAsciiTitleComponent();
initContinuity();
Alpine.start();
await Promise.resolve();

test.after(() => {
  resetContinuityForTests();
  Alpine.destroyTree(document.body);
  Alpine.stopObservingMutations();
  environment.restore();
});

// ── Zero-dependency deterministic PRNG & shrinking QuickCheck engine ──
function createRng(seed = 0x5ee140) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    bool: () => next() < 0.5,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    str: (alphabet, maxLen = 12) => {
      const len = Math.floor(next() * (maxLen + 1));
      let out = "";
      for (let i = 0; i < len; i += 1) out += alphabet[Math.floor(next() * alphabet.length)];
      return out;
    },
  };
}

async function forAll(name, gen, shrink, prop, runs = 250, seed = 0x5ee140) {
  const rng = createRng(seed);
  for (let run = 0; run < runs; run += 1) {
    let sample = gen(rng, run);
    try {
      await prop(sample);
    } catch (err) {
      let best = sample;
      let bestErr = err;
      for (const candidate of shrink ? shrink(best) : []) {
        try {
          await prop(candidate);
        } catch (shrunkErr) {
          best = candidate;
          bestErr = shrunkErr;
        }
      }
      throw new Error(`[PBT ${name}] Counterexample on run #${run}: ${JSON.stringify(best)}\n${bestErr.message}`, {
        cause: err,
      });
    }
  }
}

const shrinkString = (s) =>
  typeof s === "string" && s.length > 0 ? ["", s.slice(0, s.length >> 1), s.slice(1), s.slice(0, -1)] : [];

test("Property 1 [I1, I2, Bug C3]: virtual-fs path algebra satisfies root confinement, idempotence, and parent convergence", async () => {
  const tokens = [
    "~",
    "~/blog",
    "~/blogger",
    "~/blog..",
    "",
    ".",
    "..",
    "categories",
    "tags",
    "中文",
    "a#b%20",
    "slug-1",
  ];
  await forAll(
    "vfs-path-algebra",
    (rng) => Array.from({ length: rng.int(1, 7) }, () => rng.pick(tokens)).join(rng.pick(["/", "//"])),
    shrinkString,
    (raw) => {
      const norm = normalizePath(raw);
      assert.ok(norm === "~/blog" || norm.startsWith("~/blog/"), `Root escaped: ${norm}`);
      assert.equal(normalizePath(norm), norm, "Not idempotent");
      const segs = norm.split("/");
      assert.ok(
        segs.every((s) => s.length > 0 && s !== "." && s !== ".."),
        `Dirty segments: ${norm}`,
      );
      assert.equal(resolvePath("..", norm), getParentPath(norm));
      assert.equal(getParentPath(`${norm}/`), getParentPath(norm), "Trailing slash broke getParentPath (C11)");
      assert.equal(getParentPath(raw), getParentPath(norm), "Unnormalized input broke getParentPath (C11)");
      assert.equal(resolvePath("~notes", "~/blog/categories/dev"), "~/blog/categories/dev/~notes");
      let cur = norm;
      for (let i = 0; i < segs.length; i += 1) cur = getParentPath(cur);
      assert.equal(cur, "~/blog", "Parent walk failed to converge to ~/blog");
    },
    500,
  );
});

test("Property 2 [I3, Bugs C2, C10]: arbitrary slash/dot/tilde/whitespace/Unicode post titles round-trip across autocomplete -> cd & ls", async () => {
  const chars = "abcXYZ0123/-_ #%中文.~";
  const edgeNames = [".", "..", "~", "   ", "A  B", "~notes", "CI/CD 实践"];
  await forAll(
    "vfs-completion-roundtrip",
    (rng) =>
      Array.from({ length: rng.int(1, 6) }, (_, i) => ({
        metadata: { name: rng.bool() ? `meta-${i}` : null },
        spec: {
          slug: rng.bool() ? (rng.int(0, 3) === 0 ? rng.pick(edgeNames) : rng.str(chars, 10)) : null,
          title: rng.int(0, 3) === 0 ? rng.pick(edgeNames) : rng.str(chars, 12) || `Post ${i}`,
        },
        status: { permalink: `/archives/p-${i}` },
      })),
    (posts) => (posts.length > 1 ? [posts.slice(0, 1)] : []),
    async (posts) => {
      window.haloData = {
        categories: [],
        categoriesLoaded: true,
        currentPosts: posts,
        homePosts: posts,
        pageType: "index",
        tags: [],
        tagsLoaded: true,
        urls: { archives: "/archives", categories: "/categories", home: "/", tags: "/tags" },
        user: "sky",
      };
      const entries = mapPostsToDirectoryEntries(posts);
      const suggestions = getSuggestions("cd ", "~/blog");
      for (const entry of entries) {
        assert.equal(entry.slug.includes("/"), false, `Unsanitized slash in slug: ${entry.slug}`);
        assert.ok(![".", "..", "~", ""].includes(entry.slug), `Unsafe path-alias slug: ${entry.slug}`);
        assert.ok(suggestions.includes(`cd ${entry.slug}`), `Missing suggestion for ${entry.slug}`);
        const cdRes = await dispatchCommand("cd", entry.slug, "~/blog");
        assert.ok(cdRes.navigate?.startsWith("/archives/p-"), `cd failed for ${entry.slug}: ${JSON.stringify(cdRes)}`);
        const lsRes = await dispatchCommand("ls", entry.slug, "~/blog");
        assert.doesNotMatch(lsRes.output ?? "", /No such file or directory/);
      }
    },
    200,
  );
});

test("Property 3 [I4, Bug SVG/obfuscated protocol]: URL safety policy blocks all obfuscated executable schemes in HTML & SVG", async () => {
  const badSchemes = [
    "javascript:",
    "JaVaScRiPt:",
    " \t\njavascript:",
    "data:text/html,",
    "vbscript:",
    "file://",
    "blob:https://blog.example.com/",
  ];
  const goodInputs = [
    "/posts/a",
    "/archives?page=2",
    "#toc-1",
    "mailto:a@b.co",
    "tel:123",
    "https://external.example/x",
    "/login",
    "/signup/2",
  ];
  await forAll(
    "url-protocol-safety",
    (rng) => ({
      isSvg: rng.bool(),
      raw: rng.bool() ? `${rng.pick(badSchemes)}${rng.str("abc1()", 6)}` : rng.pick(goodInputs),
    }),
    null,
    ({ isSvg, raw }) => {
      const base = new URL("https://blog.example.com/?preview-theme=theme-sky-blog-2");
      const resolved = resolveNavigationUrl(raw, base);
      const trimmedLower = Array.from(raw)
        .filter((ch) => ch.charCodeAt(0) > 32)
        .join("")
        .toLowerCase();
      const isBad = ["javascript:", "data:", "vbscript:", "file:", "blob:"].some((p) => trimmedLower.startsWith(p));
      if (isBad) {
        assert.equal(resolved, null);
        const nav = new PartialPageNavigator(() => {});
        nav.start();
        try {
          document.getElementById("main").innerHTML = isSvg
            ? `<svg><a id="t" xlink:href="${raw.replaceAll('"', "")}"><text>x</text></a></svg>`
            : `<a id="t" href="${raw.replaceAll('"', "")}">x</a>`;
          const ev = new MouseEvent("click", { bubbles: true, button: 0, cancelable: true });
          document.getElementById("t").dispatchEvent(ev);
          assert.equal(ev.defaultPrevented, true);
        } finally {
          nav.stop();
        }
      } else {
        assert.ok(resolved);
        if (
          resolved.origin !== base.origin ||
          resolved.pathname.startsWith("/login") ||
          resolved.pathname.startsWith("/signup")
        ) {
          assert.equal(isPartialNavigationCandidate(resolved, base), false);
        } else {
          assert.equal(isPartialNavigationCandidate(resolved, base), true);
          assert.equal(isSameDocumentUrl(resolved, new URL(`${withoutHash(resolved)}#other`)), true);
        }
      }
    },
    250,
  );
});

test("Property 4 [I5, Bugs C1, C6, Swup visit:fail lock]: navigation state machine preserves source URL, exact history depth, download pass-through, and fail recovery", async () => {
  const ops = ["hash1", "hash2", "sameHash", "abortSlowWithHash", "fail500", "download"];
  await forAll(
    "navigation-history-machine",
    (rng) => Array.from({ length: rng.int(2, 6) }, () => rng.pick(ops)),
    (seq) => (seq.length > 1 ? [seq.slice(0, -1)] : []),
    async (trace) => {
      const sourceHref = "https://blog.example.com/archives?preview-theme=theme-sky-blog-2";
      window.history.replaceState({}, "", sourceHref);
      document.head.innerHTML = "<title>Archives</title>";
      document.body.innerHTML =
        '<main id="main"><a id="dl" href="/f.html" download="f.html">DL</a><a id="h1" href="#s1">1</a><a id="h2" href="#s2">2</a></main>';
      window.haloData = { pageType: "archives", user: "guest" };

      const nav = new PartialPageNavigator(() => {});
      nav.start();
      try {
        globalThis.fetch = async (url) => {
          const r = new Response(
            '<!doctype html><html><head><title>Art</title></head><body><main id="main"><a id="dl" href="/f.html" download="f.html">DL</a><a id="h1" href="#s1">1</a><a id="h2" href="#s2">2</a><script id="halo-page-data" type="application/json">{"pageType":"post","user":"guest"}</script></main></body></html>',
            { headers: { "content-type": "text/html" } },
          );
          Object.defineProperty(r, "url", { value: String(url) });
          return r;
        };
        const firstDone = new Promise((r) => document.addEventListener(NAVIGATION_SUCCESS_EVENT, r, { once: true }));
        nav.navigate(new URL("https://blog.example.com/article?preview-theme=theme-sky-blog-2"));
        await firstDone;

        let expectedDepth = 1;
        let currentHash = "";
        for (const op of trace) {
          if (op === "download") {
            const click = new MouseEvent("click", { bubbles: true, button: 0, cancelable: true });
            document.getElementById("dl").dispatchEvent(click);
            assert.equal(click.defaultPrevented, false);
          } else if (op === "fail500") {
            globalThis.fetch = async () => {
              throw new Error("offline");
            };
            const errDone = new Promise((r) => document.addEventListener(NAVIGATION_COMPLETE_EVENT, r, { once: true }));
            nav.navigate(new URL("https://blog.example.com/broken?preview-theme=theme-sky-blog-2"));
            await errDone;
            await Promise.resolve();
            document
              .getElementById("h1")
              .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
            currentHash = "#s1";
            expectedDepth += 1;
          } else if (op === "abortSlowWithHash") {
            let notifyFetch;
            const fetched = new Promise((r) => (notifyFetch = r));
            globalThis.fetch = (_u, opts) => {
              notifyFetch();
              return new Promise((_res, rej) => {
                opts?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")), {
                  once: true,
                });
              });
            };
            nav.navigate(new URL("https://blog.example.com/slow?preview-theme=theme-sky-blog-2"));
            await fetched;
            document
              .getElementById("h1")
              .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
            currentHash = "#s1";
            expectedDepth += 1;
          } else {
            const targetHash = op === "hash1" ? "#s1" : op === "hash2" ? "#s2" : currentHash || "#s1";
            if (targetHash !== currentHash) expectedDepth += 1;
            document
              .getElementById(targetHash === "#s1" ? "h1" : "h2")
              .dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, cancelable: true }));
            currentHash = targetHash;
          }
          assert.equal(window.history.state.themePreviousUrl, sourceHref);
          assert.equal(window.history.state.themeSourceHistoryDepth, expectedDepth);
        }
      } finally {
        await new Promise((r) => setTimeout(r, 0));
        nav.stop();
      }
    },
    50,
  );
});

test("Property 5 [I6, Bug head/auth contract]: head contract is invariant under metadata/nonce/inert-style permutations and sensitive to executable diffs", async () => {
  await forAll(
    "head-contract-equivalence",
    (rng) => ({
      addInertStyle: rng.bool(),
      changeScript: rng.bool(),
      changeThemeStyle: rng.bool(),
      desc: rng.str("abc ", 10),
      nonceA: rng.str("0123456789abcdef", 8),
      nonceB: rng.str("0123456789abcdef", 8),
    }),
    null,
    ({ addInertStyle, changeScript, changeThemeStyle, desc, nonceA, nonceB }) => {
      document.head.innerHTML = `<title>A</title><meta name="description" content="old"><script src="/main.js" nonce="${nonceA}"></script><style data-theme-navigation-style>:root{--a:1}</style>${addInertStyle ? "<style>.inert{color:red}</style>" : ""}`;
      const nextDoc = new DOMParser().parseFromString(
        `<!doctype html><html><head><title>B</title><meta name="description" content="${desc}"><link rel="canonical" href="/b"><script src="${changeScript ? "/other.js" : "/main.js"}" nonce="${nonceB}"></script><style data-theme-navigation-style>:root{--a:${changeThemeStyle ? 2 : 1}}</style></head><body></body></html>`,
        "text/html",
      );
      const changed = headNavigationContractChanged(
        nextDoc,
        new URL("https://blog.example.com/b"),
        new URL("https://blog.example.com/a"),
      );
      assert.equal(changed, changeScript || changeThemeStyle);
      if (!changed) {
        syncPageMetadata(nextDoc);
        assert.equal(document.querySelector('meta[name="description"]')?.getAttribute("content"), desc);
      }
    },
    250,
  );
});

test("Property 6 [I7, Bug page-data prefix coherence]: homePosts cache stays coherent across canonical home, pagination, and API failures", async () => {
  const mkPost = (k, title = `T${k}`) => ({
    metadata: { name: `p${k}` },
    spec: { slug: `s${k}`, title },
    status: { permalink: `/p/${k}` },
  });
  await forAll(
    "home-post-cache-coherence",
    (rng) =>
      Array.from({ length: rng.int(2, 6) }, () => ({
        kind: rng.pick(["homeSame", "homeEdit", "page2", "apiOk", "apiFail"]),
        titleMod: rng.str("xyz", 4),
      })),
    null,
    async (steps) => {
      window.history.replaceState({}, "", "/");
      const base5 = [mkPost(1), mkPost(2), mkPost(3), mkPost(4), mkPost(5)];
      syncHaloDataFromDocument({ currentPosts: base5.slice(0, 2), pageType: "index", urls: { home: "/" } });
      for (const step of steps) {
        if (step.kind === "apiOk") {
          globalThis.fetch = async () => Response.json({ items: base5 });
          const res = await ensureHomePostsLoaded();
          assert.ok(res.length >= 2);
        } else if (step.kind === "apiFail") {
          const before = [...(window.haloData?.homePosts ?? [])];
          globalThis.fetch = async () => {
            throw new Error("net");
          };
          const res = await ensureHomePostsLoaded();
          assert.deepEqual(res, before);
        } else if (step.kind === "page2") {
          const before = [...(window.haloData?.homePosts ?? [])];
          window.history.replaceState({}, "", "/page/2");
          const d = syncHaloDataFromDocument({ currentPosts: [mkPost(99)], pageType: "index", urls: { home: "/" } });
          assert.deepEqual(d?.homePosts, before);
          window.history.replaceState({}, "", "/");
        } else if (step.kind === "homeSame") {
          const cur = (window.haloData?.homePosts ?? base5).slice(0, 2);
          const d = syncHaloDataFromDocument({ currentPosts: cur, pageType: "index", urls: { home: "/" } });
          assert.deepEqual(d?.homePosts.slice(0, cur.length), cur);
        } else {
          const edited = [mkPost(1, `Edited-${step.titleMod}`)];
          const d = syncHaloDataFromDocument({ currentPosts: edited, pageType: "index", urls: { home: "/" } });
          assert.deepEqual(d?.homePosts, edited);
        }
      }
    },
    100,
  );
  // C12: stale in-flight Content API response must not overwrite invalidated homePosts cache; slug/permalink drift invalidates
  let resolveStale;
  window.history.replaceState({}, "", "/");
  syncHaloDataFromDocument({ currentPosts: [mkPost(1)], pageType: "index", urls: { home: "/" } });
  globalThis.fetch = () => new Promise((r) => (resolveStale = r));
  const staleReq = ensureHomePostsLoaded();
  const freshPost = {
    metadata: { name: "p1" },
    spec: { slug: "s1-renamed", title: "T1" },
    status: { permalink: "/p/1-new" },
  };
  syncHaloDataFromDocument({ currentPosts: [freshPost], pageType: "index", urls: { home: "/" } });
  resolveStale(Response.json({ items: [mkPost(1), mkPost(2)] }));
  assert.deepEqual(await staleReq, [freshPost]);
  assert.deepEqual(window.haloData?.homePosts, [freshPost]);
  // Malformed home URL does not throw
  assert.ok(syncHaloDataFromDocument({ currentPosts: [freshPost], pageType: "index", urls: { home: "http://[" } }));
});

test("Property 7 [I8, Bugs C4, C5, C7, C8, C9]: TOC heading IDs are unique & disjoint from external IDs, and O(log N) scroll-spy equals O(N) oracle", async () => {
  document.body.innerHTML =
    '<main id="main"><div id="viewer" x-data="postViewer"><article class="terminal-content" id="art"></article></div></main>';
  Alpine.initTree(document.body);
  const viewer = Alpine.$data(document.getElementById("viewer"));
  const art = document.getElementById("art");
  const main = document.getElementById("main");
  main.getBoundingClientRect = () => ({ top: 0 });
  Object.defineProperty(main, "clientHeight", { configurable: true, value: 600 });

  await forAll(
    "toc-uniqueness-and-scrollspy-oracle",
    (rng) => {
      let y = -rng.int(0, 500);
      return {
        activationScroll: rng.int(-150, 800),
        headings: Array.from({ length: rng.int(1, 24) }, (_, i) => {
          y += rng.int(16, 80);
          return {
            id: rng.pick(["", "intro", "sec", "main", "viewer", `toc-heading-${i + 1}`, "章节 #1%"]),
            level: rng.pick([1, 2, 3]),
            text: rng.pick(["Heading", "参数", " #Special% ", "   "]),
            top: y,
          };
        }),
        jumpArg: rng.pick(["1", "2", "0", "-3", "1abc", "2.5", " "]),
      };
    },
    null,
    async ({ activationScroll, headings, jumpArg }) => {
      art.innerHTML = "";
      const els = headings.map((h) => {
        const el = document.createElement(`h${h.level}`);
        if (h.id) el.id = h.id;
        el.textContent = h.text;
        el.getBoundingClientRect = () => ({ top: h.top - activationScroll });
        art.append(el);
        return { el, ...h };
      });

      const items = getArticleToc(art);
      const ids = items.map((i) => i.id);
      assert.equal(new Set(ids).size, ids.length, `Duplicate TOC IDs: ${JSON.stringify(ids)}`);
      for (const extId of ["main", "viewer", "art"]) {
        assert.ok(!ids.includes(extId), `TOC ID collided with external DOM element #${extId}`);
      }

      window.location.hash = "";
      viewer.updateToc(items);
      viewer.syncActiveHeading(0, 600, main);

      // Reference O(N) oracle
      const activationLine = Math.min(120, Math.max(32, 600 * 0.25));
      const nonBlankEls = els.filter((e) => e.text.trim().length > 0);
      let expectedId = "";
      for (const e of nonBlankEls) {
        if (e.el.getBoundingClientRect().top <= activationLine) expectedId = e.el.id;
      }
      if (!expectedId && nonBlankEls.length > 0 && nonBlankEls[0].el.getBoundingClientRect().top < 600) {
        expectedId = nonBlankEls[0].el.id;
      }
      assert.equal(viewer.activeHeadingId, expectedId);

      // Strict integer jump invariant (C5)
      window.haloData = { pageType: "post" };
      const jRes = await dispatchCommand("jump", jumpArg, "~/blog");
      if (!/^[1-9]\d*$/.test(jumpArg.trim())) {
        assert.equal(jRes.output, "jump: usage: jump <number>");
      }
    },
    200,
  );

  // C9: detaching a cached heading clears stale binary-search best before linear fallback
  art.innerHTML = '<h2 id="a">A</h2><h2 id="b">B</h2><h2 id="c">C</h2>';
  const [ha, hb, hc] = Array.from(art.querySelectorAll("h2"));
  ha.getBoundingClientRect = () => ({ top: 20 });
  hb.getBoundingClientRect = () => ({ top: 40 });
  hc.getBoundingClientRect = () => ({ top: 500 });
  viewer.updateToc(getArticleToc(art));
  ha.remove();
  hb.remove();
  hc.getBoundingClientRect = () => ({ top: 700 });
  viewer.syncActiveHeading(0, 600, main);
  assert.equal(viewer.activeHeadingId, "");
});

test("Property 8 [I9, Bug SinglePage/Post resource bijection]: tracker and comment validators enforce exact resource kind/plural bijection", async () => {
  await forAll(
    "plugin-resource-bijection",
    (rng) => ({
      expectedKind: rng.pick(["Post", "SinglePage"]),
      extraAttr: rng.bool(),
      htmlKind: rng.pick(["Post", "SinglePage"]),
      htmlPlural: rng.pick(["posts", "singlepages", "moments"]),
      sameName: rng.bool(),
      sameOrigin: rng.bool(),
    }),
    null,
    ({ expectedKind, extraAttr, htmlKind, htmlPlural, sameName, sameOrigin }) => {
      const expectedPlural = expectedKind === "Post" ? "posts" : "singlepages";
      const pageUrl = new URL("https://blog.example.com/item");
      const origin = sameOrigin ? "https://blog.example.com" : "https://evil.example";
      const targetName = sameName ? "res-1" : "res-2";

      const head = document.createElement("head");
      head.innerHTML = `<script src="${origin}/halo-tracker.js" data-group="content.halo.run" data-plural="${htmlPlural}" data-name="${targetName}" ${extraAttr ? 'data-extra="1"' : ""}></script>`;
      const tracker = findPostTracker(head, pageUrl, "res-1", expectedPlural);
      assert.equal(Boolean(tracker), sameOrigin && sameName && !extraAttr && htmlPlural === expectedPlural);

      const sec = document.createElement("section");
      sec.innerHTML = `<h2>C</h2><div id="comment-1"></div><script type="module">import { init } from "${origin}/plugins/PluginCommentWidget/assets/static/comment-widget.js"; init("#comment-1", { group: "content.halo.run", kind: "${htmlKind}", name: "${targetName}" });</script>`;
      const comments = findPostComments(sec, pageUrl, "res-1", expectedKind);
      assert.equal(Boolean(comments), sameOrigin && sameName && htmlKind === expectedKind);
    },
    250,
  );
});

test("Property 9 [I10, Bugs code-block idempotency, FLIP spatial bounds, ASCII stale gen]: UI transforms stay idempotent and bounded", async (t) => {
  await forAll(
    "codeblock-and-flip-bounds",
    (rng) => ({
      blocks: Array.from({ length: rng.int(1, 6) }, (_, i) => ({
        lang: rng.pick(["ts", "constructor", "toString", "valueOf", "rust", ""]),
        shiki: rng.bool(),
        text: `code_${i}_${rng.str("ab\n", 6)}`,
      })),
      passes: rng.int(1, 4),
      srcLeft: rng.int(-500, 1000),
      srcTop: rng.int(-800, 1200),
      srcH: rng.int(8, 80),
      tgtH: rng.int(12, 100),
    }),
    null,
    async ({ blocks, passes, srcH, srcLeft, srcTop, tgtH }) => {
      const main = document.getElementById("main");
      main.innerHTML = `<div class="terminal-content">${blocks
        .map((b) =>
          b.shiki
            ? `<shiki-code><pre><code>${b.text}</code></pre></shiki-code>`
            : `<pre data-language="${b.lang}"><code>${b.text}</code></pre>`,
        )
        .join("")}</div>`;
      for (let p = 0; p < passes; p += 1) initCodeBlocks(main);

      const rawPres = main.querySelectorAll(".terminal-content > pre");
      rawPres.forEach((pre) => {
        assert.equal(pre.querySelectorAll(".terminal-code-bar").length, 1);
        assert.doesNotMatch(pre.querySelector(".terminal-code-label")?.textContent ?? "", /\[native code\]/);
      });
      main
        .querySelectorAll("shiki-code pre")
        .forEach((pre) => assert.equal(pre.querySelectorAll(".terminal-code-bar").length, 0));

      // FLIP spatial clamp bounds: dx in [-48, 48], dy in [-360, 360], scale in [0.52, 1]
      main.innerHTML =
        '<ul><li class="home-file-row is-selected"><a id="rl" class="home-file-title" href="/p"><span>T</span></a></li></ul>';
      const rl = document.getElementById("rl");
      rl.querySelector("span").getBoundingClientRect = () => ({ height: srcH, left: srcLeft, top: srcTop, width: 100 });
      window.haloData = { pageType: "index" };
      document.dispatchEvent(
        new CustomEvent(NAVIGATION_START_EVENT, {
          detail: {
            focus: false,
            fromEntryKey: "a",
            history: false,
            targetEntryKey: "b",
            targetUrl: "https://blog.example.com/p",
            triggerElement: rl,
          },
        }),
      );

      main.innerHTML = '<article><h1 class="reader-title">T</h1></article>';
      const rt = main.querySelector(".reader-title");
      rt.getBoundingClientRect = () => ({ height: tgtH, left: 40, top: 80, width: 200 });
      let kf = null;
      rt.animate = (frames) => ((kf = frames), { cancel() {}, oncancel: null, onfinish: null });
      window.haloData = { currentPost: { permalink: "/p" }, pageType: "post" };
      dispatchPageReady({ pageType: "post" });
      await Alpine.nextTick();
      if (kf) {
        const m = kf[0].transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/);
        assert.ok(m);
        const [, dx, dy, sc] = m.map(Number);
        assert.ok(dx >= -48 && dx <= 48 && dy >= -360 && dy <= 360 && sc >= 0.52 && sc <= 1);
      }
    },
    120,
  );

  // ASCII title: <pre aria-hidden="true"> renders normally, and stale generation responses are discarded
  const origMatchMedia = window.matchMedia;
  const origFetch = globalThis.fetch;
  const standardFlf = readFileSync(new URL("../node_modules/figlet/fonts/Standard.flf", import.meta.url), "utf8");
  t.after(() => {
    window.matchMedia = origMatchMedia;
    globalThis.fetch = origFetch;
  });
  window.matchMedia = () => ({ addEventListener() {}, matches: true, removeEventListener() {} });

  globalThis.fetch = async () => new Response(standardFlf, { status: 200 });
  const visibleAscii = document.createElement("pre");
  visibleAscii.setAttribute("aria-hidden", "true");
  visibleAscii.setAttribute("x-data", "asciiTitle('SKY', 'Standard')");
  visibleAscii.setAttribute("x-text", "asciiArt");
  document.body.append(visibleAscii);
  Alpine.initTree(visibleAscii);
  await t.waitFor(() => assert.ok(visibleAscii.textContent.length > 5));
  Alpine.destroyTree(visibleAscii);
  visibleAscii.remove();

  let resolveStaleFetch;
  globalThis.fetch = () => new Promise((resolve) => (resolveStaleFetch = resolve));
  const staleAscii = document.createElement("pre");
  staleAscii.setAttribute("aria-hidden", "true");
  staleAscii.setAttribute("x-data", "asciiTitle('STALE', 'Slant')");
  staleAscii.setAttribute("x-text", "asciiArt");
  document.body.append(staleAscii);
  Alpine.initTree(staleAscii);
  const staleData = Alpine.$data(staleAscii);
  await t.waitFor(() => assert.ok(resolveStaleFetch));
  Alpine.destroyTree(staleAscii);
  staleAscii.remove();
  resolveStaleFetch(new Response(standardFlf, { status: 200 }));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(staleData.asciiArt, "");
});
