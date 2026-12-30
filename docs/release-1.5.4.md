# v1.5.4 · PluginContactForm 2.2.0 与 plugin-ncm 1.0.12 契约适配

| 项目       | 说明                                   |
| ---------- | -------------------------------------- |
| 最低核心   | Halo `2.28.1+`                         |
| 核对运行态 | Halo Pro `2.28.1`                      |
| 破坏性变更 | 无；完全向后兼容 `v1.5.x` 已有配置     |
| 升级说明   | 从 `v1.5.x` 升级无需迁移数据或重置配置 |

## 本版改动

| 模块                                       | 核心改动                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PluginContactForm`（`2.1.2 → 2.2.0`）适配 | 覆盖全部 10 个 `halo-contact-form*` 自定义元素宿主的双代 CSS 变量（`--halo-contact-form-*` 13 项 + `--cf-*` 13 项，基于 `color-mix` 兼容暗色预设与自定义亮色背景调色板并高于 `:host` / `@layer` 语义默认色）；同步明暗 `color-scheme`；新增 `--halo-contact-form-stack-offset: 5.5rem` 避让底部终端命令栏与右下角小播放器；显式高亮错误/单选校验提示色（`#ef4444` / 浅色 `#dc2626`）；保留 Swup 复用加载器与离页清理 `halo-contact-form-auto-display`。注：属闭源发行，本版已完成静态契约核对，运行态实测待实站启用并升级 `2.2.0` 后人工复核 |
| `plugin-ncm`（`1.0.10 → 1.0.12`）适配      | 核对 `v1.0.10...v1.0.12` 源码差异确认前台小播放器、文章卡片与 Swup / `<head>` 持久化协议零破坏；保留 `card.js` `data-music-page-enabled` 强校验与 `:is(.ncm-card[data-music-card], .music-card[data-music-card], .ncm-card[data-ncm-card])` 水合前/后样式；新增静态守卫禁止直接轮询 `/apis/api.music.5ee.net/v1alpha1/{branding,providers,config-defaults}` 限流公开端点。注：静态契约与源码差异核对通过，已实测版本仍为 `1.0.10`（`1.0.12` 待实站升级后人工复核）                                                                           |
| 契约印章、守卫与文档同步                   | 补齐/升级 `src/styles/base.css`、`src/styles/content.css`、`src/common/head-contract.ts` 的 `@halo-contract` 源码印章至 `2.2.0` / `1.0.12`（`20/20 upToDate`）；扩容 `scripts/plugin-contracts.mjs` 与 `scripts/templates-and-auth.test.mjs` 静态守卫；同步更新 `README.md`、`docs/plugins.md`、`docs/plugin-adaptation.md` 与 `docs/plugin-surfaces.json`                                                                                                                                                                                   |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.4/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.4/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.4/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.4/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.4/docs/upgrade-2026-09-24.md#latest-2026-12-21)
