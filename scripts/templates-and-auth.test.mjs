import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installDom } from "./dom-test-helpers.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const LIST_ROUTES = [
  "templates/index.html",
  "templates/categories.html",
  "templates/category.html",
  "templates/tags.html",
  "templates/tag.html",
  "templates/archives.html",
  "templates/author.html",
];

test("public routes, shared layout, #halo-page-data, comments, and responsive frames uphold contracts", () => {
  const publicLayout = read("templates/layout.html");
  assert.match(publicLayout, /th:fragment="html \(head, content\)"/);
  assert.match(publicLayout, /<halo:footer\s*\/>/);

  for (const path of [...LIST_ROUTES, "templates/post.html", "templates/page.html"]) {
    const tpl = read(path);
    assert.match(tpl, /th:replace="~\{modules\/layout :: html\(content = ~\{::content\}\)\}"/, path);
  }
  for (const path of LIST_ROUTES) {
    const tpl = read(path);
    assert.match(tpl, /x-data="fileListNav"/, path);
    assert.doesNotMatch(tpl, /data-navigation="full"/, path);
  }

  const shell = read("templates/modules/layout.html");
  const payload = shell.match(/<script\b[^>]*\bid="halo-page-data"[\s\S]*?<\/script>/)?.[0] ?? "";
  for (const key of [
    "categories",
    "currentAuthor",
    "currentCategory",
    "currentPage",
    "currentPost",
    "currentPosts",
    "currentTag",
    "nextPost",
    "pageType",
    "pagination",
    "prevPost",
    "tags",
    "urls",
    "user",
  ]) {
    assert.match(payload, new RegExp(`"${key}"\\s*:`), key);
  }
  assert.match(shell, /id="navigation-announcer"[\s\S]*aria-live="polite"/);
  assert.match(shell, /readerMode=\$\{post != null or singlePage != null\}/);

  const post = read("templates/post.html");
  assert.match(post, /x-data="postViewer"[\s\S]*READ_PROGRESS[\s\S]*terminal-adjacent-posts/);
  assert.match(post, /<halo:comment\s+group="content\.halo\.run"\s+kind="Post"/);
  assert.match(read("templates/page.html"), /<halo:comment\s+group="content\.halo\.run"\s+kind="SinglePage"/);

  const err = read("templates/error/error.html");
  assert.doesNotMatch(err, /modules\/layout|\$\{error\.(?:detail|title)\}/);
  assert.match(err, /error\.status == 404[\s\S]*error\.status >= 500/);

  assert.match(read("src/styles/base.css"), /\.terminal-viewport\s*\{[\s\S]*100dvh/);
  assert.match(read("src/styles/content.css"), /\.terminal-content shiki-code[\s\S]*overflow-x:\s*auto/);
  assert.match(
    read("src/styles/layout.css"),
    /\.terminal-frame\s*\{[^}]*max-inline-size:\s*var\(--terminal-page-width\)/,
  );
  assert.match(read("templates/modules/file-list.html"), /\bdata-post-record\b/);
});

test("gateway auth templates, signup email verification, and social remember-me sync", async () => {
  const gwLayout = read("templates/gateway_fragments/layout.html");
  assert.match(gwLayout, /th:fragment="layout\s*\(title,\s*head,\s*body\)"/);
  assert.match(gwLayout, /modules\/theme-style :: palette/);

  const login = read("templates/gateway_fragments/login.html");
  assert.match(
    login,
    /authProvider\.metadata\.name == 'passkey' and pluginFinder\.available\('auth-passkey', '2\.0\.0'\)/,
  );
  assert.match(read("templates/gateway_fragments/common.html"), /altcha\.i18n\.min\.js/);

  // Signup verification script runtime behavior
  const signup = read("templates/gateway_fragments/terminal_signup.html");
  const verifyScript = [...signup.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("throwRequestFailure"))
    .replace(/altchaEnabled\s*=\s*\[\[\$\{[^\n]+\]\];/, "altchaEnabled = false;");

  const env1 = installDom(
    '<!doctype html><html><body><input id="email" value=" sky@example.com "><button id="emailCodeSendButton"></button></body></html>',
  );
  try {
    let sendFn;
    window.Response = globalThis.Response;
    window.requestAltchaChallengeResult = async () => "";
    window.sendVerificationCode = (_btn, cb) => (sendFn = cb);
    window.eval(verifyScript);

    window.fetch = async () =>
      new Response(JSON.stringify({ message: "受限" }), {
        headers: { "content-type": "application/json" },
        status: 429,
      });
    await assert.rejects(sendFn, /受限/);

    let sentBody = "";
    window.fetch = async (_u, opts) => ((sentBody = opts.body), new Response(null, { status: 204 }));
    assert.equal((await sendFn()).status, 204);
    assert.deepEqual(JSON.parse(sentBody), { email: "sky@example.com" });
  } finally {
    env1.restore();
  }

  // Social auth remember-me synchronization
  const common = read("templates/gateway_fragments/common.html");
  const socialFrag = common.slice(
    common.indexOf('<div th:remove="tag" th:fragment="socialAuthProviders">'),
    common.indexOf('<div th:remove="tag" th:fragment="passwordResetMethods">'),
  );
  const socialScript = socialFrag.match(/<script>([\s\S]*?)<\/script>/)[1];
  const env2 = installDom(
    `<!doctype html><html><body><input type="checkbox" id="remember-me" checked>${socialFrag}</body></html>`,
  );
  try {
    const form = document.querySelector(".social-auth-provider-form");
    form.action = "/login/social/github";
    window.eval(socialScript);
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(new window.FormData(form).get("remember-me"), "true");
  } finally {
    env2.restore();
  }
});
