# 隐式不变量形式化证明、反例目录与属性测试映射

本文档形式化刻画 `theme-sky-blog-2` 核心运行时的 **10 项隐式不变量（$I_1 \dots I\_{10}$）**，记录审计与属性测试（PBT）中实际发现并修复的 **21 个最小反例（$C_1 \dots C\_{21}$）**，给出修复后不变量的形式化证明，并映射到 [scripts/invariants.property.test.mjs](../scripts/invariants.property.test.mjs) 中的可执行属性测试。

---

## 1. 审计与属性测试发现的 21 个真实反例（Counterexamples）

在对隐式不变量进行形式化建模、全量源码逐行审计与随机属性测试（QuickCheck 收缩器）过程中，我们在代码中找出了以下 21 个具体反例并全部修复：

| 编号          | 违反的不变量                          | 最小反例输入（Witness）                                                                                       | 修复前实际行为（反例现象）                                                                                                                                             | 根因与修复方案                                                                                                                                                                                                                                        | 对应属性测试                        |
| ------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **$C_1$**     | $I_5$ 历史栈深度守恒                  | `/archives` $\to$ `/article` $\to$ 发起 `/slow`（未返回）$\to$ 点击页内 `#s1`                                 | `history.state.themePreviousUrl` 丢失为 `undefined`，`themeSourceHistoryDepth` 被重置为 `1`（实际栈偏移为 `2`），点击 `[BACK]` 无法退回 `/archives`                    | Swup 在请求发起时已 `pushState` 空白临时槽位覆盖 `history.state`。修复：在 `PartialPageNavigator` 中维护已提交的 `displayedState`，在 `pendingAddress` 分支从 `displayedState` 继承 `themePreviousUrl` 并将深度 `+1` 后 `replaceState` 回收该临时槽位 | `Property 4`                        |
| **$C_2$**     | $I_3$ 补全 $\leftrightarrow$ 寻址闭包 | 文章 `spec: { title: "CI/CD 实践", slug: null }`                                                              | `Tab` 补全生成 `cd CI/CD 实践`，回车后 `resolvePath` 将 `/` 拆成两级目录 `~/blog/CI/CD 实践`，报错 `no such file or directory`                                         | `mapPostsToDirectoryEntries` 未对回退 `slug` 做 `/` 转义。修复：在 `getPostSlug`、`getTaxonomySlug` 与 `handleLs` 入口统一施加同态映射 $\sigma(s)=s.\text{replaceAll}(\text{"/"}, \text{"-"})$                                                        | `Property 2`                        |
| **$C_3$**     | $I_1$ 虚拟根目录封闭性                | `normalizePath("~/blogger")` 或 `normalizePath("~/blog../..")`                                                | 返回 `"~/blogger"` / `"~/blog.."`，逃逸出 `~/blog` 虚拟根                                                                                                              | 原实现使用 `!path.startsWith("~/blog")` 判断前缀，误将 `"~/blogger"` 识别为已在 `~/blog/` 下。修复：固定初始栈 `stack = ["~", "blog"]`，仅匹配精确边界 `~/blog` 或 `~/blog/`，且仅在 `stack.length > 2` 时响应 `..` 出栈                              | `Property 1`                        |
| **$C_4$**     | $I_8$ 目录 ID 两两唯一性              | `<h2 id="intro">A</h2><h2 id="intro">B</h2>`                                                                  | `getArticleToc` 输出两个 `id: "intro"`，破坏 Alpine `:key="item.id"` 且 `jump 2` 跳到第 1 节                                                                           | 原 `if (!heading.id)` 跳过了编辑器生成的重复 `id`。修复：维护 `seen: Set<string>` 与 $O(1)$ `nextSuffix: Map<string, number>`，对空 `id` 或已见 `id` 自动后缀去重                                                                                     | `Property 7`                        |
| **$C_5$**     | $I_8$ 严格正整数跳转契约              | `dispatchCommand("jump", "1abc", "~/blog")` 或 `"1.5"`                                                        | `Number.parseInt("1abc", 10)` 静默截断为 `1` 并跳转到第 1 节                                                                                                           | `parseInt` 允许非数字后缀。修复：使用 `/^[1-9]\d*$/` 校验完整参数字符串                                                                                                                                                                               | `Property 7`                        |
| **$C_6$**     | $I_5$ 原生下载链接旁路                | 正文内点击 `<a href="/demo.html" download="demo.html">`                                                       | 自定义 `ignoreVisit` 覆盖了 Swup 默认规则但漏判 `[download]`，导致 Swup 拦截抓取 HTML 并替换 `#main` 而非触发浏览器下载                                                | 在 `ignoreVisit` 入口补充 `el.hasAttribute("download")` 直接返回 `true` 且不调用 `preventDefault()`                                                                                                                                                   | `Property 4`                        |
| **$C_7$**     | $I_8$ 空白标题 DOM ID 不干扰滚动定位  | `<h3 id="sec">   </h3>`（`top: -199`）后接 `<h3 id="sec">正文</h3>`（`top: 156`）                             | **由 PBT `Property 7` 第 15 轮随机生成自动捕获**：`postViewer` 的 `document.getElementById("sec")` 命中了被 TOC 跳过的空白 `<h3>`，导致激活章节计算错误                | 空白标题虽不进入 `tocItems`，但仍占据 DOM `id`。修复：空白标题若携带 `heading.id`，同样记入 `seen.add(heading.id)`，迫使后续同名有效标题去重为 `sec-2`                                                                                                | `Property 7`                        |
| **$C_8$**     | $I_8$ 标题 ID 与正文外元素 ID 不交    | 正文外存在 `<main id="main">`，正文内作者手写 `<h2 id="main">Main</h2>`                                       | `if (!heading.id \|\| seen.has(heading.id))` 未检查 `externalIds`，保留重复的 `id="main"`，导致 `document.getElementById("main")` 命中外壳容器而非章节                 | 修复：改为 `if (!heading.id \|\| isTaken(heading.id, heading))`，在保留无冲突作者 `id`（`reserved.get(id) === heading`）的同时对与正文外 `[id]` 冲突的标题自动后缀去重                                                                                | `Property 7`                        |
| **$C_9$**     | $I_8$ / 预取取消即时性                | 二分查找命中已卸载节点触发 `fallbackLinear`；或慢速预取未返回时点击被中止/超时                                | `fallbackLinear` 未重置 `best = -1` 且 `resolveEl` 未检 `isConnected`；`takePrefetched` 等待在途预取时忽略 `AbortSignal`，导致取消/超时被慢预取阻塞                    | 修复：`resolveEl` 补充 `!el.isConnected` 且回退前重置 `best = -1`；`prefetch` 在 `stop()`/`navigateFully()` 后丢弃落盘，`takePrefetched` 与 `AbortSignal` 竞态返回                                                                                    | `Property 7` / `navigation-runtime` |
| **$C\_{10}$** | $I_3$ 补全 $\leftrightarrow$ 寻址闭包 | 文章 `title` / `slug` 为 `"."`、`".."`、`"~"` 或纯空白 `"   "`；或在子目录内打开 `"~notes"`                   | `safeSegment` 放行路径别名导致 `cd ..` 退回上级、`resolvePath("~notes", "~/blog/categories/dev")` 误判为绝对主目录                                                     | 修复：导出统一 `safeSegment` 裁剪首尾空白并将 `"."`/`".."`/`"~"` 映射至回退值；`resolvePath` 仅将 `"~"` 与 `"~/..."` 视为主目录前缀，`commands.ts` 复用同一函数                                                                                       | `Property 1` / `Property 2`         |
| **$C\_{11}$** | $I_2$ 父路径正规化与根封闭            | `getParentPath("~/blog/archives/")` 或 `getParentPath("~/blogger")`                                           | 尾部 `/` 使 `pop()` 仅弹出空段而停留在原目录；非法前缀 `~/blogger` 返回 `"~"` 逃逸虚拟根                                                                               | 修复：`getParentPath` 先经 `normalizePath` 规约后再出栈，对任意输入均封闭于 `~/blog`                                                                                                                                                                  | `Property 1`                        |
| **$C\_{12}$** | $I_7$ 首页缓存并发一致性与健壮性      | `ensureHomePostsLoaded` 在途时导航回 `/` 触发新文章/改 `slug`/`permalink`；或 `urls.home = "http://["`        | 过期 API 响应回写覆盖新渲染的 `homePosts` 并锁定 5 分钟 TTL；改 `slug`/`permalink` 不触发失效；畸形 `homeUrl` 抛出 `TypeError`                                         | 修复：引入单调 `homePostsEpoch` 并在失效时清空 `fetchInFlight`、丢弃过期回写；`matchesPrefix` 补充 `slug`/`permalink` 比对；使用 `resolveNavigationUrl` 安全解析 `homeUrl`                                                                            | `Property 6`                        |
| **$C\_{13}$** | $I_5$ 历史栈上限归源与焦点不抢占      | 长文内锚点跳转累计 `depth >= history.length` 后点击 `[BACK]`；或搜索弹窗点选结果触发切页                      | `depth >= history.length` 退化为 `history.back()` 仅退 1 个锚点；搜索关闭后的 `rAF` 将焦点抢回页脚 `[SEARCH]`                                                          | 修复：`depth >= history.length` 直接 `navigateToUrl(source.href)`；`armSearchFocusRestoration` 监听导航开始/整页重载事件立即清理                                                                                                                      | `ui-interactions`                   |
| **$C\_{14}$** | $I_3$ 终端多空格参数保真与切页取消    | `cd A  B`（含连续空格的文章名）；或 `ls` 挂起期间切页                                                         | `raw.split(/\s+/).join(" ")` 折叠为单空格 `A B` 导致找不到文件；切页后旧 `ls` 回调可覆写新页输出或残留 `Loading...`                                                    | 修复：仅按首个空白切分命令与参数；`pageReadyHandler` 递增 `executionId` 并清理残留 `Loading...`；`applyResult` 空结果清空输出；`$refs.toolsToggle` 改为可选链                                                                                         | `terminal-shell`                    |
| **$C\_{15}$** | $I_5$ 文件列表键盘原生链接旁路        | 列表项 `<a download>` 或 `<a target="_blank">` / `[data-no-swup]` / `[rel~="external"]` 上按 `Enter`          | `fileListNav` 先 `preventDefault()` 再强制走 `navigateToUrl`，劫持下载与新标签页                                                                                       | 修复：先校验 `link` 存在性与 `download`/非 `_self` `target`（直接放行不阻止默认行为），再按 `[data-no-swup], [data-navigation="full"], [rel~="external"]` 路由                                                                                        | `ui-interactions`                   |
| **$C\_{16}$** | 终端 `ls` 区域设置容错                | `<html lang="zh_CN">` 等非法 BCP 47 标识下执行 `ls`                                                           | `new Intl.DateTimeFormat("zh_CN")` 抛 `RangeError` 导致命令失败；`dateFormatters` 无上限                                                                               | 修复：`getDateFormatter` 捕获异常回退 `zh-CN`，并对缓存施加 16 项上限                                                                                                                                                                                 | `terminal-shell`                    |
| **$C\_{17}$** | $I_{10}$ 代码块原型键安全             | Markdown 代码块语言为 `constructor` / `toString` / `valueOf`                                                  | `LANGUAGE_FILENAMES["constructor"]` 命中 `Object.prototype`，顶栏渲染 `$ cat function Object() { [native code] }`                                                      | 修复：改用 `Object.hasOwn(LANGUAGE_FILENAMES, lang)`，并用 `getAttribute("class")` 兼容非 HTML 元素                                                                                                                                                   | `Property 9`                        |
| **$C\_{18}$** | $I_4$ 畸形链接/BFCache 状态安全       | `<base href="http://[">` + `<a href="http://[bad">` 触发 `pointerover`/`click`；或失败整页加载后 BFCache 返回 | `linkTarget` 与 `findReusedContactFormLoader` 直接 `new URL` 抛未捕获 `TypeError`；`pageshow` 未清除 `#main` 的 `.loading`/`aria-busy`；`#halo-comment=%20` 处理不一致 | 修复：`linkTarget`/`findReusedContactFormLoader` 改为 `resolveNavigationUrl` 返回可空；`navigateFully` 同步清空 `prefetchInFlight`；BFCache `pageshow` 清理 `.loading`/`aria-busy`；统一 `?.trim()`                                                   | `navigation-runtime`                |
| **$C\_{19}$** | Unicode 代理对与模板空安全            | 文章标题含 Emoji（如 `🚀`）触发打字机动画；或 Halo 配置缺少 `basic`/`footer` 分组                             | `charAt` 拆分 UTF-16 代理对导致首帧闪烁乱码；`layout.html` 未用 `?.` 可能抛 `SpelEvaluationException`                                                                  | 修复：`typewriter` 按 `Array.from(this.text)` 码点步进；`layout.html` 为 `basic?.` 与 `footer?.` 补齐空安全访问                                                                                                                                       | `ui-interactions`                   |
| **$C\_{20}$** | $I_6$ 预取与导航缓存语义一致性        | 主题资源版本更新后悬停曾访问过的链接再点击；或点击 `<a href="http://[bad">`                                   | `prefetch()` 缺少 `cache: "no-cache"` 命中浏览器陈旧 HTTP 缓存触发误整页重载；畸形 `href` 冒泡至 Swup 抛 `TypeError: Invalid URL`                                      | 修复：`prefetch()` 统一传入 `{ cache: "no-cache", credentials: "same-origin" }`；`blockUnsafeClick` 补充 `event.stopPropagation()` 阻断 Swup 冒泡处理                                                                                                 | `navigation-runtime`                |
| **$C\_{21}$** | $I_3$ 尾斜杠路径自动补全一致性        | `getSuggestions("cd ", "~/blog/categories/")`                                                                 | 无 `dirPart` 时直接使用未规约的 `currentPath` 查询 `getDirectoryContent`，尾部 `/` 导致返回空补全列表                                                                  | 修复：`autocomplete.ts` 在无 `dirPart` 分支先调用 `normalizePath(currentPath)` 再查询目录内容                                                                                                                                                         | `terminal-shell`                    |

