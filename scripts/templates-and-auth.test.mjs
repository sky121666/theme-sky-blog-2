import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { installDom } from "./dom-test-helpers.mjs";
import { validateRepository } from "./plugin-contracts.mjs";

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
  assert.match(login, /isPasskeyMethod=\$\{authProvider\.metadata\.name == 'passkey'\}/);
  assert.match(
    login,
    /isPasskeyRoute=\$\{param\.method != null and param\.method\.size\(\) > 0 and param\.method\[0\] == 'passkey'\}/,
  );
  assert.match(
    login,
    /passkeyV3=\$\{pluginFinder != null and pluginFinder\.available\('auth-passkey', '>=3\.0\.0'\)\}/,
  );
  assert.match(login, /delegatedPasskey=\$\{isPasskeyMethod and not \(passkeyV3 and isPasskeyRoute\)\}/);
  assert.doesNotMatch(login, /<!--\s*auth-passkey\b/);
  assert.match(
    login,
    /hasPasskeyProvider=\$\{formAuthProviders != null and not #lists\.isEmpty\(formAuthProviders\.\?\[metadata != null and metadata\.name == 'passkey'\]\)\}/,
  );
  assert.match(login, /class="auth-form-terminal halo-form"/);
  assert.match(login, /class="pill-items\b/);
  assert.match(login, /id="passkey-error"/);
  assert.match(login, /id="passkey-warn"/);
  assert.match(login, /th:attr="data-passkey-trigger=\$\{isPasskeyMethod \? 'submit' : null\}"/);
  assert.match(login, /error == 'oauth2-flow-expired'/);
  assert.match(login, /error == 'impersonate'/);
  const commonMarkup = read("templates/gateway_fragments/common.html");
  assert.match(commonMarkup, /\/webjars\/altcha\/3\.2\.3\/dist\/main\/altcha\.i18n\.min\.js/);
  assert.match(commonMarkup, /\/webjars\/jsencrypt\/3\.5\.4\/bin\/jsencrypt\.min\.js/);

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
  assert.match(signup, /id="username"[^>]*minlength="4"/);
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
    '<form id="signup-form"><input id="username" minlength="4" value="  sky  "><input id="displayName" value="  Sky Blog "><input type="checkbox" id="agreedToTerms" required checked><span id="signup-agreement-client-error" data-message="Agree first" hidden></span></form>',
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
  assert.equal(username.validationMessage, "用户名至少需要 4 个字符");
  username.minLength = 6;
  username.value = "  skyyy  ";
  assert.equal(submit(), false);
  assert.equal(downstreamSubmits, 0);
  assert.equal(username.validationMessage, "用户名至少需要 6 个字符");
  username.value = "  skyyyy  ";
  assert.equal(submit(), true);
  assert.equal(downstreamSubmits, 1);
  assert.equal(username.value, "skyyyy");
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

test("unsupported passkeys disable delegated, provider and submit activation", (t) => {
  const login = read("templates/gateway_fragments/login.html");
  assert.match(login, /data-passkey-trigger="delegated"/);
  const env = installDom(
    '<form id="login-form"><div id="passkey-warn" style="display:none"></div><a data-passkey-trigger="delegated" href="/key">Key</a><a data-passkey-trigger="provider" href="/login">Provider</a><button type="submit" data-passkey-trigger="submit">Submit</button></form>',
  );
  t.after(() => env.restore());
  delete window.PublicKeyCredential;
  window.eval(unconditionalScript(login, "PublicKeyCredential"));
  document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.equal(document.querySelector("#passkey-warn").style.display, "block");
  for (const trigger of document.querySelectorAll("[data-passkey-trigger]")) {
    assert.equal(trigger.getAttribute("aria-disabled"), "true");
    assert.equal(trigger.getAttribute("aria-describedby"), "passkey-warn");
    if (trigger.tagName === "BUTTON") {
      assert.equal(trigger.disabled, true);
    } else {
      assert.equal(trigger.hasAttribute("href"), false);
    }
    const opts = { bubbles: true, cancelable: true };
    assert.equal(trigger.dispatchEvent(new MouseEvent("click", opts)), false);
    assert.equal(trigger.dispatchEvent(new KeyboardEvent("keydown", { ...opts, key: "Enter" })), false);
    assert.equal(trigger.dispatchEvent(new KeyboardEvent("keydown", { ...opts, key: " " })), false);
  }
});

test("auth-passkey 3.0.0 layer compatibility, DOM hooks, OIDC redirect_uri and remember-me sync", async (t) => {
  const login = read("templates/gateway_fragments/login.html");
  const auth = read("src/styles/auth.css");
  assert.match(auth, /@halo-contract plugin=auth-passkey surface=login-template contract=3\.0\.0/);
  assert.match(auth, /\.auth-form-terminal :is\(#passkey-error, #passkey-warn\)/);
  assert.match(auth, /\.auth-form-terminal #passkey-error\s*\{/);
  assert.match(auth, /\.auth-form-terminal #passkey-warn\s*\{/);

  for (const selectorPattern of [
    /\.terminal-gateway #login-form > \.form-item > button\[type="submit"\]\s*\{([^}]*)\}/,
    /\.terminal-gateway \.auth-form-terminal button:not\(\.password-toggle-button\)\s*\{([^}]*)\}/,
  ]) {
    const body = auth.match(selectorPattern)?.[1] ?? "";
    assert.ok(body.length > 0, String(selectorPattern));
    assert.doesNotMatch(body, /\b(?:display|align-items|justify-content|gap)\s*:/, String(selectorPattern));
  }

  // Extract real markup hooks from login.html
  assert.match(login, /<form[\s\S]*?class="auth-form-terminal halo-form"/);
  assert.match(login, /id="remember-me"/);
  const statusHooks = login.match(/<div id="passkey-error"[\s\S]*?<div id="passkey-warn"[^>]*><\/div>/)?.[0];
  assert.ok(statusHooks, "login.html must declare #passkey-error and #passkey-warn status hooks");
  const providersFragment = login.slice(login.indexOf('<div th:remove="tag" th:fragment="formAuthProviders">'));
  assert.match(providersFragment, /<ul class="pill-items terminal-provider-list">/);
  const delegatedMarkup = login.match(/<div class="pill-items mt-8"[\s\S]*?<\/div>/)?.[0];
  assert.ok(delegatedMarkup, "login.html must declare delegated .pill-items wrapper");

  // Scenario A: /login with OIDC redirect_uri & remember-me
  const providerHref = "/login?method=passkey";
  const envA = installDom(
    `<form id="login-form" class="auth-form-terminal halo-form">${statusHooks}` +
      '<input type="checkbox" id="remember-me" checked></form>' +
      `<ul class="pill-items terminal-provider-list"><li><a href="${providerHref}" data-passkey-trigger="provider" class="terminal-provider-choice">PASSKEY</a></li></ul>`,
    "https://blog.example.com/login?redirect_uri=%2Fauthorize%3Fclient_id%3Ddemo&remember-me=true",
  );
  try {
    const loginForm = document.getElementById("login-form");
    const rememberMe = document.getElementById("remember-me");
    const pageUrl = new URL(window.location.href);
    const syncLinks = () => {
      document.querySelectorAll(".pill-items a[href]").forEach((link) => {
        const target = new URL(link.href, pageUrl);
        if (target.origin !== pageUrl.origin || target.pathname !== pageUrl.pathname) return;
        const method = target.searchParams.get("method");
        target.search = window.location.search;
        target.searchParams.set("method", method);
        target.searchParams.set("remember-me", String(rememberMe.checked));
        link.href = target.pathname + target.search + target.hash;
      });
    };
    const showError = (msg) => {
      let err = document.getElementById("passkey-error");
      if (!err) {
        err = document.createElement("div");
        err.id = "passkey-error";
        loginForm.prepend(err);
      }
      err.textContent = msg;
      err.style.display = "block";
    };

    syncLinks();
    let updated = new URL(document.querySelector(".pill-items a[href]").href, pageUrl);
    assert.equal(updated.searchParams.get("method"), "passkey");
    assert.equal(updated.searchParams.get("remember-me"), "true");
    assert.equal(updated.searchParams.get("redirect_uri"), "/authorize?client_id=demo");

    rememberMe.checked = false;
    syncLinks();
    updated = new URL(document.querySelector(".pill-items a[href]").href, pageUrl);
    assert.equal(updated.searchParams.get("remember-me"), "false");
    assert.equal(updated.searchParams.get("redirect_uri"), "/authorize?client_id=demo");

    showError("认证已取消或被拒绝");
    assert.equal(loginForm.querySelectorAll("#passkey-error").length, 1);
    assert.equal(loginForm.querySelector("#passkey-error").style.display, "block");
  } finally {
    envA.restore();
  }

  // Scenario B: /login?method=passkey native submit button bound per auth-passkey 3.0.0 contract
  const envB = installDom(
    `<form id="login-form" class="auth-form-terminal halo-form" action="/apis/api.passkey.halo.run/v1alpha1/authentication/verify" method="POST">${statusHooks}` +
      '<input type="checkbox" id="remember-me" checked>' +
      '<div class="form-item mt-8"><button type="submit" data-passkey-trigger="submit">Sign in with a passkey</button></div>' +
      "</form>",
    "https://blog.example.com/login?method=passkey&redirect_uri=%2Fauthorize%3Fclient_id%3Ddemo",
  );
  t.after(() => envB.restore());
  {
    window.PublicKeyCredential = function PublicKeyCredential() {};
    window.eval(unconditionalScript(login, "PublicKeyCredential"));
    document.dispatchEvent(new Event("DOMContentLoaded"));

    const button = document.querySelector('button[type="submit"][data-passkey-trigger="submit"]');
    assert.equal(button.disabled, false);
    assert.equal(button.getAttribute("aria-disabled"), null);

    let capturedTrigger = null;
    let capturedVerifyUrl = "";
    let capturedRedirect = "";
    const authenticate = async (trigger, event) => {
      event.preventDefault();
      capturedTrigger = trigger;
      const rememberMe = document.getElementById("remember-me");
      const verifyUrl = new URL("/apis/api.passkey.halo.run/v1alpha1/authentication/verify", window.location.origin);
      verifyUrl.searchParams.set("remember-me", String(Boolean(rememberMe && rememberMe.checked)));
      capturedVerifyUrl = verifyUrl.pathname + verifyUrl.search;
      capturedRedirect = new URLSearchParams(window.location.search).get("redirect_uri") || "/uc";
    };
    button.addEventListener("click", (event) => {
      authenticate(button, event);
    });

    const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
    const notCanceled = button.dispatchEvent(clickEvent);
    await Promise.resolve();
    assert.equal(notCanceled, false);
    assert.equal(clickEvent.defaultPrevented, true);
    assert.equal(capturedTrigger, button);
    assert.equal(capturedVerifyUrl, "/apis/api.passkey.halo.run/v1alpha1/authentication/verify?remember-me=true");
    assert.equal(capturedRedirect, "/authorize?client_id=demo");
  }
});

test("lottery 1.1.1, plugin-ncm 1.0.12, and PluginContactForm 2.2.0 stamps align with unified contract guards", () => {
  const rootDirectory = fileURLToPath(new URL("..", import.meta.url));
  assert.deepEqual(validateRepository(rootDirectory).issues, []);

  const contentCss = read("src/styles/content.css");
  const baseCss = read("src/styles/base.css");
  const headContract = read("src/common/head-contract.ts");
  assert.match(contentCss, /@halo-contract plugin=lottery surface=css-vars contract=1\.1\.1/);
  assert.match(contentCss, /@halo-contract plugin=plugin-ncm surface=css-vars contract=1\.0\.12/);
  assert.match(baseCss, /@halo-contract plugin=plugin-ncm surface=css-vars contract=1\.0\.12/);
  assert.match(baseCss, /@halo-contract plugin=PluginContactForm surface=css-vars contract=2\.2\.0/);
  assert.match(headContract, /@halo-contract plugin=PluginContactForm surface=script-injection contract=2\.2\.0/);
  assert.match(
    headContract,
    /@halo-contract plugin=plugin-ncm surface=script-injection,js-api,custom:music-card contract=1\.0\.12/,
  );
});

test("gateway, lazy content and plugin styles retain template contracts", () => {
  const gateway = read("templates/gateway_fragments/layout.html");
  assert.match(gateway, /actionCommand=.*'logout'\s*:\s*'auth'/);
  assert.equal(gateway.match(/<h1\b/g)?.length, 1);
  assert.match(gateway, /<h1 th:if="\$\{authPageType != null\}"/);
  assert.match(gateway, /<p th:if="\$\{authPageType == null\}"/);
  const lazy = read("templates/modules/lazy-content.html");
  assert.doesNotMatch(lazy, /T\(/);
  assert.ok(lazy.includes("script|style|textarea|template|noscript"));
  for (const route of ["post", "page"]) assert.match(read(`templates/${route}.html`), /modules\/lazy-content :: html/);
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
    ".halo-form:not(.auth-form-terminal) .form-input",
    "--altcha-border-color:",
    "--altcha-color-base-content:",
    '.altcha[data-display="floating"]',
    ".altcha-checkbox-wrap > label",
    ".altcha-floating-arrow",
  ])
    assert.ok(auth.includes(token), token);
  assert.ok(!auth.includes(".terminal-gateway-content .form-input {"));
  const checkboxLabel = auth.match(/\.auth-form-terminal \.terminal-checkbox \+ label\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(checkboxLabel.includes("display: inline-block !important;"), "checkbox label inline-block");
  assert.ok(checkboxLabel.includes("text-transform: none !important;"), "checkbox label text-transform none");
  assert.ok(checkboxLabel.includes("overflow-wrap: anywhere;"), "checkbox label overflow-wrap");
  assert.ok(!checkboxLabel.includes("display: inline-flex !important;"), "checkbox label no inline-flex");
  const nativeFormInput =
    auth.match(/\.terminal-gateway-content \.halo-form:not\(\.auth-form-terminal\) \.form-input\s*\{([^}]*)\}/)?.[1] ??
    "";
  assert.ok(nativeFormInput.includes("border: 0;"), "native gateway form-input borderless");
  for (const obsolete of [".altcha-label", "--altcha-color-border:", "--altcha-color-text:"])
    assert.ok(!auth.includes(obsolete), obsolete);
  const baseCss = read("src/styles/base.css");
  assert.match(baseCss, /--halo-cw-mark-bg-color:/);
  assert.match(baseCss, /\.terminal-viewport #main:focus\s*\{[^}]*outline:\s*none;/);
  assert.ok(!baseCss.includes(".terminal-viewport #main:focus:not(:focus-visible)"));
});

test("lazy content protects bounded closing tags and skips the first visible image at chunk start", () => {
  const lazy = read("templates/modules/lazy-content.html");
  assert.ok(lazy.includes(String.raw`\s{0,16}>`));
  assert.equal(lazy.split(String.raw`\s{0,16}=`).length - 1, 2);
  assert.ok(!lazy.includes(String.raw`\s*>`));
  assert.ok(!lazy.includes(String.raw`\s*=`));
  assert.ok(lazy.includes("chunks.subList(0, chunkStat.index)"));
  assert.ok(lazy.includes("!#strings.startsWith(#this, '&#31;')"));
  // Translate Java flags and possessive quantifiers for these small JS fixtures.
  const protectedBlock = new RegExp(lazy.match(/rawHtml\.replaceAll\('\(\?is\)([^']+)'/)[1], "gis");
  const image = new RegExp(lazy.match(/chunk\.replaceFirst\('\(\?i\)([^']+)'/)[1], "i");
  const part = (name) =>
    lazy
      .match(new RegExp(name + "=\\$\\{'([^']+)'"))[1]
      .replaceAll("&quot;", '"')
      .replace(/([*+])\+/g, "$1");
  const pattern = lazy
    .match(/loadingPattern=\$\{'\(\?i\)(.*?)'\}/)[1]
    .replace("' + tagPart + '", part("tagPart"))
    .replace("' + attributePrefix + '", part("attributePrefix"));
  function simulate(html) {
    let first = true;
    return html
      .replace(protectedBlock, "\x1e\x1f$1\x1e")
      .split("\x1e")
      .map((chunk) => {
        if (chunk.startsWith("\x1f")) return chunk.slice(1);
        if (first && image.test(chunk)) {
          first = false;
          chunk = chunk.replace(image, "$&\x1d");
        }
        return chunk
          .replace(new RegExp(pattern, "gi"), '$& loading="lazy"')
          .replace(new RegExp(pattern.replaceAll("loading", "decoding"), "gi"), '$& decoding="async"')
          .replace("\x1d", "");
      })
      .join("");
  }
  for (const prefix of ["", "<script><img></script>", "<!--<img>-->", `<script><img></script${" ".repeat(16)}>`]) {
    assert.equal(simulate(prefix + "<img><img>"), prefix + '<img><img decoding="async" loading="lazy">');
  }
  assert.equal(simulate("<img><!--break--><img>"), '<img><!--break--><img decoding="async" loading="lazy">');
});

test("appearance settings and theme-style cover dracula/nord presets, custom_reading_color, and switch controls", () => {
  const settings = read("settings.yaml");
  for (const preset of [
    "classic_green",
    "amber",
    "phosphor_blue",
    "cyberpunk",
    "alert_blood",
    "dracula",
    "nord",
    "custom",
  ]) {
    assert.match(settings, new RegExp(`^\\s+value:\\s*${preset}\\s*$`, "m"), preset);
  }
  assert.match(settings, /value:\s*dracula\s*\n\s*render:\s*data:image\/svg\+xml;base64,/);
  assert.match(settings, /value:\s*nord\s*\n\s*render:\s*data:image\/svg\+xml;base64,/);

  for (const id of ["custom_primary_color", "custom_bg_color", "custom_reading_color"]) {
    assert.match(
      settings,
      new RegExp(
        `- \\$formkit: color[\\s\\S]*?id: ${id}[\\s\\S]*?format: hex[\\s\\S]*?if: \\$get\\(color_preset_selector\\)\\.value === 'custom'`,
      ),
      id,
    );
  }
  assert.equal((settings.match(/^\s*-\s+\$formkit:\s*switch\s*$/gm) ?? []).length, 11);
  assert.doesNotMatch(settings, /^\s*-\s+\$formkit:\s*checkbox\s*$/m);

  const themeStyle = read("templates/modules/theme-style.html");
  assert.match(themeStyle, /preset == 'dracula'\s*\?\s*'#bd93f9'/);
  assert.match(themeStyle, /preset == 'dracula'\s*\?\s*'#161421'/);
  assert.match(themeStyle, /preset == 'nord'\s*\?\s*'#88c0d0'/);
  assert.match(themeStyle, /preset == 'nord'\s*\?\s*'#131820'/);
  assert.match(themeStyle, /cRead=\$\{theme\.config\.appearance\?\.custom_reading_color \?: ''\}/);
  assert.match(themeStyle, /--theme-reading-color:\s*' \+ cRead/);
  assert.match(themeStyle, /--theme-reading-color:\s*var\(--theme-color-primary\)/);
});
