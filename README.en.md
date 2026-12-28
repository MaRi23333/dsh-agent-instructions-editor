# dsh-agent-instructions-editor

**[中文](./README.md) | English**

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-agent-instructions-editor — a personalization editor plugin for DeepSeek Harness" />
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

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that adds a
Personalization settings page (个性化指令) to the Web GUI for editing the harness baseline
instruction files, in the spirit of Codex's personalization settings:

- the dual user-global chain `~/.dsh/AGENTS.md` → `~/.agents/AGENTS.md`,
- project-chain `AGENTS.md` / `CLAUDE.md` files from the project root to the working
  directory, discovered with the same rules the harness instruction loader applies, and
- `AGENTS.local.md` / `CLAUDE.local.md` overlays.

This release adapts to DSH 0.3 (verified against `0.3.0-rc.4`).

## Features

- **Dual user-global roots**: a persistent editor for `$DSH_HOME/AGENTS.md` (default
  `~/.dsh/AGENTS.md`) and `$DSH_AGENTS_HOME/AGENTS.md` (default `~/.agents/AGENTS.md`),
  ordered by loader precedence (`dsh` → `agents`). Both files form one candidate group:
  identical trimmed content deduplicates the later root against the earlier one (⧉ badge)
  and counts its bytes only once.
- **Independent dual-chain budgets**: the global chain and the project chain each have
  their own default 64.0 KB (65,536-byte) rendering budget, up to roughly 128 KB combined;
  a custom host `maxBytes` may differ. The UI shows a separate meter and warning for each
  chain.
- **Project baseline chain**: Expand this section and choose a project from your
  workspaces or recent sessions, or paste its path. For each directory from the project
  root down to your working directory, you can edit or create `AGENTS.md`, `CLAUDE.md`,
  `AGENTS.local.md`, and `CLAUDE.local.md`.
- **Nested instructions below `cwd`**: DSH discovers deeper nested instruction files only
  dynamically, after a successful first-party `read`/`write`/`edit` tool touches a file in
  that subdirectory. The editor covers the baseline chain (global chain + project root →
  working directory); edit deeper nested files externally or add that subdirectory as a
  project.
- **Same discovery rules as the instruction loader**: chain discovery, same-group content
  dedup (⧉ badge), strict UTF-8 text reads (files containing NUL bytes or invalid UTF-8
  are skipped by the loader and refused by the editor to prevent corruption), byte totals
  and budget bars follow `@deepseek-ai/dsh-agent-instructions`,
  `@deepseek-ai/dsh-home-paths` and `dsh-fs`.
- **Guarded writes**: every route explicitly declares `auth: 'required'` at registration,
  layered with loopback Host validation, strict same-origin JSON validation, filename
  whitelist, realpath project-root containment, mtime conflict detection (409 → reload or
  force-overwrite) and temp-file atomic rename; writes to the same file within one dsh web
  process are serialized through a queue; a normal save using an outdated modification time
  receives a 409 conflict response.
- **When changes apply**: saved changes are guaranteed to take effect in new sessions;
  open sessions sync on the next successful first-party `read`/`write`/`edit` tool touch or
  on session resume. There is no file watcher, and the editor never replaces instructions
  in an open session directly.

## Screenshot

![Personalization settings: global instruction editor, byte budget and project instruction chain](./assets/readme/settings.png)

View and edit global and project instructions on the same settings page. The screenshot
shows the Chinese UI; the live UI follows the DeepSeek Harness Chinese/English language
setting.

## Host and desktop compatibility

Version **0.3.2** adapts to DeepSeek Harness 0.3 (based on 0.3.0, verified against `0.3.0-rc.4`): it supports the dual user-global instruction roots `$DSH_HOME/AGENTS.md` (default `~/.dsh/AGENTS.md`) and `$DSH_AGENTS_HOME/AGENTS.md` (default `~/.agents/AGENTS.md`) with same-group dedup, gives the global chain and the project chain independent default 64.0 KB budgets, and rejects NUL-byte / invalid UTF-8 `not-text` files consistently with DSH 0.3's `dsh-fs`. On DSH 0.4.0-rc.1 the editor resolves local workspace directories from the environment registry. The desktop client uses the Web plugin UI, so no separate desktop-specific package is needed. See [CHANGELOG.md](./CHANGELOG.md) for the update notes.

