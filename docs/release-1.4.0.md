# 1.4.0

## 新增

- **全站 Swup 4 局部换页与悬停预取**：首页、归档、分类、标签、作者列表与文章页、独立页（`SinglePage`）全面接入 Swup 4 局部换页（保留终端外壳与浮动播放器，独立页同步支持阅读计数与官方评论组件生命周期）；悬停或触控同源链接触发 10 秒 TTL 预取缓存（最多 8 条、遵循 `Save-Data`、支持 `AbortSignal` 取消竞态与 `cache: "no-cache"`）。
- **换页连续性动效**：从列表点击进入阅读页时提供行标题到正文标题的 FLIP 平滑过渡；点击 `[BACK]` 或浏览器后退返回原列表时切换反向入场，并在刚阅读的文章行显示荧光定位高亮。
- **原生代码块顶栏与一键复制**：自动识别 30+ 语言并渲染粘滞顶栏（如 `$ cat snippet.ts`）与零位移三态复制按钮（`[COPY] → [COPIED] / [FAILED]`），自动跳过 `shiki-code` 组件。
- **文章阅读增强**：内联 `[TOC]` 随滚动实时高亮当前章节（`aria-current="location"`）；文末新增 `< PREV / NEXT >` 相邻文章导航栏与 `[COPY LINK]` 一键复制按钮。
- **终端空状态面板**：空列表、空分类/标签总表及越界分页统一升级为带恢复入口的 `[0 FILES]` / `[0 ENTRIES]` / `[EOF]` 面板。

## 修改

- **核心交互热路径加速**：
  - 移除终端命令执行硬编码 `50ms` 延迟，单例缓存 `Intl.DateTimeFormat` 并增加 256 项日期格式化记忆表（`ls` 基准提速约 893×）；
  - 目录滚动高亮改用脱离 Alpine 响应式代理的闭包数组与 `O(log N)` 二分查找（256 标题单帧基准提速约 198×）；
  - 目录标题 ID 去重升级为 `O(N)` `Set` + `Map` 索引。
- **非阻塞评论加载**：文章与独立页评论组件改为先同步渲染正文、滚动进入评论区后再异步挂载 `<comment-widget>`，加载超时（5 秒）或失败仅记录警告，不再阻塞页面交互。
- **中英文排版与微交互**：标题启用 `text-wrap: balance`，正文启用 `text-wrap: pretty`，`:lang(zh)` 正文启用 `text-autospace` 与 `text-spacing-trim`（代码与等宽区除外）；`.scrollbar-terminal` 启用 `scrollbar-gutter: stable` 消除跨页横向抖动；关闭触屏默认灰框，`:hover` 统一收入 `@media (hover: hover)`，补充 `.terminal-action-btn` 按压反馈并收紧列表键盘 `↑/↓` 游标响应；补齐 `[TOC]`、移动端 `[TERMINAL +/−]` 抽屉、慢网 `>160ms` 扫描条与 Figlet 标题首次渲染动效，完整遵循 `prefers-reduced-motion`。
- **架构精简**：折叠 7 个单点胶水模块并拆出独立的 `<head>` 契约与插件适配器模块 `src/common/head-contract.ts`；在新增代码块增强、FLIP 过渡与预取缓存的前提下，前台脚本 `main.iife.js` 仍较 `v1.3.1`（`164,569 B`）净缩减 `6,941 B` 至 `157,628 B`。

## 修复

- **导航与历史栈**：修复慢请求在途点击页内 `#hash` 丢失返回来源与历史深度、`[BACK]` 在锚点跳转超过浏览器历史上限时误退锚点、漏放行 `<a download>`、列表键盘 `Enter` 劫持 `download` / `target="_blank"` / `[data-no-swup]` / `[rel~="external"]`、在途预取忽略 `AbortSignal` 及 `stop()` 后回填缓存、搜索结果切页时焦点被抢回 `[SEARCH]`、畸形 `href` / `<base>` 触发未捕获异常或冒泡导致 Swup 报错 `Invalid URL`，以及 BFCache 恢复后 `#main` 残留 `.loading` / `aria-busy` 等问题。
- **虚拟文件系统与终端**：修复 `normalizePath("~/blogger")` 与 `getParentPath` 尾斜杠越界、含 `/` 或 `.` / `..` / `~` / 纯空白标题破坏 `Tab → cd` 补全闭包、子目录 `~notes` 误判主目录、`autocomplete` 尾斜杠路径返回空列表、`cd` 折叠连续空格参数、切页后旧 `ls` 残留 `Loading...`、`jump` 接受非纯正整数（如 `1abc`），以及非法 `<html lang>` 导致 `Intl.DateTimeFormat` 抛错。
- **阅读器、缓存与模板**：修复重复作者标题 `id`、空白标题占位 `id` 与正文外 DOM `id`（如 `#main`）冲突、卸载标题触发滚动回退未重置下标、首页文章缓存被过期在途 API 响应覆盖及 `slug` / `permalink` 变更未失效、代码块语言 `constructor` / `toString` 命中 `Object.prototype`、`typewriter` 拆分 Emoji 代理对，以及 `layout.html` 中 `basic` / `footer` 配置项缺少空安全访问。

## 删除

- **破坏性变更（插件兼容提示）**：彻底移除遗留的 Pjax 兼容层（`window` `pjax:complete` 事件、`script[type="module"][data-pjax]` 脚本重放器、`[data-pjax="false"]` 选择器）及归档、分类、标签、作者列表文章链接的 `fullNavigation` 整页跳转限制。官方评论与 Shiki 等现代插件已原生适配；若站点使用强依赖 `pjax:complete` 的第三方旧插件，需自行退化为整页加载。
- 移除全站散落的 `transition: all` 无边界过渡声明。

## 其他

- **依赖安全与验证**：更新 `pnpm-workspace.yaml` 中 `glob@14.0.6`、`minimatch@11.0.10` 与 `cross-spawn@7.1.1` 限定覆盖，`pnpm audit` 为 **0 漏洞**；新增零依赖可收缩属性测试套件与形式化不变量证明（10 项不变量、21 个已修复反例），覆盖率门禁收紧至 `95% / 85% / 92%`（实测 `98.51%` 行 / `87.53%` 分支 / `96.85%` 函数）。
- **最低要求与记录**：最低支持 **Halo 2.27.0**；详细实测范围与已知说明见 [兼容与验收记录](upgrade-2026-09-24.md#latest-2026-12-07)，不变量证明与反例目录见 [形式化不变量证明](formal-invariants.md)。