---

## 2. 10 项核心隐式不变量与形式化证明

### 不变量 $I_1$：虚拟路径正规形与根封闭性（`src/common/virtual-fs.ts`）

- **命题**：定义正规路径集
  $$\mathcal{P}_{\text{norm}} = \{\text{"\textasciitilde/blog"}\} \cup \left\{\text{"\textasciitilde/blog/"} \cdot s_1 / \dots / s_k \;\middle|\; k \ge 1,\ \forall i,\ s_i \notin \{\varepsilon, \text{"."}, \text{".."}\} \land \text{"/"} \notin s_i \right\}$$
  对任意字符串 $p \in \Sigma^*$，有：
  1. **根封闭与正规形**：$\text{normalizePath}(p) \in \mathcal{P}_{\text{norm}}$；
  2. **幂等性**：$\text{normalizePath}(\text{normalizePath}(p)) = \text{normalizePath}(p)$。
- **证明**：
  1. `normalizePath` 初始化 `stack = ["~", "blog"]`（长度 $2$），并将剥离前缀后的子串按 `"/"` 分割为有限序列 $S = (t_1, \dots, t_m)$。
  2. **循环不变量**：在遍历 $S$ 的每一步，$|stack| \ge 2 \land stack[0] = \text{"\textasciitilde"} \land stack[1] = \text{"blog"} \land \forall j \ge 2,\ stack[j] \notin \{\varepsilon, \text{"."}, \text{".."}\} \land \text{"/"} \notin stack[j]$。
     - **基例**：初始 $stack = [\text{"\textasciitilde"}, \text{"blog"}]$，显然成立。
     - **归纳步**：若 $t_r \in \{\varepsilon, \text{"."}\}$ 则跳过，不变量保持；若 $t_r = \text{".."}$，仅当 $|stack| > 2$ 时执行 `stack.pop()`，故出栈后 $|stack| \ge 2$ 且 $stack[0..1]$ 不变；否则压入 $t_r$，因 $t_r$ 由 `split("/")` 产生故不含 `"/"`，且 $t_r \notin \{\varepsilon, \text{"."}, \text{".."}\}$，不变量保持。
  3. 终止时 `stack.join("/")` 在 $|stack|=2$ 时为 `"~/blog"`，在 $|stack|>2$ 时属于 $\mathcal{P}_{\text{norm}}$。
  4. 对任意 $q \in \mathcal{P}_{\text{norm}}$，前缀剥离得到 $s_1/\dots/s_k$（或 $\varepsilon$），其中无 $\varepsilon, \text{"."}, \text{".."}$，故循环依次压入 $s_1 \dots s_k$ 并输出 $q$ 本身，证毕。 $\blacksquare$

