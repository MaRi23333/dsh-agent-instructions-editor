# dsh-agent-instructions-editor

**中文 | [English](./README.en.md)**

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-agent-instructions-editor — DeepSeek Harness 个性化指令编辑器插件" />
</p>

<p align="center">
  <img src="https://img.shields.io/github/actions/workflow/status/MaRi23333/dsh-agent-instructions-editor/ci.yml?style=flat-square&label=CI" alt="CI" />
  <img src="https://img.shields.io/github/license/MaRi23333/dsh-agent-instructions-editor?style=flat-square" alt="License: Apache-2.0" />
  <img src="https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.4-4d6bfe?style=flat-square" alt="DeepSeek Harness 0.3.0-rc.4" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Anthropic-Boycott-c82026.svg?style=flat&amp;labelColor=404040" alt="Anthropic | Boycott" />
  <img src="https://img.shields.io/badge/Claude-Not%20Welcome-c82026.svg?style=flat-square&amp;labelColor=404040" alt="Claude | Not Welcome" />
  <img src="https://img.shields.io/badge/AI%20Research-Freedom%20First-168039.svg?style=flat-square&amp;labelColor=404040" alt="AI Research | Freedom First" />
</p>

> **English:** dsh-agent-instructions-editor adds a 个性化指令 (Personalization)
> settings page to the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
> Web GUI for editing the harness baseline instruction files — the dual user-global
> chain `~/.dsh/AGENTS.md` → `~/.agents/AGENTS.md`, project-chain
> `AGENTS.md`/`CLAUDE.md` files from project root to working directory, and
> `AGENTS.local.md`/`CLAUDE.local.md` overlays — with independent 64 KB budgets per
> chain, in the spirit of Codex's personalization settings. See
> [README.en.md](./README.en.md) for the full English version.

## 简介

DeepSeek Harness 的个性化指令编辑插件：在 Web 设置页里直接编辑指令文件体系（对标 Codex 的「个性化」设置），由双全局根编辑器 + 项目链浏览器 + 覆盖层组成，带双链独立字节预算显示与「新会话生效」提示。本版适配 DSH 0.3（针对 `0.3.0-rc.4` 验证）。

- **双全局指令根**：常驻编辑器同时支持 `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`）与 `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`），按加载器优先级排列（`dsh` → `agents`）；两条来源属于同一候选组，内容一致（trim 后 SHA-1 相同）时后者标记为去重且字节只计一次。
- **双链独立预算**：全局链与项目链各自拥有独立的默认 64.0 KB（65,536 字节）渲染预算，合计最多约 128 KB；若宿主配置了自定义 `maxBytes`，实际预算可能不同。界面分别显示全局链预算条与项目链预算条，各自超预算时独立警示。
- **项目基线链**：展开后，从工作区或最近会话中选择项目，也可以粘贴路径。从项目根目录到当前工作目录，每一级都能查看 `AGENTS.md`、`CLAUDE.md`、`AGENTS.local.md` 和 `CLAUDE.local.md`。点文件名即可编辑；文件不存在时可以新建。
- **工作目录以下的嵌套指令**：DSH 仅在一次成功的官方 `read`/`write`/`edit` 工具触及 `cwd` 之下的某个文件后，才会动态发现并加载该目录的嵌套指令文件；本编辑器只覆盖基线链（全局链 + 项目根 → 工作目录）。需要编辑更深的嵌套文件时请在外部修改，或把该子目录作为项目加入。
- **与加载器相同的发现规则**：项目链发现、同一候选组内容去重（⧉ 徽标）、严格 UTF-8 文本读取（含空字节或无效 UTF-8 的文件会被加载器跳过，编辑器也拒绝载入以避免损坏）、字节合计与预算条，遵循 `@deepseek-ai/dsh-agent-instructions`、`@deepseek-ai/dsh-home-paths` 与 `dsh-fs` 的同一套规则。
- **受控的写入**：所有路由在注册时显式声明 `auth: 'required'`，并叠加 loopback Host 校验、严格同源 JSON 校验、文件名白名单、realpath 项目根包含校验、mtime 冲突检测（409 → 重新加载或覆盖）与临时文件原子替换；同一 dsh web 进程内对同一文件的写入按队列串行化，使用旧修改时间的普通保存会收到 409 提示。
- **生效提示**：保存后新会话保证生效；已开启的会话会在下一次成功的官方 `read`/`write`/`edit` 工具操作或会话恢复后同步。没有文件监视器，编辑器也不会直接替换已有会话中的指令。

## 界面预览

![个性化指令设置页：全局指令编辑器、字节预算与项目指令链](./assets/readme/settings.png)

全局指令和项目指令可在同一设置页查看与编辑。截图展示中文界面；实际界面语言随 DeepSeek Harness 的中/英文设置切换。

## 宿主与桌面端兼容

