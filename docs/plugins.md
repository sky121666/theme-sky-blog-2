# 插件适配

本主题仅面向 **Halo `2.28.1+`** 与以下 **10 个已集成插件**，不引入未适配插件代码。

## 已集成插件清单

| 插件       | 插件 ID                 | 核对版本 | 适配内容                                                                                                                                                           | 前提与边界                                                                                                                                           |
| ---------- | ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 评论组件   | `PluginCommentWidget`   | `3.6.0`  | 高亮背景与图片宽度变量；`?comment-page=` 冷载/Swup 提前单实例挂载及分页 `popstate` 兼容；离页清 `medium-zoom-overlay`                                              | 需在后台开启「显示评论组件」；本地无真实多页控件，模拟回退通过                                                                                       |
| 网抑云音乐 | `plugin-ncm`            | `1.0.9`  | 强校验 `data-music-page-enabled`（`"true"`/`"false"`），桥接 `ncm:swup-ready` / `ncm:request-swup` 与 `visit.meta.ncmMusic` 保持切页不断歌；小播放器与卡片暗色变量 | 要求 Halo `2.28.1+`；已删除 `0.1.x` / `1.0.2` 旧兼容分支；前台不消费 `/music/v1/providers` 的 `effective` 扩展字段，文章音乐卡经只读夹具验证亮暗渲染 |
| 通行密钥   | `auth-passkey`          | `2.0.0`  | 双入口（`delegatedPasskey` / `formAuthProviders`）支持无 `PublicKeyCredential` 时主动告警 `#passkey-warn`、禁用并拦截点击/键盘激活                                 | 已删除 `<2.0.0` 版本守卫                                                                                                                             |
| 搜索组件   | `PluginSearchWidget`    | `1.8.0`  | `[SEARCH]` 按钮与 `search` 命令调用 `SearchWidget.open()`、`Esc` 关闭并恢复焦点、暗色变量                                                                          | 需开启「显示搜索按钮」                                                                                                                               |
| 代码高亮   | `shiki`                 | `1.5.2`  | 冷载与 Swup 切页自动升级 `<shiki-code>` Shadow DOM，保留横向滚动边界                                                                                               | 样例语言以文章实际为准                                                                                                                               |
| 超链接卡片 | `editor-hyperlink-card` | `1.9.2`  | 块级（`regular` / `small` / `grid`）与行内卡片终端暗色变量                                                                                                         | 沿用插件默认 DOM                                                                                                                                     |
| 投票       | `vote`                  | `1.1.3`  | 投票块与 `vote-user-modal` 共用暗色变量；离页清理弹窗防跨页串数据                                                                                                  | 只读验证通过，未提交真实投票                                                                                                                         |
| 抽奖       | `lottery`               | `1.1.0`  | 暗色变量与“活动不存在”空态样式                                                                                                                                     | 只读验证通过，未提交真实抽奖                                                                                                                         |
| 联系表单   | `PluginContactForm`     | `2.1.2`  | 暗色变量与离页清理 `halo-contact-form-auto-display`                                                                                                                | 本地已装 `2.1.2` 且禁用，未做运行态实测；上游 `2.1.3` 闭源单选校验修复无公开源码，保持 `2.1.2` 静态契约                                              |
| 图片灯箱   | `PluginLightGallery`    | `1.2.1`  | 沿用现有正文与 Swup 兼容                                                                                                                                           | 未改动                                                                                                                                               |

## 公共插件布局

- `templates/layout.html` 提供 `html(head, content)` 契约，未单独定制的插件公共页面会自动继承终端配色、页眉与页脚。
- 含页面专属 `<head>` 可执行脚本的页面会自动退化为整页导航，避免脚本重复或丢失。

## 未适配范围

暂未适配（已清理历史冗余代码）：`plugin-katex`、`text-diagram`（Mermaid）、`restricted-reading`、`ai-page-builder`、图库、商城等。历史静态守卫与源码印章见 [插件契约快照](./plugin-adaptation.md)。