---

### 不变量 $I_2$：父路径良基收敛与不动点（`src/common/virtual-fs.ts`）

- **命题**：在 $\mathcal{P}_{\text{norm}}$ 上定义秩函数 $\mu(q) = |q.\text{split}(\text{"/"})| - 2 \in \mathbb{N}$。则 `"~/blog"` 是 `getParentPath` 的唯一不动点，且 $\forall q \in \mathcal{P}_{\text{norm}}$，$\text{getParentPath}^{\mu(q)}(q) = \text{"\textasciitilde/blog"}$，同时 $\text{resolvePath}(\text{".."}, q) = \text{getParentPath}(q)$。
- **证明**：当 $\mu(q) = 0$ 时 $q = \text{"\textasciitilde/blog"}$，函数直接返回 `"~/blog"`；当 $\mu(q) = k > 0$ 时，`segments` 长度为 $k+2 \ge 3$，`pop()` 后长度为 $k+1 \ge 2$，返回 $q' \in \mathcal{P}_{\text{norm}}$ 且 $\mu(q') = k - 1$。由自然数 $(\mathbb{N}, <)$ 的良基归纳，迭代 $k = \mu(q)$ 次必收敛于唯一不动点 `"~/blog"`。又 `resolvePath("..", q)` 等价于 `normalizePath(q + "/..")`，在 $I_1$ 的栈上恰压入 $s_1 \dots s_k$ 后执行一次 `..` 弹出（当 $k \ge 1$），结果与 `getParentPath(q)` 逐段相等。 $\blacksquare$

