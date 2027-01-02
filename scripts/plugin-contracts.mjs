import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { listFiles } from "./workflow-rules.mjs";

export const CONTRACT_FILES = Object.freeze([
  "settings.yaml",
  "templates/modules/layout.html",
  "templates/modules/theme-style.html",
  "templates/gateway_fragments/login.html",
  "templates/post.html",
  "templates/page.html",
  "src/common/ui-actions.ts",
  "src/features/commands.ts",
  "src/common/head-contract.ts",
  "src/common/navigation.ts",
  "src/common/post-navigation.ts",
  "src/common/runtime.ts",
  "src/styles/base.css",
  "src/styles/content.css",
  "src/styles/auth.css",
]);

const SEARCH_CSS_VARIABLES = [
  "--halo-search-widget-base-font-family",
  "--halo-search-widget-base-rounded",
  "--halo-search-widget-primary-color",
  "--halo-search-widget-muted-color",
  "--halo-search-widget-content-color",
  "--halo-search-widget-base-bg-color",
  "--halo-search-widget-modal-bg-color",
  "--halo-search-widget-modal-layer-color",
  "--halo-search-widget-hit-bg-color",
  "--halo-search-widget-divider-color",
  "--halo-search-widget-kbd-border-color",
  "--halo-search-widget-kbd-shadow",
];

const COMMENT_CSS_VARIABLES = [
  "--halo-cw-mark-bg-color",
  "--halo-cw-base-font-family",
  "--halo-cw-base-font-size",
  "--halo-cw-base-rounded",
  "--halo-cw-primary-1-color",
  "--halo-cw-primary-contrast-color",
  "--halo-cw-primary-2-color",
  "--halo-cw-primary-3-color",
  "--halo-cw-text-1-color",
  "--halo-cw-text-2-color",
  "--halo-cw-text-3-color",
  "--halo-cw-muted-1-color",
  "--halo-cw-muted-2-color",
  "--halo-cw-muted-3-color",
  "--halo-cw-avatar-rounded",
  "--halo-cw-avatar-size",
  "--halo-cw-emoji-picker-rgb-color",
  "--halo-cw-emoji-picker-rgb-accent",
  "--halo-cw-emoji-picker-rgb-background",
  "--halo-cw-emoji-picker-rgb-input",
  "--halo-cw-emoji-picker-color-border",
  "--halo-cw-emoji-picker-color-border-over",
];

const COMMENT_ADAPTIVE_EMOJI_COLORS = new Map([
  ["--halo-cw-emoji-picker-rgb-color", "from var(--terminal-text) r g b"],
  ["--halo-cw-emoji-picker-rgb-accent", "from var(--terminal-text) r g b"],
  ["--halo-cw-emoji-picker-rgb-background", "from var(--terminal-bg) r g b"],
  ["--halo-cw-emoji-picker-rgb-input", "from var(--terminal-bg) r g b"],
]);

const HYPERLINK_CSS_VARIABLES = [
  "--halo-hyperlink-card-bg-color",
  "--halo-hyperlink-card-inline-bg-color",
  "--halo-hyperlink-card-inline-hover-bg-color",
  "--halo-hyperlink-card-title-color",
  "--halo-hyperlink-card-inline-title-color",
  "--halo-hyperlink-card-description-color",
  "--halo-hyperlink-card-link-color",
  "--halo-hyperlink-card-bg-gradient",
  "--halo-hyperlink-card-border-color",
  "--halo-hyperlink-card-border-hover-color",
  "--halo-hyperlink-card-skeleton-color",
];

const LOTTERY_CSS_VARIABLES = [
  "--lottery-bg",
  "--lottery-border",
  "--lottery-text",
  "--lottery-text-secondary",
  "--lottery-text-muted",
  "--lottery-primary",
  "--lottery-radius",
  "--lottery-font",
];

