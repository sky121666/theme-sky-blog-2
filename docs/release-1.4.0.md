# 1.4.0

## 新增

- 原生代码块自动识别语言并渲染顶部粘滞栏（如 `$ cat snippet.ts`）与零位移 `[COPY] → [COPIED]` 复制状态按钮，跳过 `shiki-code` 组件。
- 文章页底部新增 `< PREV / NEXT >` 相邻文章导航栏与 `[COPY LINK]` 链接一键复制按钮；阅读滚动时实时高亮 `[TOC]` 当前所在章节。
- 全站列表（首页、归档、分类、标签、作者）与文章页、独立页全面接入 Swup 4 局部换页与悬停/触控 10s TTL 预取缓存：列表点击进入阅读页时支持行标题到正文标题的 FLIP 连续过渡，返回原列表时切换反向入场并在刚阅读的文章行显示荧光定位高亮。
- 加速核心交互热路径：移除终端命令输入硬编码延迟并缓存 `ls` 日期格式化器，将阅读器目录滚动高亮升级为脱离响应式代理的 $O(\log N)$ 二分查找与 $O(N)$ 去重索引。

## 修改

- 补充中英文阅读排版开关：标题启用 `text-wrap: balance`，正文段落启用 `text-wrap: pretty`，`:lang(zh)` 正文启用 `text-autospace` 与 `text-spacing-trim`（代码与等宽区除外）。
- 全局关闭触屏点击默认灰框，将手写 `:hover` 统一收入 `@media (hover: hover)`，为终端操作按钮补充 `:active` 微按压反馈，并收紧文件列表键盘 `↑/↓` 游标响应速度。
- 启用 `.scrollbar-terminal` 的 `scrollbar-gutter: stable` 消除跨页横向抖动，将空列表及空分类/标签升级为带恢复入口的终端空状态面板。
- 为 `[TOC]` 目录、移动端 `[TERMINAL +/−]` 抽屉、命令输出、慢网 `>160ms` 扫描进度条及桌面 Figlet 标题首次渲染补齐平滑可打断动效，同时完整遵循 `prefers-reduced-motion`。

## 删除

- 彻底移除遗留的 Pjax 兼容层（`window` `pjax:complete` 事件、`script[type="module"][data-pjax]` 脚本重放器、`[data-pjax="false"]` 选择器；服务端 `<shiki-code>` 与 `<comment-widget>` 原生接管，不再兼容依赖 `pjax:complete` 的客户端 `extraPathPatterns` 重渲染）及归档、分类、标签、作者列表文章链接的 `fullNavigation` 整页跳转限制。
- 移除全站散落的 `transition: all` 无边界过渡声明。

## 其他

- 最低支持 Halo 2.27.0。实测范围见 [兼容与验收记录](upgrade-2026-09-24.md#latest-2026-12-07)。
