# v1.5.5 · 全仓审计缺陷修复与冗余代码清理

| 项目       | 说明                                   |
| ---------- | -------------------------------------- |
| 最低核心   | Halo `2.28.1+`                         |
| 核对运行态 | Halo Pro `2.28.1`                      |
| 破坏性变更 | 无；完全向后兼容 `v1.5.x` 已有配置     |
| 升级说明   | 从 `v1.5.x` 升级无需迁移数据或重置配置 |

## 本版改动

| 模块                   | 核心改动                                                                                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 运行时与交互缺陷修复   | 修复桌面端 `<pre aria-hidden="true">` 导致 ASCII Art 标题不加载的高危 Bug；修复点击 `mailto:` / `tel:` 锁死 Swup `fullNavigationPending` 状态及 `<a href="">` 误报不安全 URL；修复文章页 `cd ..` / `cd ~` 自动补全及 URL 带底部标题 hash 但滚回顶部时错误高亮屏外标题 |
| 认证网关与模板样式修复 | 修复退出页（`/logout`）`<head>` 嵌套与确认退出 / ABORT 按钮默认态对比度；修复登录页密码框 `2.75rem` 右侧内边距避免与显隐按钮重叠及插件页触控高度                                                                                                                      |
| 工程钩子与测试质量加固 | 重写 `.githooks/pre-commit` 为单趟 NUL 安全 Node 脚本，修复 macOS BSD `awk` 多文件漏格式化与漏暂存高危 Bug；收紧 `verify-theme-updates.mjs` `/login` 守卫正则；补齐 ASCII 过期代际、emoji 代理对中间 tick、剪贴板回退与 `mailto:`/`tel:` 等回归测试                   |
| 重复与死代码清理       | 合并 3 处认证页密码显隐脚本至 `gateway_fragments/common.html` 并复用共享页脚片段；清理冗余 CSS 规则、未用导出及测试中不可达/永真 mock 断言块                                                                                                                          |

## 相关文档

[文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.5/docs/README.md) · [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.5/docs/guide.md) · [插件适配](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.5/docs/plugins.md) · [认证与网关](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.5/docs/auth.md) · [验收记录](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.5/docs/upgrade-2026-09-24.md#latest-2026-12-21)