const NCM_CARD_CSS_VARIABLES = [
  "--ncm-card-accent",
  "--ncm-card-bg",
  "--ncm-card-text",
  "--ncm-card-muted",
  "--ncm-card-line",
  "--ncm-card-hover",
  "--ncm-card-radius",
  "--ncm-card-shadow",
];

const NCM_PLAYER_CSS_VARIABLES = ["--ncm-player-accent", "--ncm-player-glass-tint"];

const CONTACT_FORM_CSS_VARIABLES = [
  "--halo-contact-form-auto-color-modal-bg",
  "--halo-contact-form-color-bg",
  "--halo-contact-form-color-text",
  "--halo-contact-form-bg-input",
  "--halo-contact-form-color-border",
  "--halo-contact-form-color-input",
  "--halo-contact-form-color-label",
  "--halo-contact-form-color-primary",
  "--halo-contact-form-color-primary-text",
  "--halo-contact-form-color-error",
  "--halo-contact-form-color-danger",
  "--halo-contact-form-border-radius",
  "--halo-contact-form-font-family",
  "--halo-contact-form-stack-offset",
  "--cf-surface",
  "--cf-surface-muted",
  "--cf-on-surface",
  "--cf-muted",
  "--cf-control-background",
  "--cf-control-color",
  "--cf-border",
  "--cf-primary",
  "--cf-on-primary",
  "--cf-danger",
  "--cf-error",
  "--cf-radius",
  "--cf-font-family",
];

const CONTACT_FORM_HOSTS = [
  "halo-contact-form",
  "halo-contact-form-single",
  "halo-contact-form-auto-loader",
  "halo-contact-form-auto-display",
  "halo-contact-form-floating",
  "halo-contact-form-popup",
  "halo-contact-form-trigger",
  "halo-contact-form-legacy",
  "halo-contact-form-toast",
  "halo-contact-form-toast-container",
];