---

### 不变量 $I_3$：终端补全与 `cd` / `ls` 寻址双射闭包（`virtual-fs.ts`, `autocomplete.ts`, `commands.ts`）

- **命题**：对任意具有合法 `permalink` 的文章记录 $p$，设 $e \in \text{mapPostsToDirectoryEntries}([p])$，则 $\text{"/"} \notin e.\text{slug}$，`getSuggestions("cd ", "~/blog")` 必包含 `"cd " + e.slug`，且 `dispatchCommand("cd", e.slug, "~/blog")` 必命中非空导航目标。
- **证明**：`getPostSlug(p)` 对非空回退链施加 `safeSegment`（裁剪首尾空白、将所有 `"/"` 替换为 `"-"`，并将空值与路径别名 `"."`、`".."`、`"~"` 映射为 `"untitled"`），故 $e.\text{slug} \notin \{\varepsilon, \text{"."}, \text{".."}, \text{"\textasciitilde"}\} \land \text{"/"} \notin e.\text{slug}$。又 `resolvePath` 仅将精确 `"~"` 与 `"~/..."` 视为主目录前缀，`terminalInput.executeCommand` 仅按首个空白切分命令与参数（保留多空格），因此 `resolvePath(e.slug, "~/blog")` 在 `split("/")` 时恒产生单一段 $e.\text{slug}$，其父路径恒为 `"~/blog"`、末段恒为 $e.\text{slug}$。`virtualPathToUrl` 在 `parentPath === "~/blog"` 时以同一 `getPostSlug(i) === segment` 谓词检索，必命中 $p$ 并返回 `p.status.permalink`。 $\blacksquare$

