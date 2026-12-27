# v1.5.2 · Passkey 3.0 / NCM 1.0.10 / 抽奖与超链接卡片实测闭环与契约扩容

| 项目       | 说明                                   |
| ---------- | -------------------------------------- |
| 最低核心   | Halo `2.28.1+`                         |
| 核对运行态 | Halo Pro `2.28.1`                      |
| 破坏性变更 | 无；完全向后兼容 `v1.5.0` / `v1.5.1`   |
| 升级说明   | 从 `v1.5.x` 升级无需迁移数据或重置配置 |

## 本版改动

| 模块                               | 核心改动                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth-passkey 3.0.0` 登录适配      | 支持 `>=3.0.0` 且 `?method=passkey` 使用原生 `button[type="submit"]`（`data-passkey-trigger="submit"`），`<3.0.0` 或直接访问 `/login` 自动回退 `delegatedPasskey` 委托链接；补齐 `.halo-form` / `.pill-items` / `#passkey-warn` / `#passkey-error` 四必保 DOM 钩子；兼容 `@layer halo-plugins.auth-passkey`（`gap: 0.5rem`）与 OIDC/`remember-me` 同步，并在无 `PublicKeyCredential` 时禁用 `provider`/`submit`/`delegated` 三类触发器 |
| `plugin-ncm 1.0.10` 水合前样式适配 | 补齐 `:is(.ncm-card[data-music-card], .music-card[data-music-card], .ncm-card[data-ncm-card])` 水合前暗色变量选择器消除 CLS；完成 `1.0.10` 小播放器 `44×44`、`/music` 与 `/music/v1/providers` 及 Swup 复用实测闭环                                                                                                                                                                                                                    |
| 抽奖与超链接卡片实测闭环           | 完成 `editor-hyperlink-card 1.10.0`（3 块级 + 1 行内卡片、`@layer` 兼容与 `0px` 溢出）及 `lottery 1.1.1`（深色空态、零 `sourceToken`/`drawSource`/`/recover` 调用）在 Halo `2.28.1` 双视口下的只读渲染实测闭环                                                                                                                                                                                                                         |
| 契约印章与静态守卫扩容             | 补齐 `src/common/` 与 `src/styles/` 的 `@halo-contract` 源码契约印章；扩容 `scripts/plugin-contracts.mjs` 与 `scripts/templates-and-auth.test.mjs` 回归守卫，覆盖 Passkey 3.0、NCM 1.0.10、Lottery 1.1.1 与 Hyperlink Card 1.10.0 契约；同步更新 `docs/plugin-surfaces.json` 与适配文档                                                                                                                                                |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.2/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.2/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.2/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.2/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.2/docs/upgrade-2026-09-24.md#latest-2026-12-21)