版本 **0.3.2** 适配 DeepSeek Harness 0.3（基于 0.3.0，针对 `0.3.0-rc.4` 适配验证）：支持双全局指令根 `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`）与 `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`）及同组去重，全局链与项目链各自适用独立的默认 64.0 KB 预算，并与 DSH 0.3 的 `dsh-fs` 一致地拒绝含空字节或无效 UTF-8 的 `not-text` 文件。在 DSH 0.4.0-rc.1 上，从环境注册表读取本地工作区目录。桌面客户端沿用 Web 插件界面，无需另一份桌面专用包。变更记录见 [CHANGELOG.md](./CHANGELOG.md)。

**仍使用 DSH 0.2 的用户请保留插件 0.2.6**（npm 安装指定 `dsh-agent-instructions-editor@0.2.6`）；**仍使用 DSH 0.1 的用户请保留插件 0.1.2**（npm 安装指定 `dsh-agent-instructions-editor@0.1.2`），不要直接升级到本版。类型检查与单元测试的 devDependencies 仍锁定在 DSH `0.2.0-rc.2`；0.3 路由的 `auth: 'required'` 契约通过模块增补声明，运行时适配目标为 DSH 0.3（已在本机 `0.3.0-rc.4` 桌面端做静态兼容核对）。

## 安装

桌面客户端与 Web 实例的插件安装及启用状态完全独立。请根据你使用的运行环境选择对应方式：

### 桌面客户端安装（推荐）

通过桌面客户端界面安装（无需配置命令行）：

1. 打开桌面客户端左侧栏**「插件 / Plugins」**，点击右上角**「添加插件 / Add plugin」**；
2. 输入 npm 包名 `dsh-agent-instructions-editor@latest` 并确认安装；
3. 安装完成后点击**「立即启用 / Enable now」**（若直接关闭安装完成弹窗，插件会保留在已安装列表中但处于未启用状态）；
4. 仅在界面提示需要重启时，通过菜单完整退出应用（**Quit**）后重新打开（在 Windows / macOS 上直接关闭窗口可能仅隐藏到后台）；
5. 识别点：打开 **Settings**，确认侧栏设置项中出现**「个性化指令」**。

<details>
<summary>备选：桌面端终端安装（Windows / macOS）</summary>

若偏好终端管理，可使用桌面配套 CLI：

1. 在桌面客户端应用菜单中选择 **Manage dsh Command…** → **Install**（注册桌面配套命令，若提示 PATH 冲突按其指引处理），并打开新终端；
2. 确保桌面客户端已至少启动过一次以完成初始化，并先通过 **Quit** 完整退出桌面客户端；
3. 在新终端中执行桌面专用命令安装与检查：
   ```sh
   dsh plugin --profile desktop add dsh-agent-instructions-editor@latest
   dsh plugin --profile desktop list
   ```
4. 重新启动桌面客户端。