**If you still use DSH 0.2, keep plugin 0.2.6** (pin the npm install to `dsh-agent-instructions-editor@0.2.6`); **if you still use DSH 0.1, keep plugin 0.1.2** (pin the npm install to `dsh-agent-instructions-editor@0.1.2`) rather than upgrading to this release. Development dependencies and the unit-test typecheck baseline remain pinned to DSH `0.2.0-rc.2`; the 0.3 route `auth: 'required'` contract is declared via module augmentation, and the runtime adaptation target is DSH 0.3 (static compatibility checked against local `0.3.0-rc.4` Desktop).

## Install

Desktop and Web have separate plugin installations and activation states. Choose the method matching your environment:

### Desktop Installation (Recommended)

Install directly within the desktop client UI (no command-line setup required):

1. Open **Plugins** in the desktop left sidebar, then click **Add plugin**;
2. Enter the npm package name `dsh-agent-instructions-editor@latest` and install;
3. Once installation completes, click **Enable now** (closing the dialog without enabling leaves the plugin installed but disabled);
4. Only if the UI indicates a restart is required, fully quit the application via the menu (**Quit**) and reopen it (closing the window may only hide it to the background);
5. Verification: Open **Settings** and confirm the **"个性化指令" (Personalization)** section appears in the settings sidebar.

<details>
<summary>Alternative: Desktop terminal installation (Windows / macOS)</summary>

If you prefer using the command line, use the desktop-bundled CLI:

1. In the desktop application menu, select **Manage dsh Command…** → **Install** (register the bundled CLI and follow any reported PATH conflict instructions), then open a new terminal;
2. Ensure the desktop app has been launched at least once to initialize, and fully exit via **Quit**;
3. Run the desktop-profile commands in your terminal to install and verify:
   ```sh
   dsh plugin --profile desktop add dsh-agent-instructions-editor@latest
   dsh plugin --profile desktop list
   ```
4. Reopen the desktop application.

