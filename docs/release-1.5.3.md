# v1.5.3 · 全站 SEO + GEO 深度优化与依赖工程精简

| 项目       | 说明                                           |
| ---------- | ---------------------------------------------- |
| 最低核心   | Halo `2.28.1+`                                 |
| 核对运行态 | Halo Pro `2.28.1`                              |
| 破坏性变更 | 无；零视觉变动，完全向后兼容 `v1.5.x` 已有配置 |
| 升级说明   | 从 `v1.5.x` 升级无需迁移数据或重置配置         |

## 本版改动

| 模块                              | 核心改动                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 全站 SEO + GEO 元数据与结构化数据 | 新增 `templates/modules/seo-meta.html` 并与 `seo-tools` 采用双层 `th:block` 严格互斥；统一绝对 URL 归一化与含年/月归档的 `canonical`；摘要去 HTML 并保留分页后缀；补齐全页面封面回退、完整 Open Graph / Twitter Card 及零 `null` 的 `WebSite` / `BlogPosting` / `WebPage` JSON-LD 结构化数据                                              |
| 索引控制、语义内链与首屏性能      | 补齐错误页 `noindex, nofollow` 与空列表/空归档/越界分页/`?preview-theme=` `noindex, follow`；文章页补齐 `rel="author"`、`sr-only` 更新时间及 `tabindex="-1"` 分类/标签语义内链；正文首图剥离 `loading="lazy"` 并补齐 `fetchpriority="high"`；补齐分页 `rel="prev/next"`、列表/认证页双语 `<title>` 与 ASCII 标题 `aria-hidden="true"`     |
| 页面数据瘦身与 Swup 契约增强      | `#halo-page-data` 分类/标签改为从 DOM 反读并显著瘦身（`/tags` `-79.1%`、`/categories` `-41.5%`）；`src/common/head-contract.ts` 支持 `profile:*` / `itemprop` 元数据同步，`src/common/navigation.ts` 支持跨站重定向静默回退整页导航                                                                                                       |
| 依赖精简与工程瘦身                | 直接依赖由 `26 → 15`（`node_modules` 占用减少 `56.1%`、`pnpm-lock.yaml` 减少 `33.1%`、零 `overrides`）；迁移至 `@tailwindcss/vite` + 纯 Tailwind v4 `@theme` 并移除 `@tailwindcss/typography`（`main.css` 减少 `10.4%`）；测试切换为原生 Node TS 执行、单趟确定性打包脚本 `scripts/build-theme-package.mjs` 与原生 `.githooks/pre-commit` |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.3/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.3/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.3/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.3/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.3/docs/upgrade-2026-09-24.md#latest-2026-12-21)