> 注意：通过外部 npm / npx 安装的普通 `dsh` CLI 无法管理 desktop profile。关于桌面配套命令机制，详见官方桌面端文档的 [bundled-command-runtime](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.2/apps/desktop/README.md#bundled-command-runtime)。
</details>

### Web 实例安装

Web 实例通过匹配的命令行工具进行管理。优先使用启动该 Web 实例的同一套匹配宿主的 `dsh` CLI：

```sh
dsh plugin --profile web add dsh-agent-instructions-editor@latest
```

然后**重启 dsh web**（停止当前进程，再运行 `dsh web`）并刷新页面。

其他安装方式：

```sh
# npm 安装不可用时，可改为从 GitHub 固定 0.3.2 tag 安装
dsh plugin --profile web add github:MaRi23333/dsh-agent-instructions-editor#v0.3.2
```

两种方式都在重启 dsh web 后生效。

> **说明**：若使用 `npx` 执行安装命令，请固定为与你的 Web 宿主相同的版本（例如 `npx @deepseek-ai/dsh@0.3.0-rc.4 ...`）。从本地目录或 GitHub 安装切换到 npm 时，请务必带上 `@latest`，以免已有安装被判定为已满足而跳过更新。

环境要求：DSH 0.3（本版针对 `0.3.0-rc.4` 适配验证）、Node.js 22+、pnpm，以及与所装宿主匹配的 DSH CLI。无需本地构建：npm 包与 GitHub 仓库都附带 `lib/` 构建产物。

## 安全模型与已知限制

- 所有插件路由在注册时显式声明 `auth: 'required'`；同时每条路由校验 Host 头必须为 loopback 字面量（`127.x.x.x` / `localhost` / `[::1]`，任意端口）——封死 DNS rebinding；POST 额外要求 JSON content-type 与严格同源 Origin（无 Origin 的本机脚本客户端不受影响）。客户端对宿主返回的纯文本 401/403/503 认证拒绝给出可读提示，不抛出 JSON 解析异常。
- 写路径：文件名白名单（4 个候选）+ 目录 realpath 必须落在已注册项目的「项目根→工作目录」祖先链内 + mtime 冲突栅栏（409）+ 临时文件原子替换。同一进程内对同一目标的写入经内存队列串行化，mtime 栅栏在队列内复检；跨进程没有文件锁——外部编辑器等其他进程同时保存同一文件时，栅栏复检与 rename 之间仍有极小竞态窗口，理论上可能静默丢失一次外部更新（与常规编辑器一致）。本机恶意进程与本用户同信任级别（可直接改磁盘文件），不在防御边界内。
- 全局作用域只允许 `$DSH_HOME/AGENTS.md` 与 `$DSH_AGENTS_HOME/AGENTS.md` 两个根文件：拒绝任意 `dir`、`root`、`CLAUDE.md`、`AGENTS.local.md`、非法文件名与路径穿越；项目作用域拒绝 `root`。
- 指令文件本身是 symlink 时读取会跟随目标（与官方加载器同暴露面）；写入通过 rename 替换 symlink 本身，不会写穿目标。
- 编辑器按部署预置的加载器默认值工作（markers=`[.git]`、候选 4 件套、每条链预算 65,536）；若用户修改 dsh-base 的 agent-instructions 配置（自定义 `candidates`/`markers`/`maxBytes`），编辑器展示会随之漂移。界面显示的字节数为源文件估算（已排除超 1 MiB、含空字节/无效 UTF-8 以及同组去重文件），与加载器渲染后上下文实际占用的字节不完全等价。
- 编辑器覆盖基线链（全局链 + 项目根 → 工作目录）。`cwd` 以下更深的嵌套指令文件由 DSH 在当前会话一次成功的官方 `read`/`write`/`edit` 工具触及该目录下的文件后动态加载，不在编辑器的项目链列表内；请外部编辑或把该子目录作为项目加入。
- 含空字节或无效 UTF-8 编码的文件会被加载器跳过并排除出预算；编辑器对这类文件返回 `not-text` 并拒绝载入/写入，防止内容被替换字符损坏。
- 仅编辑**本机文件**：连接远程执行宿主时，远端文件系统上的指令文件不在本插件能力范围内。
- `chat` 预设不加载工作区指令文件；该预设下的会话不会应用本编辑器保存的基线链内容。
- 没有文件监视器：保存后新会话保证生效；已开启的会话会在下一次成功的官方 `read`/`write`/`edit` 工具操作或会话恢复后同步。
- 界面文案随 DeepSeek Harness 的中/英文语言设置切换（插件通过宿主 `locale` 服务注册中英文字典，并在设置区块中消费 `t()`）。

## 架构

- **Host 半区**（`src/index.ts`）：自有 HTTP 路由 `/agent-instructions/api/{projects,chain,file}`，三条路由均显式声明 `auth: 'required'`；手动项目注册表存放在本插件的 profile 条目中，通过 `SettingsForms` 接口读写，保存携带 revision 冲突检测；`/chain` 返回双链独立预算字段与两个全局根事实。
- **Client 半区**（`src/client/`）：`settings.section` 槽位贡献设置页；双全局根独立编辑器 + 项目基线链浏览器，纯 textarea 编辑器（零额外依赖）；客户端 bundle 不再注入或请求 `@deepseek-ai/dsh-client-runtime`。
- **发现逻辑**（`src/chain.ts`）：按指令加载器的规则逐条复刻（双全局根同组去重、marker 上溯、祖先链、候选探测、同组 sha1(trim) 去重、严格 UTF-8 文本检查、双链独立预算），纯 Node 可单测。

## 开发

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run test      # 发现、写入与编辑状态单测
pnpm run build     # tsdown：lib/index.js（host）+ lib/client.js（browser）
pnpm run smoke     # smoke-host.mjs + smoke-client.mjs
pnpm run check:pack
```

- 开发依赖锁定 DSH `0.2.0-rc.2`（本版未改动 `package.json` 依赖与 `pnpm-lock.yaml`）；`pnpm-workspace.yaml` 的 overrides 出于两个原因全量精确钉版：
  1. pnpm 11.21.0 会把 `^0.2.0-rc.2` 这类带预发布下界的 caret 范围错误展开为 `>=0.2.0 <0.3.0-0`（排除了 `0.2.0-rc.2` 自身），导致 NO_MATCHING_VERSION；
  2. 已内联、停更的 `@deepseek-ai/dsh-client-runtime` / `@deepseek-ai/dsh-host-apiproxy` 保留 `0.1.1-rc.2`，`@deepseek-ai/dsh-agent-presets` / `@deepseek-ai/dsh-code-runtime` 保留 `0.1.5-rc.3`。
- 这些依赖仅用于类型检查与测试，不进入发布产物（见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)）。DSH 0.3 路由的 `auth` 字段在 `src/index.ts` 通过 `declare module '@deepseek-ai/dsh-host-webserver'` 增补，运行时随三条路由一起传入。

## License

本版自有代码采用 [Apache-2.0](./LICENSE)。社区贡献的深色主题项目下拉修复沿用 MIT，见[第三方声明](./THIRD_PARTY_NOTICES.md)。

本插件是独立社区项目，与 DeepSeek 无任何隶属或背书关系；`DeepSeek Harness` 名称仅用于标明兼容平台。
