# 更新记录 / Changelog

## 0.3.2（2026-12-28）

- 适配 DSH 0.4.0-rc.1 的 Workspace 环境契约：工作区目录改为通过 `Workspace.defaultEnvironmentId` 与 `workspaceRegistry.environments`（`get(id)` 的 `resources` 首项目录，或 `mainDirectory(id)`）解析，不再读取已被移除的 `Workspace.path`；修复打开面板时项目列表请求抛出未捕获异常、被宿主 WebServer 返回空响应体 HTTP 400 的问题。
- 保留 DSH 0.2 / 0.3 的 `workspace.path` 旧契约回退；对远程宿主 / 远程环境 / 非目录资源 / 缺失或抛错的环境、以及异常的会话记录逐项防御性跳过，单个坏工作区不再影响其余工作区列表。
- `GET /agent-instructions/api/projects` 读取失败时改为记录日志并返回结构化 JSON `500 projects-failed`，不再向宿主抛出未捕获异常；本轮未改动客户端界面、依赖、锁文件、`dsh.client.inject` 或 `files` 白名单。
- Adapt to the DSH 0.4.0-rc.1 workspace environment contract: workspace directories now resolve through `Workspace.defaultEnvironmentId` and `workspaceRegistry.environments` (the first directory resource from `get(id).resources`, or `mainDirectory(id)`) instead of the removed `Workspace.path`, fixing an uncaught exception on the projects list request that the host WebServer surfaced as an empty-body HTTP 400.
- Keep the legacy DSH 0.2 / 0.3 `workspace.path` contract as fallback, and defensively skip remote hosts, remote environments, non-directory resources, missing or throwing environments, and malformed session records so one bad workspace never hides the others.
- `GET /agent-instructions/api/projects` now catches read failures, logs them, and returns structured JSON `500 projects-failed` instead of letting an uncaught exception bubble out of the route; client UI, dependencies, lockfile, `dsh.client.inject` and the `files` whitelist are unchanged.

## 0.3.1（2026-12-22）

- 重设计设置页布局：移除标题下方与页面底部的两段长说明，改为单行页头 + 按需展开的「规则与说明」面板（加载顺序、独立预算、生效时机、嵌套目录四项），默认收起。
- 精简全局指令区：移除重复的当前路径与预算说明，改为根文件标签 + 当前文件状态；项目指令区采用折叠标题、独立链预算、细线分隔的目录树与内联编辑器。
- 写作控件改用自适应表面与细边框层级并接入 DSH 0.3 浅色/深色主题 token；界面文案全部接入 DSH 中英文 locale，随宿主语言切换。
- Redesigned the settings layout: removed both long text walls in favor of a single-row header and an on-demand "Rules & limits" disclosure (order, budgets, sync, nested) that is collapsed by default.
- Simplified the global editor (root chips + concise current-file status, with no repeated path/budget line) and refined the project section (collapsible heading, independent chain budget, hairline-separated directory tree, inline editor).
- Writing controls now use adaptive surfaces and hairline borders built on DSH 0.3 light/dark theme tokens, and all UI copy is localized through the DSH Chinese/English locale service.

## 0.3.0（2026-12-20）

