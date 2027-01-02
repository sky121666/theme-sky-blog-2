# Sky Blog 2

复古终端风格 Halo `2.28.1+` 博客主题。Swup 4 局部切页、全键盘指令导航、8 套内置终端配色与 11 项已集成插件适配。

[![Halo](https://img.shields.io/badge/Halo-2.28.1%2B-00ff00)](https://halo.run)
[![License](https://img.shields.io/badge/License-MIT-green)](https://github.com/sky121666/theme-sky-blog-2/blob/main/LICENSE)

[在线演示](https://www.5ee.net/?preview-theme=theme-sky-blog-2) · [Halo 应用市场](https://www.halo.run/store/apps/app-1xzraibt) · [Releases](https://github.com/sky121666/theme-sky-blog-2/releases) · [v1.5.6 更新说明](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/release-1.5.6.md) · [文档总览](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/README.md)

## 安装

| 依赖 | 最低版本  | 说明                       |
| ---- | --------- | -------------------------- |
| Halo | `2.28.1+` | 唯一支持基线，不再兼容旧版 |

1. 在「外观 → 主题」从应用市场安装，或上传 [Releases](https://github.com/sky121666/theme-sky-blog-2/releases) 中的 ZIP。
2. 在「外观 → 主题 → Sky Blog 2 → 主题设置」选择布局（经典文件表 / Unix 长列表）与配色预设。
3. 按需开启搜索、评论、登录入口、CRT 扫描线与首页模拟命令行。

> 仅适配 Halo `2.28.1+` 与最新插件，不再兼容 Halo `2.27.x / 2.28.0` 及旧插件协议；旧版站点请留用 [`v1.4.1`](https://github.com/sky121666/theme-sky-blog-2/releases/tag/v1.4.1)。

## 核心特性

| 模块                   | 核心能力                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 终端外观与双布局       | 经典文件表 / Unix 长列表、8 套配色（含完全自定义主色/背景色/阅读色）、12 种 ASCII 标题字体、可选 CRT 扫描线与闪烁（遵循减少动态效果）      |
| Swup 4 局部切页        | 列表、文章、独立页共享终端外壳与命令历史，无 Pjax 残留；切页上报阅读计数、恢复阅读位置、高亮返回条目，消除 `#main` 系统蓝框                |
| 全键盘指令与快捷键     | `ls` / `cd` / `next` / `prev` / `toc` / `jump` / `search`、Tab 补全、上下方向键命令历史及 Vim 阅读键                                       |
| 正文排版与懒加载       | 树形列表、代码块标题栏、媒体播放器外观；文章与独立页首图立即加载，其余图片 SSR + Swup 原生懒加载                                           |
| 认证网关与 Passkey 3.0 | 直载 ALTCHA `3.2.3` 与 JSEncrypt `3.5.4`（兼容 CE），协议链接白名单、窄屏换行、捕获阶段去空格校验、Passkey 双入口与四必保 DOM 钩子降级禁用 |

## 常用命令与快捷键

| 场景     | 命令 / 按键                                               | 说明                                                        |
| -------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| 列表导航 | `ls` · `cd <path>` · `cd ..` · `pd` / `pu`                | 浏览当前目录、切换分类/标签/分页（支持中文标题与 Tab 补全） |
| 文章操作 | `next` · `prev` · `toc` · `jump <n>` · `copy`             | 切换上下篇、查看/跳转目录、复制链接                         |
| 通用指令 | `search [关键词]` · `back` · `help` · `clear`             | 打开搜索弹窗、返回上页、查看帮助、清屏                      |
| 阅读键   | `j`/`↓` · `k`/`↑` · `Space`/`PgDn` · `Home`/`End` · `Esc` | 正文滚动、翻页、首尾跳转；`Esc` 退出命令框                  |

完整配置与命令清单见 [使用指南](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/guide.md)。

## 插件适配

| 插件                    | 版本                                      | 适配内容                                                                                                                                |
| ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `PluginCommentWidget`   | `3.6.0`                                   | 高亮/图片变量、`?comment-page=` 直达与分页回退兼容、离页清放大层                                                                        |
| `plugin-ncm`            | `1.0.13`（静态契约核对；已实测 `1.0.10`） | 强校验 `data-music-page-enabled`、Swup 握手不断歌、补齐 `.music-card[data-music-card]` 水合前暗色变量消除 CLS（零公开配置端点轮询）     |
| `auth-passkey`          | `3.0.0`（已实测只读渲染）                 | 双入口兼容（`>=3.0.0` 原生按钮 / `<3.0.0` 或直接 `/login` 委托回退）、四必保钩子、OIDC/`remember-me` 与不支持态禁用（须控制台独立启用） |
| `PluginSearchWidget`    | `1.8.0`                                   | `[SEARCH]` / `search` 命令打开、`Esc` 焦点恢复、暗色变量                                                                                |
| `shiki`                 | `1.5.2`                                   | 冷载与 Swup 自动升级高亮、横向滚动边界                                                                                                  |
| `editor-hyperlink-card` | `1.10.0`（已实测只读渲染）                | 块级（`regular` / `small` / `grid`）与行内卡片暗色变量（兼容 `@layer`）                                                                 |
| `vote`                  | `1.1.3`                                   | 投票块与弹窗暗色变量、离页清 `vote-user-modal` 防串数据                                                                                 |
| `lottery`               | `1.1.1`（已实测空态）                     | 暗色变量（`--lottery-bg` / `--lottery-text`）与空态样式（零 `sourceToken`/`drawSource`/`/recover` 调用）                                |
| `PluginContactForm`     | `2.2.0`（静态契约核对）                   | 覆盖 10 个自定义元素宿主双代变量（`--halo-contact-form-*` / `--cf-*`）、`color-scheme`、`--halo-contact-form-stack-offset` 与离页清弹窗 |
| `PluginLightGallery`    | `1.2.1`                                   | 沿用现有正文与 Swup 兼容                                                                                                                |
| `seo-tools`             | `1.12.1`（静态契约核对）                  | 双层 `th:block` 互斥守卫避免与内置 `seo-meta` 重复输出；Swup 同步 `profile:*`/`itemprop`/`JSON-LD`/`canonical` 与站外重定向静默回退     |

未适配相册、商城、KaTeX、Mermaid、限制阅读与 AI 页面工坊等第三方插件。详情见 [插件适配说明](https://github.com/sky121666/theme-sky-blog-2/blob/v1.5.6/docs/plugins.md)。

## 开发

环境：Node.js `>=24.15.0`、pnpm `12.x`（`zip` / `unzip` / `zipinfo`）。技术栈：Thymeleaf · Alpine.js · Swup 4 · Tailwind CSS 4 · Vite 8。

```bash
pnpm install
pnpm dev              # 监听构建前台资源
pnpm check            # 覆盖率测试、插件契约、格式、更新守卫与 ESLint
pnpm build            # 完整构建并严格验包 dist/*.zip
pnpm reload:theme     # 需配置 HALO_PAT；重载主题、清页面缓存并自动校验预览版本
```

## 交流

| 企业微信（备注进群）                                                                                                                                       | QQ 群                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| <img alt="企业微信" width="180" src="https://api.minio.yyds.pink/kunkunyu/files/2025/02/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20250212142105-pbceif.jpg" /> | <img alt="QQ 群" width="180" src="https://api.minio.yyds.pink/kunkunyu/files/2025/05/qq-708998089-iqowsh.webp" /> |

> 卖服务器的广告人请勿加群。

[MIT](https://github.com/sky121666/theme-sky-blog-2/blob/main/LICENSE)
