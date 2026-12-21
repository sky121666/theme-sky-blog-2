# 认证与网关

覆盖 `/login`、`/signup`、`/password-reset/email/*`、`/logout` 及 Halo `2.28.1` 未覆写的内置认证页。

## 验证码与加密资源

- 登录与注册页直载 Halo Pro `2.28.1` 内置的 **ALTCHA `3.2.3`**（`/webjars/altcha/3.2.3/dist/main/altcha.i18n.min.js`）与 **JSEncrypt `3.5.4`**（`/webjars/jsencrypt/3.5.4/bin/jsencrypt.min.js`）。
- 保留 `globalInfo.captchaProvider` 判断以兼容社区版 Halo CE `2.28.1`（无 `captchaProvider` 时不报错）。
- `src/styles/auth.css` 仅保留 ALTCHA `3.2.3` 有效自定义属性与 5 处浮层选择器，已清理 1.x/2.x 废样式。

## 登录与 Passkey `2.0.0`

- 新增 Halo `2.28.1` 错误提示：`oauth2-flow-expired`（OAuth2 流程过期）与 `impersonate`（模拟登录失败）。
- 不支持 `PublicKeyCredential` 的浏览器会在通行密钥双入口主动显示 `#passkey-warn`、设置 `aria-disabled="true"`、移除 `href` 并在捕获阶段拦截点击与 Enter/Space。
- 密码框保持无外框单底线风格，避免与显示/隐藏图标重叠。

## 注册页（`/signup`）

| 能力               | 行为                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 协议链接白名单     | `agreementPages` 仅允许根相对路径（非 `//`）或 HTTP(S)，拒绝 `javascript:`、`data:`、反斜线、空白与控制字符                 |
| 协议勾选与窄屏布局 | 提供 `#signup-agreement-client-error` 可见提示；引导文案带显式空格，多协议在 `390px` 窄屏自然换行、`[ ]` 对齐首行、链接高亮 |
| 提交前去空格与校验 | 在 `blur` 与 `document` 捕获阶段 `submit` 去空格并按 `username.minLength` 动态校验，避免被 ALTCHA 拦截                      |
| CSRF 与特殊分支    | 保留 CSRF 与 ALTCHA；启用手机验证或受限邮箱域名时自动回退 Halo 原生注册片段                                                 |

## 未覆写内置网关

为 OAuth2 选择、资料补全、切换账号（覆盖内联 `#333`）、TOTP 与原生注册补齐暗色 CSS 变量与类规则；未知 `authPageType` 使用中性 `auth` 命令且不重复输出 `<h1>`；内置 `.form-input` 统一为无外框终端单底线。