- 适配 DSH 0.3：支持双全局指令根 `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`）与 `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`）的独立编辑、同候选组去重与全局链去重后字节统计；全局链与项目链各自适用独立的默认 64.0 KB（65,536 字节）渲染预算，合计最多约 128 KB（宿主自定义 `maxBytes` 时可能不同）。
- 与 DSH 0.3 的 `dsh-fs` 一致：发现与读取阶段拒绝含空字节或无效 UTF-8 的 `not-text` 文件，加载链将其排除出去重与预算，编辑器拒绝载入/写入以防损坏；客户端对宿主纯文本 401/403/503 认证拒绝返回可读提示，不再抛出 JSON 解析异常。
- 三条 API 路由显式声明 `auth: 'required'`，继续保留 loopback Host、严格同源 JSON、文件名白名单、realpath 祖先链校验、mtime 冲突栅栏与队列内复检；从 `dsh.client.inject` 移除 `@deepseek-ai/dsh-client-runtime`，客户端 bundle 不再引用该运行时。
- 更新界面与文档：分别显示全局链与项目链预算条及超限警示，标注全局 `⚠超限`/`⚠非文本` 与项目 `⚠非文本` 徽标；准确说明基线链（全局链 + 项目根 → 工作目录）、`cwd` 以下动态嵌套指令边界，以及「新会话保证生效；已开启的会话在下一次成功的 read/write/edit 工具操作或会话恢复后同步」。
- Adapt to DSH 0.3: edit both user-global instruction roots (`$DSH_HOME/AGENTS.md`, default `~/.dsh/AGENTS.md`, and `$DSH_AGENTS_HOME/AGENTS.md`, default `~/.agents/AGENTS.md`) with same-group dedup and deduplicated global byte counts; the global chain and project chain now each get an independent default 64.0 KB (65,536-byte) rendering budget, up to roughly 128 KB combined (a custom host `maxBytes` may differ).
- Match DSH 0.3 `dsh-fs`: files containing NUL bytes or invalid UTF-8 are rejected as `not-text`, excluded from dedup and budget in discovery, and refused by the editor to prevent corruption; plain-text 401/403/503 host auth rejections surface as readable errors instead of JSON parse exceptions.
- All three API routes explicitly declare `auth: 'required'` alongside loopback Host, strict same-origin JSON, filename whitelist, realpath containment, mtime fencing and in-queue re-check; removed `@deepseek-ai/dsh-client-runtime` from `dsh.client.inject`, and the client bundle no longer references that runtime.
- UI and docs now separate the global-chain and project-chain budget meters and over-budget warnings, mark global `⚠超限`/`⚠非文本` and project `⚠非文本` chips, and accurately document the baseline chain (global chain + project root → working directory), the dynamic nested-instruction boundary below `cwd`, and that new sessions are guaranteed to pick up saves while open sessions sync on the next successful read/write/edit tool touch or on session resume.

## 0.2.6（2026-11-24）

- 精简英文首页的功能说明，安装指引指向本版。
- 本版自有代码改用 Apache-2.0，深色主题下拉框的社区贡献继续使用 MIT。
- Streamline the English overview and point the installation guide to this version.
- Project-owned work adopts Apache-2.0. The community dropdown fix remains under MIT.

## 0.2.5（2026-11-06）

- 通过 DSH 0.2.2 的原生设置图标插槽显示指令编辑器图标，修复新版设置侧栏中的图标回退；尺寸与颜色随宿主显示。
- Use the native DSH 0.2.2 settings icon slot to restore the editor icon in the updated sidebar, with host-controlled sizing and theme colors.

## 0.2.4（2026-11-03）

- 完善桌面端与 Web 安装、首次使用和新会话生效说明；编辑与保存行为不变。
- Clarify Desktop/Web installation, first use, and when instruction changes take effect. Editing and saving behavior is unchanged.

## 0.2.3（2026-10-13）

- 修复深色主题下「个性化指令」项目切换下拉展开后未选中项白底白字、难以阅读的问题。
- Fix unreadable white-on-white unselected options in the Personalization Instructions project select popup under dark theme.
- 将项目 `<select>` 背景从 `transparent` 改为不透明平台 token `var(--dsw-alias-bg-layer-2)`；指令发现、编辑、保存及字节预算行为不变。 / Set the project `<select>` background to the opaque platform token `var(--dsw-alias-bg-layer-2)` instead of `transparent`. Instruction discovery, editing, saving, and byte-budget behavior are unchanged.

## 0.2.2（2026-10-04）

- 插件列表和详情页新增中英文名称与简介，随 DeepSeek Harness 界面语言切换。
- Added English and Chinese names and descriptions for the DeepSeek Harness plugin list and detail page.
- 本次仅修改插件元数据；指令发现、编辑和保存逻辑未变。 / This release changes metadata only; instruction discovery, editing, and saving are unchanged.
