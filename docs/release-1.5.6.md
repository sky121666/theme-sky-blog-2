# v1.5.6 · 原生 ESM 分包、滚动热路径零布局抖动与契约闭环

| 项目       | 说明                                   |
| ---------- | -------------------------------------- |
| 最低核心   | Halo `2.28.1+`                         |
| 核对运行态 | Halo Pro `2.28.1`                      |
| 破坏性变更 | 无；完全向后兼容 `v1.5.x` 已有配置     |
| 升级说明   | 从 `v1.5.x` 升级无需迁移数据或重置配置 |

## 本版改动

| 模块                          | 核心改动                                                                                                                                                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 原生 ESM 与 `figlet` 按需分包 | 构建输出由单文件 IIFE 升级为原生 ES Module（`main.js` + 动态 `figlet-*.js` 分包）；首屏关键路径 JS 从 `163,620 B`（gzip `54.46 kB`）降至 `149,713 B`（gzip `48.59 kB`，`-10.8%`）；移动端（`< 768px`）与文章/独立页冷载 **0 字节加载 `figlet`**                 |
| 文章滚动热路径零布局抖动      | `src/features/post-viewer.ts` 引入 `ResizeObserver` 几何快照与 `Float64Array` 标题偏移数组，滚动帧内 `getBoundingClientRect()` 调用从 `8.00 次/帧` 降至 **0 次/帧**，兼顾 120Hz 滚动流畅度与图片懒加载撑高后的动态刷新                                          |
| 工程与验包流水线提速          | 新增多核并发 `scripts/run-checks.mjs`，`pnpm check` 墙钟耗时从 `~4,048 ms` 压至 `~1,464 ms`（`2.76×` 提速）；`scripts/verify-theme-package.mjs` 改为内存解析 ZIP Central Directory 与 `zlib.inflateRawSync`，验包耗时从 `~230 ms` 压至 `~41 ms`（`5.58×` 提速） |
| 插件契约闭环与印章全覆盖      | 同步 `seo-tools 1.12.1`（互斥开关与元数据契约）、`plugin-ncm 1.0.13` 与 `shiki` 源码契约印章（`22/22 up-to-date`，`coverage: complete`）                                                                                                                        |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/upgrade-2026-09-24.md#latest-2026-12-21)