> Note: Standalone `dsh` installed via npm or run via `npx` cannot manage the desktop profile. For details on how the bundled command runtime works, see [bundled-command-runtime](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.2/apps/desktop/README.md#bundled-command-runtime) in the official desktop documentation.
</details>

### Web Installation

Manage Web plugins using the matching CLI. Prefer using the same host-matched `dsh` CLI that launches your Web instance:

```sh
dsh plugin --profile web add dsh-agent-instructions-editor@latest
```

Then **restart dsh web** (stop the current process, then run `dsh web`) and refresh the page.

Other install sources:

```sh
# If installing from npm is not an option, pin the 0.3.2 GitHub tag instead:
dsh plugin --profile web add github:MaRi23333/dsh-agent-instructions-editor#v0.3.2
```

Both methods take effect after restarting dsh web.

> **Note**: If using `npx`, pin it to the exact version matching your Web host (e.g. `npx @deepseek-ai/dsh@0.3.0-rc.4 ...`). When switching from a local directory or GitHub install to npm, always include `@latest` so an existing installation is not mistaken for an already-satisfied request.

Requirements: DSH 0.3 (this release targets `0.3.0-rc.4`), Node.js 22+, pnpm, and a DSH CLI matching the installed host. No local
build is needed — the npm package and the GitHub repository both ship the `lib/` build
artifacts.

## Security model and known limitations

- Every plugin route explicitly declares `auth: 'required'` at registration; each route
  also validates that the Host header is a loopback literal (`127.x.x.x`, `localhost`,
  `[::1]` — any port), closing off DNS rebinding. POST additionally requires a JSON
  content-type and a strict same-origin Origin (local script clients without an Origin
  header are unaffected). Plain-text 401/403/503 auth rejections from the host surface as
  readable errors in the client instead of throwing JSON parse errors.
- Write path: filename whitelist (4 candidates) + directory realpath must fall inside a
  registered project's "project root → working directory" ancestor chain + mtime
  conflict fence (409) + atomic temp-file rename. Writes to the same target within one
  process are serialized through an in-memory queue and the mtime fence is re-checked
  inside it; there is no cross-process file lock — when an external editor or another
  process saves the same file concurrently, a tiny race window remains between the
  fence re-check and the rename, where an external update could in theory be silently
  lost (same as ordinary editors). A malicious local process runs at the same trust
  level as this user (it could edit the files directly) and is not within the threat
  model.
- Global scope allows only `$DSH_HOME/AGENTS.md` and `$DSH_AGENTS_HOME/AGENTS.md`:
  arbitrary `dir`, invalid `root`, `CLAUDE.md`, `AGENTS.local.md`, other names and path
  traversal are all rejected; project scope rejects `root`.
- Reads follow symlinks (same exposure as the official loader); writes replace the
  symlink itself via rename and never write through to the target.
- The editor works with the loader defaults preset by the deployment (markers=`[.git]`,
  4 candidates, 65,536 bytes per chain); if you change dsh-base's agent-instructions
  configuration (custom `candidates`/`markers`/`maxBytes`), the editor's display drifts
  accordingly. Displayed byte counts are source-file estimates (excluding sources over
  1 MiB, NUL/invalid UTF-8 files, and same-group duplicates) and are not byte-identical
  to the loader's rendered context usage.
- The editor covers the baseline chain (global chain + project root → working directory).
  Deeper nested instruction files below `cwd` are discovered by DSH only after a
  successful first-party `read`/`write`/`edit` tool touches a file in that subdirectory;
  they are not listed in the editor's project chain — edit them externally or add the
  subdirectory as a project.
- Files containing NUL bytes or invalid UTF-8 are skipped by the loader and excluded from
  the budget; the editor refuses to read or write them (`not-text`) so their contents
  cannot be corrupted by replacement characters.
- Only **local files** are editable: when connected to a remote execution host, instruction
  files on the remote filesystem are outside this plugin's reach.
- The `chat` preset does not load workspace instruction files, so baseline-chain content
  saved with this editor does not apply to sessions in that preset.
- There is no file watcher: saved changes are guaranteed in new sessions; open sessions
  sync on the next successful first-party `read`/`write`/`edit` tool touch or on session
  resume.
- UI copy follows the DeepSeek Harness Chinese/English locale setting (the plugin registers
  bilingual dictionaries through the host `locale` service and consumes the section `t()`
  seat).

## Architecture

- **Host half** (`src/index.ts`): its own HTTP routes `/agent-instructions/api/{projects,chain,file}`,
  all declaring `auth: 'required'`; the manual-project registry lives in this plugin's
  profile entry and is read and written through `SettingsForms`, with revision-based
  conflict detection; `/chain` returns independent dual-chain budget fields and facts
  for both global roots.
- **Client half** (`src/client/`): contributes the settings page via the
  `settings.section` slot; independent editors for the two global roots plus the project
  baseline-chain browser, plain textarea editor (zero extra dependencies); the client
  bundle no longer injects or requires `@deepseek-ai/dsh-client-runtime`.
- **Discovery** (`src/chain.ts`): reimplements the instruction loader's rules one by one
  (dual global roots with same-group dedup, marker walk-up, ancestor chain, candidate
  probing, same-group sha1(trim) dedup, strict UTF-8 text check, independent dual-chain
  budgets) — pure Node, unit-testable.

## Development

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run test      # discovery, write-path and edit-state unit tests
pnpm run build     # tsdown: lib/index.js (host) + lib/client.js (browser)
pnpm run smoke     # smoke-host.mjs + smoke-client.mjs
pnpm run check:pack
```

- Dev dependencies are pinned to DSH `0.2.0-rc.2` (this release does not touch
  `package.json` dependencies or `pnpm-lock.yaml`). The exhaustive exact-version overrides
  in `pnpm-workspace.yaml` exist because:
  1. pnpm 11.21.0 mis-expands caret ranges with prerelease lower bounds
     (`^0.2.0-rc.2` → `>=0.2.0 <0.3.0-0`, which excludes `0.2.0-rc.2` itself), causing
     NO_MATCHING_VERSION; and
  2. Inlined, discontinued packages keep their last published versions:
     `@deepseek-ai/dsh-client-runtime` / `@deepseek-ai/dsh-host-apiproxy` at `0.1.1-rc.2`,
     and `@deepseek-ai/dsh-agent-presets` / `@deepseek-ai/dsh-code-runtime` at `0.1.5-rc.3`.
- These dependencies are used for typechecking and tests only; none of it ships in the
  published artifact (see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)). The DSH 0.3
  route `auth` field is added via `declare module '@deepseek-ai/dsh-host-webserver'` in
  `src/index.ts` and passed at runtime on all three routes.

## License

Project-owned work in this release is under [Apache-2.0](./LICENSE). The community patch for the dark-theme project dropdown remains under MIT. See [third-party notices](./THIRD_PARTY_NOTICES.md).

This plugin is an independent community project, not affiliated with or endorsed by
DeepSeek; the `DeepSeek Harness` name is used solely to indicate platform compatibility.
