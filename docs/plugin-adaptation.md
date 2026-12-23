# 主题本地插件兼容契约（2026-07 历史快照）

本页保留 2026-07-17/18 的 Halo、插件版本和真页证据基线；`Static-only / live-not-run surfaces` 与 `repository-static` 条目用于校验当前仓库 `HEAD` 的静态集成守卫是否完整。当前版本见 [Halo 2.28.1 兼容与验收](upgrade-2026-09-24.md#latest-2026-12-21)。下方的 `confirmed` 对应表内记录的版本和日期，下方验证记录另列后续隔离回归与 Halo 2.28.1 只读实测，原有四项历史集成记录保持不变。

本历史矩阵严格区分以下四类版本：

- `Installed version`：本次运行环境里安装且启用的版本。
- `Shared source baseline`：全局 `halo-plugin-*` source skill 当前维护的源码基线；没有对应 skill 时必须写 `unavailable`。
- `Contract version`：本主题实现时所依据的本地兼容契约版本，不跟随“最新版本”自动变化。
- `Tested version`：已在真页完成对应表面验证的版本；未完成真页验证时必须留空为 `—`。

`Latest verified upstream` 只是指定日期的上游审计快照，不是主题契约，也不能作为已测试结论。

## Version context

| Key                | Value        | Evidence                                              |
| ------------------ | ------------ | ----------------------------------------------------- |
| snapshotDate       | `2026-07-17` | 本地 Halo、应用市场和共享 source skill 的同日审计快照 |
| runtimeTarget      | `local Halo` | 当前主题真页验证环境                                  |
| runtimeHaloVersion | `2.25.4`     | 本地 Halo 运行态                                      |
| themeHaloRequires  | `>=2.23.0`   | 2026-07 当时的 `theme.yaml` 主题最低版本              |
| shikiHaloRequires  | `>=2.25.0`   | `plugin-shiki` 1.4.1 的插件运行最低版本               |

`plugin-shiki` 是可选插件。它的 `>=2.25.0` 只约束启用该插件的 Halo 运行环境，不会把此历史快照的主题最低版本从 `>=2.23.0` 抬高；本版实际最低版本以当前 `theme.yaml` 为准。

## Runtime inventory

| Plugin                  | Runtime ID              | Installed version | State   | Evidence                                                   |
| ----------------------- | ----------------------- | ----------------- | ------- | ---------------------------------------------------------- |
| `PluginSearchWidget`    | `PluginSearchWidget`    | `1.7.1`           | started | 本地 Halo 插件运行态                                       |
| `PluginCommentWidget`   | `PluginCommentWidget`   | `3.1.2`           | started | 本地 Halo 插件运行态；临时开启真页测试后已恢复评论开关原值 |
| `plugin-shiki`          | `shiki`                 | `1.4.1`           | started | 本地 Halo 插件运行态；代码文章真页样本已验证               |
| `editor-hyperlink-card` | `editor-hyperlink-card` | `1.9.2`           | started | 本地 Halo 插件运行态                                       |

## Compatibility matrix

允许的 `Status` 值为 `confirmed`、`compatible-tested`、`inferred`、`unconfirmed`、`not-adapted`。只有与插件、版本和表面相匹配的真页 `pass` 证据，才能把状态提升为 `confirmed` 或 `compatible-tested`。

| Plugin                  | Surface                                                                                        | Installed version | Shared source baseline | Latest verified upstream | Contract version | Tested version | Status      | Evidence                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------- | ----------------- | ---------------------- | ------------------------ | ---------------- | -------------- | ----------- | --------------------------------------------------------- |
| `PluginSearchWidget`    | 页脚语义化搜索入口与 `SearchWidget.open()` 弹窗                                                | `1.7.1`           | `1.7.1`                | `1.7.1`                  | `1.7.1`          | `1.7.1`        | `confirmed` | `live-search-2026-07-18`, `static-contract-2026-07-18`    |
| `PluginCommentWidget`   | Post guard、`<halo:comment>` 资源标识、局部导航契约判定与完整导航退化、`<comment-widget>` 渲染 | `3.1.2`           | `3.1.2`                | `3.1.2`                  | `3.1.2`          | `3.1.2`        | `confirmed` | `live-comment-2026-07-18`, `static-contract-2026-07-18`   |
| `plugin-shiki`          | Post 的 `shiki-code` 自定义元素与 Shadow DOM 高亮渲染                                          | `1.4.1`           | `1.4.1`                | `1.4.1`                  | `1.4.1`          | `1.4.1`        | `confirmed` | `live-shiki-2026-07-18`, `static-contract-2026-07-18`     |
| `editor-hyperlink-card` | 文章页 3 种块卡片与 1 个行内卡片 DOM 渲染                                                      | `1.9.2`           | `unavailable`          | `1.9.2`                  | `1.9.2`          | `1.9.2`        | `confirmed` | `live-hyperlink-2026-07-18`, `static-contract-2026-07-18` |

`editor-hyperlink-card` 当前没有对应的共享 source skill，因此 `Shared source baseline` 明确记录为 `unavailable`；上游审计版本不能回填到该字段。

## Static-only / live-not-run surfaces

以下表面保留静态守卫，但没有混入上表的 `confirmed` 真页范围：

`Surface IDs` 是静态契约验证器读取的机器真值，必须与源码守卫一一对应；自然语言描述只用于解释范围，不能替代或扩张这些 ID。

| Plugin                  | Static-only surface                                                                                                                           | Surface IDs                                                                                                        | State                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| `PluginSearchWidget`    | 终端 `search` 命令与搜索 CSS 变量                                                                                                             | `terminal-search-command`, `search-css-variables`                                                                  | static-guarded / live-not-run |
| `PluginCommentWidget`   | SinglePage guard / 资源标识、评论 CSS 变量与 Swup 评论组件托管生命周期                                                                        | `single-page-comment-guard`, `comment-resource-identity`, `comment-css-variables`, `comment-swup-widget-lifecycle` | static-guarded / live-not-run |
| `plugin-shiki`          | `shiki-code` 自定义元素无 Pjax 事件边界、完整 head 生命周期边界与可选插件最低 Halo 版本                                                       | `shiki-custom-element-boundary`, `head-lifecycle-boundary`, `shiki-minimum-halo-version`                           | static-guarded / live-not-run |
| `editor-hyperlink-card` | 官方链接卡片 CSS 变量                                                                                                                         | `hyperlink-card-css-variables`                                                                                     | static-guarded / live-not-run |
| `plugin-ncm`            | `1.0.9` `data-music-page-enabled` 严格校验复用与 Swup 4 桥接（`ncm:swup-ready` / `visit.meta.ncmMusic`，已清理 `0.1.x` / `1.0.2` 旧兼容分支） | `music-card`                                                                                                       | static-guarded / live-not-run |

`PluginCommentWidget` 的 `<halo:comment>` 输出包含导入同源 `comment-widget.js` 并调用 `init()` 的内联 `<script type="module">`（上游模板带有 `data-pjax` 属性）。主题在 Swup 局部导航期间不保留通用的模块重放器，也不耦合 `data-pjax` 选择器，而是由 `post-navigation.ts` 精确识别官方 `Post` / `SinglePage` 评论初始化块、移除内联脚本并按需加载 `comment-widget` 自定义元素，再通过 `IntersectionObserver` 在进入视口或命中 `#halo-comment` 锚点时挂载组件、离开页面时断开观察器。未识别的第三方评论实现保持 `data-navigation-exit="full"` 整页回退保护。

`plugin-shiki` 在普通 `Post` / `SinglePage` 下由服务端输出 `<shiki-code>` 自定义元素，Swup 替换 `#main` 时浏览器自动升级并渲染 Shadow DOM 高亮，无需也不再派发任何 Pjax 兼容事件。当前页与目标页除 title、SEO meta、canonical / alternate / prev / next、JSON-LD 及未标记内联 `<style>` 外的可执行与外链资源契约一致时直接完成 Swup 替换；页面元数据按目标响应精确同步，可执行脚本、外链资源或扩展生命周期节点变化时自动切换为整页导航。未标记的内联 `<style>` 不参与 Head 生命周期比较；带 `data-theme-navigation-style` 的主题声明式样式仍纳入契约。

## Halo core surfaces

以下能力来自 Halo Core，不单独伪装成插件版本行：

| Surface                                  | Provider                          | Theme constraint | Static contract                                  |
| ---------------------------------------- | --------------------------------- | ---------------- | ------------------------------------------------ |
| `<halo:footer />`                        | Halo Core                         | `>=2.23.0`       | 布局模板保留官方 footer 注入点                   |
| `haloCommentEnabled` 与 `<halo:comment>` | Halo Core + Comment Widget 集成点 | `>=2.23.0`       | Post / SinglePage 同时校验开关、可用性和资源标识 |
| 分类、标签、贡献者 Finder 与内容 API     | Halo Core                         | `>=2.23.0`       | 由主题核心更新验证覆盖，不归入插件矩阵           |

## Verification ledger

后续真页补测应追加新的证据行；只有 `Evidence type=live-page`、`Result=pass` 且 `Environment` 不是 `repository`，同时 `Plugin`、`Version`、`Scope` 与矩阵表面相符时，才同步更新矩阵的 `Tested version` 和 `Status`。`not-run`、静态检查或仅安装成功都不能替代真页结论。

| Evidence ID                  | Date         | Environment                      | Plugin                               | Version                         | Result | Scope                                                                                                                                                             | Notes                                                                                                                                                                                                                                                                                                                       | Evidence type       |
| ---------------------------- | ------------ | -------------------------------- | ------------------------------------ | ------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `live-search-2026-07-17`     | `2026-07-17` | local Halo 2.25.4                | `PluginSearchWidget`                 | `1.7.1`                         | `pass` | 页脚搜索按钮渲染并打开搜索弹窗                                                                                                                                    | 真页交互通过                                                                                                                                                                                                                                                                                                                | `live-page`         |
| `live-hyperlink-2026-07-17`  | `2026-07-17` | local Halo 2.25.4                | `editor-hyperlink-card`              | `1.9.2`                         | `pass` | 文章页 3 个块卡片和 1 个行内卡片渲染                                                                                                                              | 真页 DOM 与样式通过                                                                                                                                                                                                                                                                                                         | `live-page`         |
| `live-comment-2026-07-17`    | `2026-07-17` | local Halo 2.25.4                | `PluginCommentWidget`                | `3.1.2`                         | `pass` | 首页局部导航进入文章、内联模块执行完成、`<comment-widget>` 懒加载渲染与页面就绪时序                                                                               | 临时开启评论后真页通过；`page-ready` 约 167 ms；已恢复 `show_comments=false`                                                                                                                                                                                                                                                | `live-page`         |
| `live-shiki-2026-07-17`      | `2026-07-17` | local Halo 2.25.4                | `plugin-shiki`                       | `1.4.1`                         | `pass` | 局部导航进入代码文章后 `shiki-code` 自定义元素、Shadow DOM 高亮、语言标题与代码内容渲染                                                                           | 真页识别 26 个 `shiki-code`，高亮输出通过                                                                                                                                                                                                                                                                                   | `live-page`         |
| `live-search-2026-07-18`     | `2026-07-18` | local Halo 2.25.4 / theme 1.2.11 | `PluginSearchWidget`                 | `1.7.1`                         | `pass` | 页脚搜索按钮渲染，搜索弹窗打开/关闭，Escape 后焦点恢复至 `[SEARCH]` 按钮                                                                                          | 前台资源为 `v=1.2.11`；无脚本异常                                                                                                                                                                                                                                                                                           | `live-page`         |
| `live-hyperlink-2026-07-18`  | `2026-07-18` | local Halo 2.25.4 / theme 1.2.11 | `editor-hyperlink-card`              | `1.9.2`                         | `pass` | 文章页 3 个块卡片和 1 个行内卡片在 390 px 视口全部可见                                                                                                            | 页面、main 均无横向溢出；无脚本异常                                                                                                                                                                                                                                                                                         | `live-page`         |
| `live-comment-2026-07-18`    | `2026-07-18` | local Halo 2.25.4 / theme 1.2.11 | `PluginCommentWidget`                | `3.1.2`                         | `pass` | 首页点击文章先发起局部导航 Fetch；Head 生命周期差异触发完整 Document 退化，滚动入视口后 `<comment-widget>` 建立 Shadow DOM 并渲染                                 | 临时开启真页测试后已恢复 `show_comments=false`；无脚本异常                                                                                                                                                                                                                                                                  | `live-page`         |
| `live-shiki-2026-07-18`      | `2026-07-18` | local Halo 2.25.4 / theme 1.2.11 | `plugin-shiki`                       | `1.4.1`                         | `pass` | 代码文章 26 个 `shiki-code` 均建立可见 Shadow DOM；390 px 下页面无横向溢出                                                                                        | 主题容器与代码组件均未越出视口；无脚本异常                                                                                                                                                                                                                                                                                  | `live-page`         |
| `static-contract-2026-07-18` | `2026-07-18` | repository                       | all listed surfaces                  | `theme.yaml spec.version`       | `pass` | 模板 guard / tag、`SearchWidget.open()`、CSS DOM / 变量、Swup 评论组件托管与无 Pjax 边界、完整 head 边界、页面元数据同步、BFCache 解锁、Halo / Shiki 最低版本条件 | `node scripts/plugin-contracts.mjs`、DOM 回归与 Node 测试通过                                                                                                                                                                                                                                                               | `repository-static` |
| `fixture-ncm-2026-12-12`     | `2026-12-12` | 本地预览 Chromium                | `plugin-ncm`                         | `1.0.2`                         | `pass` | `music-card`                                                                                                                                                      | 下文音乐卡片换页回归，入口 SHA-256 9347ccdd2b67a7ed218a5b595ef93ae011af6653dc73f0d83fe5e751202ebab0                                                                                                                                                                                                                         | `fixture`           |
| `live-halo228-2026-12-21`    | `2026-12-21` | local Halo Pro 2.28.1 / preview  | `Search/Comment/Shiki/Hyperlink/NCM` | `1.8.0/3.6.0/1.5.2/1.9.2/1.0.7` | `pass` | 双视口 `1440×900` / `390×844`（明/暗）Swup 局部往返、图片懒加载、`?comment-page=` 挂载、ALTCHA 3.2.3、Passkey 降级与 `/signup` 捕获阶段 trim                      | 匿名 `preview-theme=theme-sky-blog-2`，最新入口 SHA-256 `27e7558142c39d560bf27da731599e6db5bb5221d8d0416fbcd4f213a4723a7a`；CSS `20/20`、JS `8/8` 匹配、`0` `pageerror`、`0` 非预期 4xx/5xx；详见 [Halo 2.28.1 兼容与验收](upgrade-2026-09-24.md#latest-2026-12-21)                                                         | `live-page`         |
| `live-ncm109-2026-12-23`     | `2026-12-23` | local Halo Pro 2.28.1 / preview  | `plugin-ncm`                         | `1.0.9`                         | `pass` | `music-card`、双全局播放器 API、`/music`、`musicFinder` 公开源/精选歌单只读联动、Swup 续播与新旧文章卡片亮暗渲染                                                  | 匿名 `preview-theme=theme-sky-blog-2`，入口 SHA-256 `27e7558142c39d560bf27da731599e6db5bb5221d8d0416fbcd4f213a4723a7a`（与本地逐字节一致）；双 API 方法齐备且 `playPlaylist` 载入 227 首队列、5 跳 Swup + `/music` 弹窗往返保留同一文档与 `iframe`、新旧卡片（响应注入只读夹具）明暗及禁用音乐页降级均通过、`0` `pageerror` | `live-page`         |

## Static validation

运行：

```bash
pnpm verify:plugin-contracts
pnpm test
```

验证器只证明仓库内契约仍存在，不会把静态通过自动解释为插件真页兼容。新增插件版本时，应按以下顺序更新：安装态证据 → source 基线审计 → 本地契约审查 → 真页测试 → `Tested version` / `Status`。

### 2026-12-12 音乐卡片换页回归

本地 Halo 预览，Chromium 独立会话。使用当前工作区的临时生产构建，入口脚本 SHA-256 为 `9347ccdd2b67a7ed218a5b595ef93ae011af6653dc73f0d83fe5e751202ebab0`。契约依据为技能仓 `235913d3e6eb3d79cc5688c926b61bcd9a424ac4` 中的 `plugin-ncm@1.0.2`。本次仅在浏览器响应里注入两代文章卡片，使用公开曲目和实际只读 API，屏蔽写请求。测试类型为 `fixture`，未发布构建，未改动站点内容。

- 首页进入第一篇文章时保留文档，两代卡片均初始化。连续进入第二篇带锚点的文章，再回首页。每份带卡文档只有一份卡片脚本。
- 本机资源支持换页重扫，两个卡片接口均返回 200。切页期间同一文档持续播放，播放位置由 0.58 秒增长至 1.60 秒。
- 固定上游提交 `ec21c4672b6995f91bd5691d64b667ed498d8ab8` 的卡片脚本只扫描一次。第二篇带卡文章整页加载并保留锚点，重新建立播放器实例。不能据此推断整页交接可无缝续播。
- 未验证个人账号、付费曲目、私有音源及实际编辑器保存流程。
