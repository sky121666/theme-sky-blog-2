# v1.5.1 · 配色升级、质量修复与全技术栈依赖更新

| 项目       | 说明                                                                   |
| ---------- | ---------------------------------------------------------------------- |
| 最低核心   | Halo `2.28.1+`                                                         |
| 核对运行态 | Halo Pro `2.28.1`                                                      |
| 破坏性变更 | 无；完全向后兼容 `v1.5.0` 已有主题配置                                 |
| 升级说明   | 从 `v1.5.0` 升级无需迁移数据或重置配置（旧布尔配置自动兼容新开关控件） |

## 本版改动

| 模块                 | 核心改动                                                                                                                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 配色预设与设置项升级 | 新增 `dracula`（暗夜紫韵 `#bd93f9`/`#161421`）与 `nord`（极地冰蓝 `#88c0d0`/`#131820`）高对比度终端配色（共 8 套预设）；`custom` 模式新增可选 `custom_reading_color` 独立柔化文章正文阅读色；`$formkit: color` 显式声明 `format: hex`；11 项布尔配置全面升级为现代 `$formkit: switch` 控件                  |
| 模板与运行时质量修复 | 修复 `templates/layout.html` 的 `footer?.custom_head` 空安全访问并消除文章页重复 `postFinder.cursor` 查询；修复 SVG `xlink:href` 命名空间协议拦截（`src/common/navigation.ts`）、资源版本/头部契约与 UI 交互边缘问题；补齐 `templates/` 与 `src/styles/` 的 `@halo-contract` 源码契约印章                   |
| 插件基线与文档同步   | 核对 Halo `2.28.1` 及全部 10 个已集成插件最新稳定版：`editor-hyperlink-card` 静态兼容升级至 `1.10.0`（已实测 `1.9.2`），对齐 `plugin-ncm 1.0.9` 契约说明，并在 `docs/README.md` 补齐 `formal-invariants.md` 索引                                                                                            |
| 技术栈升级与 CI 门禁 | 升级 `alpinejs 3.17.6`、`figlet 1.13.2`、`vite 8.4.6`、`tailwindcss 4.3.5`、`eslint 10.17.0`、`typescript-eslint 8.77.0`、`prettier 3.10.3`、`jsdom 31.3.0`、`@halo-dev/theme-package-cli 1.2.0` 等至最新兼容版；清理 4 条冗余安全覆盖并修复至 **0 漏洞**；新增 SHA 钉死的 `.github/workflows/ci.yaml` 门禁 |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.1/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.1/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.1/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.1/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.1/docs/upgrade-2026-09-24.md#latest-2026-12-21)
