# 1.5.0

## Halo 2.28 适配与破坏性变更

- **最低支持 Halo 提升至 `>=2.28.0`**，不再兼容 Halo 2.27.x。Halo 2.27.x 站点请继续使用 `v1.4.1`。

## 认证网关与安全

- 自定义注册页为 `agreementPages` 增加纯 Thymeleaf 3.1.7 安全协议白名单（拦截 `javascript:`、`data:`、`//`、`/\` 与空白/控制字符），补充客户端可见协议勾选提示 `#signup-agreement-client-error`，并在 `blur` 与 `document` 捕获阶段 `submit` 去空格与重校用户名长度（兼容 Halo Pro ALTCHA），保留 CSRF 与 ALTCHA。
- Passkey 2.0 在缺少 `PublicKeyCredential` 时于 `delegatedPasskey` 与 `formAuthProviders` 双入口主动显示 `#passkey-warn`、设置 `aria-disabled="true"`、移除 `href` 并拦截点击与键盘激活。
- 补齐 Halo 2.28 未覆写内置网关（OAuth2 选择、资料补全、切换账号、TOTP、原生注册）所需的暗色 CSS 变量与类规则（覆盖 `switch-user` 内联 `#333`），修正 `authPageType == null` 页面的标题与终端命令。

## 正文与布局

- 文章与独立页新增 SSR（`templates/modules/lazy-content.html`）+ Swup 客户端协同图片懒加载：首图保持立即加载，后续图片补充 `loading="lazy" decoding="async"`，跳过注释及 `script/style/textarea/template/noscript` 与已有属性。
- `templates/layout.html` 保持 `html(head, content)` 签名，为 `ai-page-builder 1.3.0` 页面（`_templateId == 'plugin:ai-page-builder:ai-page-builder'`）提供 `.terminal-frame-builder` 正文全宽显示，页眉页脚维持 `--terminal-page-width`。

## 插件适配

- **`PluginCommentWidget 3.6.0`**：补齐 `--halo-cw-mark-bg-color` 与 `--halo-cw-content-img-max-width`，支持 `?comment-page=` 冷加载与 Swup 入口提前单实例挂载（滚动不重复挂载）及分页 `popstate` 历史兼容，离页释放 `medium-zoom-overlay`。
- **`plugin-ncm 1.0.6/1.0.7`**：`head-contract.ts` 支持 `data-music-page-enabled` 校验、复用与动态加载；`navigation.ts` 桥接 `ncm:swup-ready` / `ncm:request-swup` 与 `visit.meta.ncmMusic` 保持切页音频不中断，并补充小播放器与卡片暗色变量。
- **`plugin-katex 3.0.0`、`text-diagram 1.5.2`、`vote 1.1.3`、`restricted-reading 1.9.4`、`PluginContactForm 2.1.2`、`lottery 1.1.0`**：补齐暗色变量与移动端溢出保护，离页清理 `vote-user-modal`、`content-restrict-*-modal` 与 `halo-contact-form-auto-display`，实现 KaTeX 判重安全重渲染（兼容默认 `inline_selector` 尾引号缺陷）与 Mermaid 弱引用源码安全暗色重绘。

## 构建与依赖安全

- 升级开发依赖 `vite` 至 `>=8.3.7` 并通过 `pnpm-workspace.yaml` 限定覆盖 `semver` 至 `7.8.6`，修复 `GHSA-p4f5-76q4-ffq7` 与 `GHSA-rfgr-cjwv-66j6`，完整 `pnpm audit` 为 **0 漏洞**。详见 [兼容与验收记录](upgrade-2026-09-24.md#latest-2026-12-21)。