---

### 不变量 $I_4$：URL 协议白名单与 `preview-theme` 同源同态（`navigation-policy.ts`, `navigation.ts`）

- **命题**：令白名单 $S_{\text{safe}} = \{\text{"http:"}, \text{"https:"}, \text{"mailto:"}, \text{"tel:"}\}$。
  1. 任意经大小写混淆、前导/内嵌 ASCII 控制字符或空白混淆的 `javascript:`、`data:`、`vbscript:`、`file:`、`blob:` 字符串 $u$，均有 $\text{resolveNavigationUrl}(u, b) = \text{null}$，且 HTML `<a href>` 与 SVG `<a xlink:href>` 主键点击均被 `blockUnsafeClick` 在捕获阶段 `preventDefault()`；
  2. `resolveProgrammaticNavigationUrl(u, cur)` 仅当 `target.origin === cur.origin` 时注入缺失的 `preview-theme` 参数，绝不污染跨域或 `mailto:` / `tel:` 链接。
- **证明**：由 WHATWG URL Standard §4.3 状态机规范，`new URL(u, b)` 在解析 scheme 前首先剥离首尾 C0 控制字符与空格、移除内嵌 `\t\n\r` 并作 ASCII 小写归一化；若解析失败抛异常返回 `null`，若解析成功则 `target.protocol` 必为规范化小写协议名，故 $S_{\text{safe}}.\text{has}(\text{target.protocol})$ 充要地排除了全部非白名单可执行协议。捕获阶段监听器对 `a[href], a[xlink\:href]` 同时读取 `href` 与 `xlink:href`，当 `resolveSafeNavigationUrl(raw) === null` 时阻断默认行为。又 `mailto:` / `tel:` 的 `origin === "null"` $\neq$ `cur.origin`（HTTP/HTTPS 源），跨域 URL 的 `origin` 亦不等，故参数透传严格封闭于同源文档集合。 $\blacksquare$

