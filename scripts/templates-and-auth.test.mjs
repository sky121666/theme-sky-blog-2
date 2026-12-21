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

function unconditionalScript(template, marker) {
  const script = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, source]) => source.includes(marker));
  assert.ok(script, marker);
  return script[1];
}

test("signup allowlists agreement links, trims before submit and exposes accessible errors", (t) => {
  const signup = read("templates/gateway_fragments/terminal_signup.html");
  assert.match(signup, /th:each="page, status : \$\{agreementPages\}"/);
  assert.match(signup, /th:if="\$\{safeLink\}"\s+th:href="@\{\$\{rawLink\}\}"/);
  assert.match(signup, /id="signup-agreement-client-error"/);
  const pattern = signup.match(/rawLink\.matches\('([^']+)'\)/)?.[1];
  assert.ok(pattern?.startsWith("(?i)\\A") && pattern.endsWith("\\z"));
  // Translate Java's whole-input anchors and case flag to the JS equivalents.
  const safe = new RegExp("^" + pattern.slice(6, -2) + "$", "iu");
  for (const href of ["/terms", "https://example.com/terms", "HTTP://example.com"]) assert.ok(safe.test(href), href);
  for (const href of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "//example.com",
    "/\\example.com",
    "data:text/html,x",
    "/a b",
  ])
    assert.ok(!safe.test(href), href);
  const env = installDom(
    '<form id="signup-form"><input id="username" value="  sky  "><input id="displayName" value="  Sky Blog "><input type="checkbox" id="agreedToTerms" required checked><span id="signup-agreement-client-error" data-message="Agree first" hidden></span></form>',
  );
  t.after(() => env.restore());
  const form = document.querySelector("form");
  // Simulate ALTCHA registering a target-phase submit interceptor that stops propagation.
  let downstreamSubmits = 0;
  form.addEventListener("submit", (event) => {
    downstreamSubmits += 1;
    event.stopImmediatePropagation();
  });
  window.eval(unconditionalScript(signup, "signup-agreement-client-error"));
  const username = document.querySelector("#username"),
    agreement = document.querySelector("#agreedToTerms"),
    error = document.querySelector("#signup-agreement-client-error");
  const submit = () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(submit(), false);
  assert.equal(downstreamSubmits, 0);
  assert.equal(username.value, "sky");
  assert.equal(username.validity.customError, true);
  assert.equal(document.querySelector("#displayName").value, "Sky Blog");
  username.value = "  skyy  ";
  assert.equal(submit(), true);
  assert.equal(downstreamSubmits, 1);
  assert.equal(username.value, "skyy");
  agreement.checked = false;
  assert.equal(agreement.checkValidity(), false);
  assert.equal(error.hidden, false);
  assert.equal(error.textContent, "Agree first");
  assert.equal(agreement.getAttribute("aria-describedby"), error.id);
  agreement.checked = true;
  agreement.dispatchEvent(new Event("change"));
  assert.equal(error.hidden, true);
  assert.equal(error.textContent, "");
  assert.equal(agreement.hasAttribute("aria-invalid"), false);
});

test("unsupported passkeys disable delegated and provider activation", (t) => {
  const login = read("templates/gateway_fragments/login.html");
  assert.match(login, /data-passkey-trigger="delegated"/);
  const env = installDom(
    '<form id="login-form"><div id="passkey-warn" style="display:none"></div><a data-passkey-trigger="delegated" href="/key">Key</a><a data-passkey-trigger="provider" href="/login">Provider</a></form>',
  );
  t.after(() => env.restore());
  delete window.PublicKeyCredential;
  window.eval(unconditionalScript(login, "PublicKeyCredential"));
  document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.equal(document.querySelector("#passkey-warn").style.display, "block");
  for (const trigger of document.querySelectorAll("[data-passkey-trigger]")) {
    assert.equal(trigger.getAttribute("aria-disabled"), "true");
    assert.equal(trigger.hasAttribute("href"), false);
    const opts = { bubbles: true, cancelable: true };
    assert.equal(trigger.dispatchEvent(new MouseEvent("click", opts)), false);
    assert.equal(trigger.dispatchEvent(new KeyboardEvent("keydown", { ...opts, key: "Enter" })), false);
  }
});

test("gateway, lazy content, builder layout and plugin styles retain template contracts", () => {
  const gateway = read("templates/gateway_fragments/layout.html");
  assert.match(gateway, /actionCommand=.*'logout'\s*:\s*'auth'/);
  assert.equal(gateway.match(/<h1\b/g)?.length, 1);
  assert.match(gateway, /<h1 th:if="\$\{authPageType != null\}"/);
  assert.match(gateway, /<p th:if="\$\{authPageType == null\}"/);
  const lazy = read("templates/modules/lazy-content.html");
  assert.doesNotMatch(lazy, /T\(/);
  assert.ok(lazy.includes("script|style|textarea|template|noscript"));
  for (const route of ["post", "page"]) assert.match(read(`templates/${route}.html`), /modules\/lazy-content :: html/);
  assert.match(read("templates/layout.html"), /ai-page-builder.*terminal-frame-builder/);
  assert.match(read("src/styles/layout.css"), /\.terminal-frame-builder/);
  const auth = read("src/styles/auth.css");
  for (const token of [
    "--color-text:",
    "--color-border:",
    "--color-link:",
    "--rounded-lg:",
    "--text-sm:",
    ".alert-warning",
    ".cancel-link",
    '.terminal-provider-choice[aria-disabled="true"]',
  ])
    assert.ok(auth.includes(token), token);
  assert.match(read("src/styles/base.css"), /--halo-cw-mark-bg-color:/);
});