const FORBIDDEN_LOTTERY_API_PATTERN =
  /\bsourceToken\b|\bdrawSource\b|api\.lottery\.xhhao\.com|\/lotteries\/[^'"`\s]*\/recover/;

const FORBIDDEN_NCM_PUBLIC_API_PATTERN =
  /\/apis\/api\.music\.5ee\.net\/v1alpha1\/(?:branding|providers|config-defaults)/;

function addIssue(issues, area, message) {
  issues.push(`[${area}] ${message}`);
}

function expectIncludes(issues, area, content, fragment, message) {
  if (!content.includes(fragment)) addIssue(issues, area, message);
}

function expectPattern(issues, area, content, pattern, message) {
  if (!pattern.test(content)) addIssue(issues, area, message);
}

function extractCssRuleBody(content, selectorPattern) {
  const match = selectorPattern.exec(content);
  if (!match) return "";
  const openingBraceIndex = content.indexOf("{", match.index);
  if (openingBraceIndex === -1) return "";

  let depth = 0;
  for (let index = openingBraceIndex; index < content.length; index += 1) {
    if (content[index] === "{") depth += 1;
    else if (content[index] === "}") {
      depth -= 1;
      if (depth === 0) return content.slice(openingBraceIndex + 1, index);
    }
  }
  return "";
}

function hasCssVariableDeclaration(content, variable) {
  const uncommented = content.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}\\s*:`).test(uncommented);
}

function cssVariableValue(content, variable) {
  const uncommented = content.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return uncommented.match(new RegExp(`${escaped}\\s*:\\s*([^;]+);`))?.[1].trim() ?? "";
}

export function validatePluginContracts(files) {
  const issues = [];
  for (const path of CONTRACT_FILES) {
    if (typeof files[path] !== "string") addIssue(issues, "files", `缺少必需文件：${path}`);
  }
  if (issues.length > 0) return { issues };

  const layout = files["templates/modules/layout.html"];
  const searchButtons = [...layout.matchAll(/<button\b[^>]*\bdata-terminal-action="search"[^>]*>/g)].map(([b]) => b);
  if (searchButtons.length === 0) {
    addIssue(issues, "search-template", '搜索入口必须绑定 data-terminal-action="search"');
  }
  for (const button of searchButtons) {
    expectPattern(
      issues,
      "search-template",
      button,
      /th:if="\$\{[^"]*show_search\s*!=\s*false[^"]*pluginFinder\.available\('PluginSearchWidget'\)[^"]*\}"/,
      "搜索按钮必须同时受 show_search 和 PluginSearchWidget guard 保护",
    );
    expectIncludes(issues, "search-template", button, 'type="button"', "搜索入口必须是 button");
  }
  expectPattern(
    issues,
    "search-action",
    files["src/common/ui-actions.ts"],
    /SearchWidget[\s\S]*typeof searchWidget\?\.open === "function"[\s\S]*searchWidget\.open\(\)/,
    "UI action 必须检测并调用 SearchWidget.open()",
  );
  expectIncludes(
    issues,
    "search-command",
    files["src/features/commands.ts"],
    "openSearchWidget()",
    "search 命令必须复用 openSearchWidget()",
  );
  expectPattern(
    issues,
    "search-settings",
    files["settings.yaml"],
    /^\s*id:\s*show_search\s*$/m,
    "设置中缺少 show_search",
  );

  const commentGuard = /th:if="\$\{theme\.config\.features\?\.show_comments\s*==\s*true\s+and\s+haloCommentEnabled\}"/;
  for (const [label, template, kind, ref] of [
    ["Post", files["templates/post.html"], "Post", "post.metadata.name"],
    ["SinglePage", files["templates/page.html"], "SinglePage", "singlePage.metadata.name"],
  ]) {
    expectPattern(
      issues,
      `comment-${kind}`,
      template,
      commentGuard,
      `${label} 评论必须同时检查 show_comments 与 haloCommentEnabled`,
    );
    expectPattern(
      issues,
      `comment-${kind}`,
      template,
      new RegExp(
        `<halo:comment\\s+group="content\\.halo\\.run"\\s+kind="${kind}"\\s+th:attr="name=\\$\\{${ref.replaceAll(".", "\\.")}\\}"\\s*><\\/halo:comment>`,
      ),
      `${label} 必须使用正确的 halo:comment group / kind / name`,
    );
    expectIncludes(
      issues,
      `comment-${kind}`,
      template,
      'data-navigation-exit="full"',
      `${label} 评论需要保留整页退出保护`,
    );
  }
  expectPattern(
    issues,
    "comment-settings",
    files["settings.yaml"],
    /^\s*id:\s*show_comments\s*$/m,
    "设置中缺少 show_comments",
  );

  const baseCss = files["src/styles/base.css"];
  const contentCss = files["src/styles/content.css"];
  const darkScope = extractCssRuleBody(baseCss, /html\.terminal-theme\.color-scheme-dark\s*\{/);
  for (const variable of SEARCH_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(darkScope, variable)) addIssue(issues, "search-css", `缺少搜索变量 ${variable}`);
  }
  for (const variable of COMMENT_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(darkScope, variable)) addIssue(issues, "comment-css", `缺少评论变量 ${variable}`);
  }
  for (const [variable, expected] of COMMENT_ADAPTIVE_EMOJI_COLORS) {
    if (cssVariableValue(darkScope, variable) !== expected) {
      addIssue(issues, "comment-css", `${variable} 必须派生自终端主题变量`);
    }
  }
  expectPattern(
    issues,
    "shiki-css",
    contentCss,
    /\.terminal-content pre,\s*\.terminal-content shiki-code\s*\{[\s\S]*?overflow-x:\s*auto;/,
    "shiki-code 必须继承终端代码块滚动契约",
  );
  const hyperlinkScope = extractCssRuleBody(
    contentCss,
    /html\.terminal-theme\s+hyperlink-card\s*,\s*html\.terminal-theme\s+hyperlink-inline-card\s*\{/,
  );
  for (const variable of HYPERLINK_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(hyperlinkScope, variable))
      addIssue(issues, "hyperlink-css", `缺少超链接卡片变量 ${variable}`);
  }
  expectIncludes(
    issues,
    "hyperlink-css",
    hyperlinkScope,
    "color-scheme: dark",
    "超链接卡片作用域必须声明暗色 color-scheme",
  );

  // auth-passkey 3.0.0 login hooks, route guard, and @layer compatibility
  const login = files["templates/gateway_fragments/login.html"];
  const authCss = files["src/styles/auth.css"];
  for (const [pattern, message] of [
    [/class="auth-form-terminal halo-form"/, "登录表单必须保留 .halo-form 容器"],
    [/class="pill-items\b/, "登录表单必须保留 .pill-items 容器"],
    [/id="passkey-error"/, "登录表单必须保留 #passkey-error 钩子"],
    [/id="passkey-warn"/, "登录表单必须保留 #passkey-warn 钩子"],
    [/isPasskeyMethod=\$\{authProvider\.metadata\.name == 'passkey'\}/, "登录表单必须判定 isPasskeyMethod"],
    [
      /isPasskeyRoute=\$\{param\.method != null and param\.method\.size\(\) > 0 and param\.method\[0\] == 'passkey'\}/,
      "登录表单必须判定 isPasskeyRoute",
    ],
    [
      /passkeyV3=\$\{pluginFinder != null and pluginFinder\.available\('auth-passkey', '>=3\.0\.0'\)\}/,
      "登录表单必须检测 auth-passkey >=3.0.0",
    ],
    [
      /delegatedPasskey=\$\{isPasskeyMethod and not \(passkeyV3 and isPasskeyRoute\)\}/,
      "仅在 >=3.0.0 且显式 ?method=passkey 时使用原生提交按钮",
    ],
    [
      /hasPasskeyProvider=\$\{formAuthProviders != null and not #lists\.isEmpty\(formAuthProviders\.\?\[metadata != null and metadata\.name == 'passkey'\]\)\}/,
      "登录表单必须判定 hasPasskeyProvider",
    ],
    [
      /th:attr="data-passkey-trigger=\$\{isPasskeyMethod \? 'submit' : null\}"/,
      "提交按钮必须声明 data-passkey-trigger",
    ],
  ]) {
    expectPattern(issues, "auth-passkey", login, pattern, message);
  }
  if (/<!--\s*auth-passkey\b/.test(login)) {
    addIssue(issues, "auth-passkey", "login.html 不得泄漏普通 HTML 注释 <!-- auth-passkey");
  }
  expectIncludes(
    issues,
    "auth-passkey-css",
    authCss,
    ".auth-form-terminal :is(#passkey-error, #passkey-warn)",
    "auth.css 必须保留 #passkey-error / #passkey-warn 联合样式",
  );
  expectIncludes(
    issues,
    "auth-passkey-css",
    authCss,
    ".auth-form-terminal #passkey-error",
    "auth.css 缺少 #passkey-error 样式",
  );
  expectIncludes(
    issues,
    "auth-passkey-css",
    authCss,
    ".auth-form-terminal #passkey-warn",
    "auth.css 缺少 #passkey-warn 样式",
  );
  for (const selectorPattern of [
    /\.terminal-gateway #login-form > \.form-item > button\[type="submit"\]\s*\{/,
    /\.terminal-gateway \.auth-form-terminal button:not\(\.password-toggle-button\)\s*\{/,
  ]) {
    const body = extractCssRuleBody(authCss, selectorPattern);
    if (!body) {
      addIssue(issues, "auth-passkey-css", `缺少预期按钮样式规则：${selectorPattern}`);
    } else if (/\b(?:display|align-items|justify-content|gap)\s*:/.test(body)) {
      addIssue(
        issues,
        "auth-passkey-css",
        `按钮样式不得覆写 display/align-items/justify-content/gap：${selectorPattern}`,
      );
    }
  }

  // lottery 1.1.1 CSS variables and empty-state contract
  const lotteryScope = extractCssRuleBody(contentCss, /\.terminal-theme \.terminal-content lottery-card\s*\{/);
  for (const variable of LOTTERY_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(lotteryScope, variable)) addIssue(issues, "lottery-css", `缺少抽奖变量 ${variable}`);
  }
  expectIncludes(
    issues,
    "lottery-css",
    contentCss,
    ".terminal-theme .terminal-content lottery-card .lottery-card:has(.lottery-card__empty)",
    "lottery 必须保留空态暗色覆写规则",
  );

  // plugin-ncm 1.0.12 player/card CSS variables, pre-hydration selector, and head attributes
  for (const variable of NCM_PLAYER_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(darkScope, variable)) addIssue(issues, "ncm-css", `缺少小播放器变量 ${variable}`);
  }
  const ncmCardScope = extractCssRuleBody(
    contentCss,
    /\.terminal-theme\s+\.terminal-content\s+:is\(\.ncm-card\[data-music-card\],\s*\.music-card\[data-music-card\],\s*\.ncm-card\[data-ncm-card\]\)\s*\{/,
  );
  for (const variable of NCM_CARD_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(ncmCardScope, variable)) addIssue(issues, "ncm-css", `缺少音乐卡片变量 ${variable}`);
  }

  // PluginContactForm 2.2.0 dual-generation CSS variables, 10 custom element hosts, color-scheme, and stack offset
  const contactFormHostScope = extractCssRuleBody(
    baseCss,
    /html\.terminal-theme\s+:is\([\s\S]*?halo-contact-form-toast-container\s*\)\s*\{/,
  );
  for (const variable of CONTACT_FORM_CSS_VARIABLES) {
    if (!hasCssVariableDeclaration(darkScope, variable))
      addIssue(issues, "contact-form-css", `暗色根作用域缺少联系表单变量 ${variable}`);
    if (!hasCssVariableDeclaration(contactFormHostScope, variable))
      addIssue(issues, "contact-form-css", `自定义元素宿主作用域缺少联系表单变量 ${variable}`);
  }
  for (const host of CONTACT_FORM_HOSTS) {
    expectPattern(
      issues,
      "contact-form-css",
      baseCss,
      new RegExp(`\\b${host}\\b`),
      `base.css 必须覆盖联系表单宿主 ${host}`,
    );
  }
  expectIncludes(
    issues,
    "contact-form-css",
    contactFormHostScope,
    "color-scheme: dark",
    "联系表单宿主必须同步声明 color-scheme",
  );

  const headContract = files["src/common/head-contract.ts"];
  for (const marker of ["data-music-page-enabled", "data-music-card-api", "data-legacy-card-api"]) {
    expectIncludes(issues, "ncm-head", headContract, marker, `head-contract.ts 必须校验 ${marker}`);
  }

  // seo-tools 1.12.1 mutual exclusion guard and Swup head metadata whitelist
  expectIncludes(
    issues,
    "seo-tools-guard",
    layout,
    "pluginFinder.available('seo-tools')",
    "布局模板必须检测 seo-tools 可用性以避免重复 SEO 标签",
  );
  expectPattern(
    issues,
    "seo-tools-guard",
    layout,
    /<th:block\s+th:if="\$\{!seoToolsEnabled\}">\s*<th:block\b[^>]*th:replace="~\{modules\/seo-meta\b/,
    "seo-tools 互斥守卫必须将外层 th:if 与内层 th:replace 拆分在不同 <th:block> 上",
  );
  if (/<th:block\b[^>]*\bth:if="\$\{!seoToolsEnabled\}"[^>]*\bth:replace=/.test(layout)) {
    addIssue(issues, "seo-tools-guard", '不得将 th:if="${!seoToolsEnabled}" 与 th:replace 写在同一 <th:block> 标签上');
  }
  expectIncludes(issues, "seo-tools-head", headContract, '"profile:"', "head-contract.ts 必须同步 profile:* 元数据");
  expectIncludes(issues, "seo-tools-head", headContract, '"itemprop"', "head-contract.ts 必须同步 itemprop 元数据");
  const navigation = files["src/common/navigation.ts"];
  const postNavigation = files["src/common/post-navigation.ts"];
  const runtime = files["src/common/runtime.ts"];
  if (/pjax/i.test(headContract) || /pjax/i.test(navigation) || /pjax/i.test(postNavigation) || /pjax/i.test(runtime)) {
    addIssue(issues, "partial-navigation", "局部导航运行时不得保留任何 Pjax 兼容逻辑");
  }
  expectIncludes(
    issues,
    "partial-navigation",
    navigation,
    'hooks.replace("content:replace"',
    "Swup 内容替换必须经过插件生命周期守卫",
  );
  expectIncludes(
    issues,
    "partial-navigation",
    navigation,
    "headNavigationContractChanged",
    "head 契约变化时必须切换整页导航",
  );
  expectIncludes(issues, "partial-navigation", navigation, "syncPageMetadata", "局部导航必须同步页面元数据");
  expectIncludes(
    issues,
    "partial-navigation",
    postNavigation,
    "/plugins/PluginCommentWidget/assets/static/comment-widget.js",
    "评论导航必须校验官方 CommentWidget 同源路径",
  );
  expectIncludes(
    issues,
    "partial-navigation",
    postNavigation,
    'kind:\\s*"(Post|SinglePage)"',
    "评论导航必须识别 Post 与 SinglePage",
  );
  expectIncludes(
    issues,
    "partial-navigation",
    postNavigation,
    'window.customElements.get("comment-widget")',
    "评论导航必须确认 comment-widget 已注册",
  );
  expectIncludes(issues, "partial-navigation", runtime, "observePostComments(main,", "运行时必须托管评论懒加载观察器");

  const styleTags = files["templates/modules/theme-style.html"].match(/<style\b[^>]*>/g) ?? [];
  if (styleTags.length === 0 || styleTags.some((tag) => !/\sdata-theme-navigation-style(?=[\s=>])/.test(tag))) {
    addIssue(issues, "partial-navigation", "主题声明式内联样式必须带有 data-theme-navigation-style 标记");
  }
  expectIncludes(issues, "halo-core", layout, "<halo:footer />", "布局模板必须保留 <halo:footer /> 注入点");

  return { issues };
}

export function validateRepository(rootDirectory) {
  const files = Object.fromEntries(
    CONTRACT_FILES.map((path) => {
      const absolutePath = resolve(rootDirectory, path);
      if (!existsSync(absolutePath)) throw new Error(`Missing required contract file: ${path}`);
      return [path, readFileSync(absolutePath, "utf8")];
    }),
  );
  const { issues } = validatePluginContracts(files);
  for (const relPath of [
    ...listFiles("src", { rootDirectory }),
    ...listFiles("templates", { exclude: [join("templates", "assets")], rootDirectory }),
  ]) {
    const source = readFileSync(resolve(rootDirectory, relPath), "utf8");
    if (FORBIDDEN_LOTTERY_API_PATTERN.test(source)) {
      addIssue(issues, "lottery-api", `不得引用已移除的 lottery 字段或无验证码找回端点：${relPath}`);
    }
    if (FORBIDDEN_NCM_PUBLIC_API_PATTERN.test(source)) {
      addIssue(issues, "ncm-api", `不得直接轮询已接入按 IP 限流的 plugin-ncm 公开配置端点：${relPath}`);
    }
  }
  return { issues };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  const rootDirectory = process.argv[2]
    ? resolve(process.argv[2])
    : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const { issues } = validateRepository(rootDirectory);
  if (issues.length > 0) {
    console.error("Plugin compatibility contract validation failed:");
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
  } else {
    console.log("Plugin compatibility contract validation passed.");
  }
}