---

### 不变量 $I_5$：浏览器历史栈深度守恒与一键 `[BACK]` 归源（`navigation.ts`, `ui-actions.ts`）

- **命题**：设用户在历史栈索引 $i_0$ 处位于列表页 $L$，经一次局部导航进入阅读页 $R$（索引 $i_1 = i_0 + 1$），随后在 $R$ 内执行任意有限序列的同页锚点跳转、重复点击同一锚点、中途被锚点打断的慢请求、失败请求后点击页内锚点或点击 `<a download>`。若当前浏览器历史栈顶索引为 $i_{\text{top}}$（在浏览器会话历史容量内），则恒有：
  $$\text{history.state.themePreviousUrl} = L.\text{href} \quad \land \quad \text{history.state.themeSourceHistoryDepth} = i_{\text{top}} - i_0$$
- **证明**（对操作步数 $m$ 作结构归纳）：
  - **基例（$m=0$）**：局部进入 $R$ 时，Swup 执行一次 `pushState`（$i_{\text{top}} = i_0 + 1$），`content:replace` 写入 `displayedState = { themePreviousUrl: L.href, themeSourceHistoryDepth: 1 }`，故 $1 = i_{\text{top}} - i_0$ 成立。
  - **归纳步**：设第 $m$ 步后不变量对 `displayedState` 与栈顶 $i_{\text{top}}$ 成立（$d = i_{\text{top}} - i_0$）：
    1. 点击 `<a download>`：`ignoreVisit` 直接返回 `true` 且不改写历史，$i_{\text{top}}$ 与 `history.state` 均不变；
    2. 同页相同锚点（`!pendingAddress && target.href === location.href`）：`createsNewEntry = false`，不执行 `pushState`，$\Delta i_{\text{top}} = 0, \Delta d = 0$；
    3. 同页新锚点（`!pendingAddress && target.href !== location.href`）：执行 `pushState`（$i_{\text{top}}' = i_{\text{top}} + 1$），且 $d' = d + 1 = i_{\text{top}}' - i_0$，保留 `themePreviousUrl` 并同步 `displayedState`；
    4. 慢请求在途或局部请求失败后点击页内锚点（`pendingAddress === true`）：Swup 发起请求时已执行一次 `pushState` 使栈顶变为 $i_{\text{top}}' = i_{\text{top}} + 1$。`navigateWithinDocument` 从未被覆盖的 `this.displayedState` 读取 $(L.\text{href}, d)$，计算 $d' = d + 1$，并调用 `replaceState`（栈顶保持 $i_{\text{top}}'$ 不再增长）写回 $(L.\text{href}, d')$ 并更新 `displayedState`，故 $d' = (i_{\text{top}} - i_0) + 1 = i_{\text{top}}' - i_0$ 恒成立。
  - 因此 `returnToSource` 调用 `history.go(-d)` 时，目标栈索引恒为 $i_{\text{top}} - (i_{\text{top}} - i_0) = i_0$，一步精确回到 $L$。 $\blacksquare$

---

### 不变量 $I_6$：`<head>` 执行契约等价关系（`head-contract.ts`, `navigation.ts`）

- **命题**：投影算子 $\pi(D, u, I)$ 将 `head` 子元素过滤掉忽略集 $I$、SEO 元数据标签与无 `data-theme-navigation-style` 的惰性 `<style>` 后，剥离 `nonce` 并将 `href`/`src` 相对基准 $u$ 绝对化。定义 $D_1 \sim_{\text{head}} D_2 \iff \pi(D_1, u_1, I_1) = \pi(D_2, u_2, I_2)$，则 $\sim_{\text{head}}$ 构成等价关系，对 CSP `nonce` 轮换、SEO 元数据变化及客户端运行时注入样式保持不变，且对任意可执行 `<script>` 或主题声明式样式变更严格敏感（返回 `changed = true` 触发整页跳转）。
- **证明**：字符串序列相等关系天然满足自反性、对称性与传递性，故 $\sim_{\text{head}}$ 为良定义等价关系。`isPageMetadataElement` 与 `isInertInlineStyleElement` 将纯元数据与无标记 `<style>` 正交投影为零元，`clone.removeAttribute("nonce")` 消去每次请求随机生成的 CSP 随机数；反之，任何非元数据 `<script>` 或带 `data-theme-navigation-style` 的 `<style>` 均保留在 $\pi$ 序列中，其属性、顺序或内联文本的任意变动必改变 `clone.outerHTML`，从而使序列不等并触发 `navigateFully`。 $\blacksquare$

---

### 不变量 $I_7$：首页文章缓存前缀一致性与离线单调保底（`page-data.ts`）

- **命题**：
  1. 分页首页 `/page/k`（$k > 1$）绝不污染 `homePosts`；
  2. 规范首页 `/` 仅当渲染文章序列 $P$ 是缓存序列 $C$ 的严格 `(key, title)` 前缀（$1 \le |P| \le |C|$）时复用 $C$ 与 TTL，否则立即将 $C$ 重置为 $P$ 并令 `cachedHomePostsAt = 0` 使下次查询强制刷新；
  3. Content API 刷新失败时，`homePosts` 保持失败前的快照不丢失。
- **证明**：由 `resolveNavigationUrl(homeUrl, location.href)` 与 `pathname` 守卫，畸形 `homeUrl` 安全跳过且 `/page/2` 等非根路径跳过缓存改写分支，证得 (1)。在根路径上，`matchesPrefix` 逐项验证 `(key, title, slug, permalink)`；一旦新发文章、删除首屏文章或修改标题/`slug`/永久链接，该合取式必为 `false`，立即重置 `cachedHomePostsAt = 0`、递增单调 `homePostsEpoch` 并清空 `fetchInFlight`，过期在途请求因 `epoch !== homePostsEpoch` 被直接丢弃，证得 (2)。`ensureHomePostsLoaded` 的 `.catch` 分支不写 `cachedHomePosts` 且直接返回原引用，证得 (3)。 $\blacksquare$

---

### 不变量 $I_8$：目录 ID 全局无碰撞与 $O(\log N) \equiv O(N)$ 二分滚动定位等价性（`article-tools.ts`, `post-viewer.ts`）

- **命题**：
  1. `getArticleToc(content)` 输出的 `items` 满足 $\forall i \neq j,\ \text{items}[i].\text{id} \neq \text{items}[j].\text{id}$，且与文档内所有空白标题 `id` 及正文外元素 `id` 两两不交；
  2. 在文档流单调布局前提 $y_0 \le y_1 \le \dots \le y_{n-1}$（$y_i = \text{rect}(h_i).\text{top}$）下，`postViewer.syncActiveHeading` 的 $O(\log n)$ 二分查找结果与 $O(n)$ 线性扫描真值表恒相等。
- **证明**：
  1. **无碰撞性**：`seen` 集合在遍历时记录所有已处理标题的最终 `id`（含被跳过空白标题的原 `id`，见反例 $C_7$ 修复），`reserved` 保留各既有 `id` 的首次出现标题引用，`externalIds` 收集正文标题外的全部文档 `[id]`。若当前标题无 `id` 或 `isTaken(heading.id, heading)` 为真（涵盖已见重复、被更早标题保留或与正文外 `[id]` 冲突，见反例 $C_8$ 修复），`while (isTaken(id, h))` 在有限已占用集合上递增 `suffix` 直至命中未占用 `id` 后写入 `h.id` 并加入 `seen`。由归纳法，每次加入 `items` 的 `id` 此前必不在 `seen` 与 `externalIds` 中，故两两互异且无外部冲突。
  2. **二分等价性**：因 $y_0 \le \dots \le y_{n-1}$，布尔序列 $b_i = [y_i \le L_{\text{act}}]$ 单调非增（形如 $1, \dots, 1, 0, \dots, 0$）。二分循环维护不变量 $(\text{best} = -1 \lor b_{\text{best}} = 1) \land (\forall k > \text{hi},\ b_k = 0) \land (\forall k < \text{lo},\ b_k = 1)$。每次折半区间长度严格递减，终止于 $\text{lo} = \text{hi} + 1$ 时，$\text{best}$ 恰为使 $y_i \le L_{\text{act}}$ 成立的最大下标（若全为 $0$ 则为 $-1$），与线性遍历 `for (i = 0..n-1) if (y_i <= L_act) best = i` 的终值恒等，而每次滚动帧的 `getBoundingClientRect` 调用次数从 $n$ 降至 $\lceil \log_2 n \rceil$。 $\blacksquare$

---

### 不变量 $I_9$：`Post` / `SinglePage` 插件资源双射与评论非阻塞隔离（`post-navigation.ts`, `runtime.ts`）

- **命题**：
  1. `findPostTracker` 与 `findPostComments` 仅在同源、精确官方脚本路径、零多余属性且满足双射 $\phi = \{\text{post} \leftrightarrow (\text{Post}, \text{posts}),\ \text{page} \leftrightarrow (\text{SinglePage}, \text{singlepages})\}$ 时放行局部接管，任何跨类型或第三方篡改必回退整页加载；
  2. `<comment-widget>` 模块加载超时或抛错绝不阻塞 `#main` 解除 `aria-busy` 或页面交互初始化。
- **证明**：`findPostTracker` 校验 `ALLOWED_TRACKER_ATTRS` 闭集、`plural === expectedPlural`、`name === resourceName` 及同源无查询串/锚点且路径以 `/halo-tracker.js` 结尾（兼容子路径部署，并相对该 URL 解析计数器端点）；`findPostComments` 以锚定正则 `COMMENT_INIT` 校验 `kind === expectedKind`、`containerId === container.id` 与精确 `/plugins/PluginCommentWidget/assets/static/comment-widget.js`。在 `runtime.ts` 中，`NAVIGATION_SUCCESS_EVENT` 同步执行 `Alpine.initTree`、`removeAttribute("aria-busy")` 与 `dispatchPageReady`，随后才异步启动包裹在 `try/catch` 内的 `mountPostComments`，且挂载前核对 `expectedSeq === navigationSequence`，故异常被局部吞并记录警告，永不阻塞主视图或污染新页面。 $\blacksquare$

---

### 不变量 $I_{10}$：代码块增强幂等性、FLIP 空间有界性与异步代数单调性（`code-blocks.ts`, `continuity.ts`, `ascii-title.ts`）

- **命题**：
  1. 对任意 DOM 子树 $D$ 与任意正整数 $k \ge 1$，$\text{initCodeBlocks}^k(D) = \text{initCodeBlocks}(D)$，且 `<shiki-code>` 子树内 `.terminal-code-bar` 数量恒为 $0$；
  2. 任意前进 FLIP 动画首帧变换参数恒受限于 $(\Delta x, \Delta y, s) \in [-48, 48] \times [-360, 360] \times [0.52, 1.00]$；
  3. `asciiTitle` 与 `terminalInput` 的过期异步任务或已销毁实例绝不覆盖最新状态。
- **证明**：
  1. `initCodeBlocks` 对每个 `.terminal-content pre` 检查 `pre.dataset.codeEnhanced === "true" || pre.closest("shiki-code")`：`<shiki-code>` 内部节点恒命中第二子句跳过；普通 `<pre>` 首次进入即置 `data-code-enhanced="true"` 并插入唯一顶栏，后续任意次调用均命中第一子句跳过，证得幂等与不交性。
  2. `runForwardTitleFlip` 对三个自由度分别施加闭区间投影算子 $\text{clamp}(v, a, b) = \min(b, \max(a, v))$，像集严格落于目标紧致超立方体内。
  3. 每次触发新渲染或 `destroy()` 均使单调计数器 `generation` 严格递增 `+1`，所有异步回调在写状态前检查 `gen === this.renderGeneration`，故任意历史挂起回调均因 $g < g_{\text{cur}}$ 被直接丢弃。 $\blacksquare$
