window.__ModuleLoader__.load({ id: "dsh-agent-instructions-editor", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
//#region rolldown:runtime
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));

//#endregion
let react = require("react");
react = __toESM(react);
let react_jsx_runtime = require("react/jsx-runtime");
react_jsx_runtime = __toESM(react_jsx_runtime);

//#region src/client/editState.ts
/**
* AIE-UI-001: a successful save commits **only the exact snapshot that was
* sent to the server**. Any draft the user typed while the request was in
* flight stays untouched in `draft`, so the editor remains dirty and the
* next save writes it — the page must never report more as persisted than
* what actually hit the disk.
*/
function mergeSaveSuccess(previous, snapshot, result) {
	return {
		...previous,
		content: snapshot,
		mtimeMs: result.mtimeMs,
		exists: true,
		conflict: false
	};
}
function sameTarget(a, b) {
	return a.root === b.root && a.dir === b.dir && a.name === b.name;
}
/**
* AIE-UI-002: a finished read (initial open, conflict reload) may only be
* applied to the editor session that requested it. `requested` is the
* target captured when the request was issued, `current` the target of the
* state about to be patched; on any mismatch the merge is refused (`null`)
* and the caller keeps the current state — a late response must never move
* another file's content or mtime into this editor.
*/
function mergeFreshContent(previous, requested, current, fresh) {
	if (!sameTarget(requested, current)) return null;
	return {
		...previous,
		exists: fresh.exists,
		content: fresh.content,
		draft: fresh.content,
		mtimeMs: fresh.exists && fresh.mtimeMs !== void 0 ? fresh.mtimeMs : null,
		conflict: false
	};
}
function classifyGlobalRead(code) {
	if (code === "file-too-large") return "too-large";
	if (code === "not-text") return "not-text";
	return "failed";
}
const HTTP_AUTH_ERROR_TEXT = {
	401: "认证失败或会话已失效（HTTP 401），请刷新页面后重试。",
	403: "访问被宿主拒绝（HTTP 403），请检查当前权限或同源设置。",
	503: "宿主认证或插件服务暂不可用（HTTP 503），请稍后重试。"
};
const MAX_SNIPPET_CHARS = 160;
/**
* Parse a response body defensively. Valid JSON objects keep the existing
* `{ ok, error, message }` semantics; empty or non-JSON bodies (plain-text
* 401/403/503 auth rejections, HTML error pages) map to readable messages.
*/
function parseApiResponse(status, ok, rawText, fallback, errorTextMap$1) {
	let body = null;
	if (rawText.trim() !== "") try {
		const parsed = JSON.parse(rawText);
		if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) body = parsed;
	} catch {
		body = null;
	}
	if (ok && body !== null && body.ok === true) return {
		body,
		ok: true
	};
	const errorCode = typeof body?.error === "string" ? body.error : void 0;
	const explicitMessage = typeof body?.message === "string" && body.message !== "" ? body.message : void 0;
	let errorMessage;
	if (body !== null) errorMessage = explicitMessage ?? (errorCode !== void 0 && errorTextMap$1[errorCode] !== void 0 ? errorTextMap$1[errorCode] : fallback);
	else if (ok) errorMessage = fallback;
	else {
		const authMessage = HTTP_AUTH_ERROR_TEXT[status];
		if (authMessage !== void 0) errorMessage = authMessage;
		else {
			const snippet = rawText.trim().slice(0, MAX_SNIPPET_CHARS);
			errorMessage = snippet !== "" ? snippet : `${fallback}（HTTP ${status}）`;
		}
	}
	return {
		body,
		ok: false,
		errorCode,
		errorMessage
	};
}
/**
* Monotonic-request discipline shared by every async view (editing session,
* chain/budget view): a response may only land while it is still the newest
* request issued for its slot. `latestIssued` is the counter's current
* value at completion time; `thisRequest` is the generation the response
* belongs to.
*/
function responseIsCurrent(latestIssued, thisRequest) {
	return thisRequest === latestIssued;
}
function chainResultMayLand(ctx) {
	return ctx.alive && ctx.requestIsNewest && ctx.open && ctx.selectedDir === ctx.requestedDir;
}
function projectsResultMayLand(ctx) {
	return ctx.alive && ctx.requestIsNewest;
}

//#endregion
//#region src/client/icon.tsx
/**
* The dedicated 个性化指令 icon: a document with a pen — instruction file
* plus editing. Stroke follows `currentColor`, so it inherits the theme's
* label color in both light and dark mode. Drawn on a 16px grid, 1.2 stroke.
*/
const SECTION_ICON_INNER = "<path d=\"M13.25 8V5.5L10 2.25H4.75A1.5 1.5 0 0 0 3.25 3.75v8.5a1.5 1.5 0 0 0 1.5 1.5H7.75\"/><path d=\"M10 2.25v3.25h3.25\"/><path d=\"M6 6.5h2\"/><path d=\"M6 9h1.5\"/><path d=\"M14.1 8.9l.47.47a.81.81 0 0 1 0 1.14l-3.74 3.74-1.66.34.34-1.66 3.74-3.74a.81.81 0 0 1 1.14 0z\"/>";
function SectionIcon({ size = 16 }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
		viewBox: "0 0 16 16",
		width: size,
		height: size,
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.2,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		"aria-hidden": "true",
		dangerouslySetInnerHTML: { __html: SECTION_ICON_INNER }
	});
}

//#endregion
//#region src/client/locales.ts
const zh = {
	title: "个性化指令",
	rulesToggleClosed: "规则与说明 ▾",
	rulesToggleOpen: "规则与说明 ▴",
	rulesPanelLabel: "规则与说明",
	rulesOrderLabel: "加载顺序",
	rulesOrderBody: "~/.dsh/AGENTS.md → ~/.agents/AGENTS.md → 项目根 → 工作目录，越具体越优先；同候选组内容一致仅加载一次。",
	rulesBudgetLabel: "独立预算",
	rulesBudgetBody: "全局链与项目链各自独立享有默认 64.0 KB 渲染预算（合计约 128 KB；自定义 maxBytes 时以宿主配置为准）。读数为源文件估算，已排除超 1 MiB、含空字节或无效 UTF-8 及去重文件。",
	rulesSyncLabel: "生效时机",
	rulesSyncBody: "无文件监视器。保存后新会话保证生效；已开启会话在下一次成功的 read/write/edit 工具触达或会话恢复后同步。",
	rulesNestedLabel: "嵌套目录",
	rulesNestedBody: "工作目录以下更深的嵌套指令仅在官方 read/write/edit 工具触达该目录后动态加载；如需编辑请外部修改，或将该子目录作为项目加入。",
	globalTitle: "全局指令",
	globalChainBudget: "全局链 {used} / {budget}",
	globalOverBudget: "⚠ 超出全局链预算",
	projectsTitle: "项目指令",
	projectCount: "{count} 个项目",
	projectChainBudget: "项目链 {used} / {budget}",
	projectOverBudget: "⚠ 超出项目链预算",
	save: "保存",
	saved: "已保存",
	revert: "还原",
	close: "关闭",
	retry: "重试",
	remove: "移除",
	chooseDirectory: "选择目录…",
	add: "添加",
	conflict: "文件已被外部修改，重新加载将丢弃本地未保存修改。",
	reloadFromDisk: "从磁盘重新加载（丢弃本地修改）",
	overwrite: "用当前内容覆盖",
	loading: "加载中…",
	noProjects: "（暂无项目）",
	projectOption: "{label}（{source}）",
	sourceManual: "手动",
	sourceAuto: "自动",
	manualPathPlaceholder: "或粘贴项目绝对路径，如 E:\\path\\to\\project",
	globalPlaceholder: "## 全局偏好\n\n在这里写下希望所有会话遵守的约定，例如语言、代码风格、回复习惯……",
	projectRootBadge: "项目根",
	newTag: "新建",
	slotWithBytes: "{name} · {size}",
	slotDedup: "⧉ {name}（同 {other}）",
	chipBytes: "· {size}",
	chipDedup: "⧉ 同 {path}",
	chipOverLimit: "⚠ 超限",
	chipNotText: "⚠ 非文本",
	globalStatusAbsentClean: "未创建 · 输入后保存将新建文件",
	globalStatusAbsentDirty: "{size} · 新建未保存",
	globalStatusSaved: "{size} · 已保存",
	globalStatusUnsaved: "{size} · 未保存",
	draftStatusSaved: "{size} · 已保存",
	draftStatusUnsaved: "{size} · 未保存",
	draftStatusNewUnsaved: "{size} · 新建未保存",
	tooltipGlobalOverLimit: "超过 1 MiB：加载器会整体跳过该文件，不计入预算",
	tooltipGlobalNotText: "包含空字节或无效 UTF-8 编码：加载器会跳过该文件，编辑器拒绝载入以防损坏",
	tooltipGlobalDedup: "与 {path} 内容一致，加载器在同一候选组内去重；编辑会改变去重结果",
	tooltipSlotOverLimit: "超过 1 MiB：加载器会整体跳过该文件，不计入预算",
	tooltipSlotNotText: "包含空字节或无效 UTF-8 编码：加载器会跳过该文件，点击将报错并拒绝载入以防损坏",
	tooltipSlotReadFailed: "读取失败：加载器无法读取该文件，不计入预算",
	tooltipSlotDedup: "与同级文件内容一致，加载器已去重；编辑会破坏去重",
	newFileTitle: "新建 {path}",
	tooLargeGlobalBody: "⚠ {path} 超过 1 MiB：加载器会整体跳过它（不计入预算），编辑器也不载入这么大的正文——请在本插件外编辑该文件。",
	notTextGlobalBody: "⚠ {path} 包含空字节或无效 UTF-8 编码：加载器会跳过它（不计入预算），编辑器拒绝载入以免损坏文件——请在本插件外处理该文件。",
	globalReadFailed: "全局文件读取失败：{message}",
	anyGlobalOverLimit: "⚠ 存在超过 1 MiB 的全局文件：加载器会整体跳过它（未计入全局链预算）。",
	flashGlobalSavedDiverged: "已保存，但保存期间你又有新的输入尚未写入磁盘——请再次保存。",
	flashGlobalSaved: "全局指令已保存。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。",
	flashProjectSaved: "已保存 {path}。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。",
	flashProjectAdded: "项目已添加。",
	flashProjectsConflict: "项目列表已被其他窗口修改，请重试。",
	flashProjectRemoved: "已移除。",
	confirmRemoveProject: "从列表移除项目「{label}」？\n（只从编辑器列表移除，不会删除任何文件）",
	flashPickerUnavailable: "目录选择器不可用，请在下方粘贴路径。",
	saveFailed: "保存失败",
	addFailed: "添加失败",
	removeFailed: "移除失败",
	errorAbsolutePath: "请提供绝对路径（如 E:\\path\\to\\project）。",
	newSessionHint: "保存后新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。",
	apiErrorNotReady: "插件服务尚未就绪，请稍后重试。",
	apiErrorReadonly: "设置当前为只读，无法写入。",
	apiErrorContentTypeJsonRequired: "请求被拒绝：写入只接受 JSON。",
	apiErrorCrossOriginForbidden: "请求被拒绝：跨源写入。",
	apiErrorHostNotAllowed: "请求被拒绝：目标主机不是本机回环地址。",
	apiErrorOwnerRequired: "请求被拒绝：只有宿主所有者会话可以访问个性化指令。",
	apiErrorBodyTooLarge: "请求体超过上限。",
	apiErrorBadJson: "请求体不是合法 JSON。",
	apiErrorInvalidName: "非法的文件名。",
	apiErrorInvalidTarget: "非法的目标。",
	apiErrorInvalidDir: "请提供项目的绝对路径。",
	apiErrorDirMissing: "目录不存在或无法访问。",
	apiErrorNotADirectory: "该路径不是目录。",
	apiErrorUnknownProject: "未知项目。",
	apiErrorDirNotEditable: "该目录不在可编辑范围内。",
	apiErrorFileTooLarge: "文件超过 1 MiB 上限（加载器同样会跳过它）。",
	apiErrorNotText: "文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。",
	apiErrorRevisionRequired: "缺少版本号，请刷新后重试。",
	apiErrorUnknownOp: "未知操作。",
	apiFallbackProjectsUnavailable: "项目列表不可用（插件未加载？）",
	apiFallbackOperationFailed: "操作失败",
	apiFallbackChainUnavailable: "项目链不可用",
	apiFallbackFileUnreadable: "文件不可读",
	apiFallbackSaveFailed: "保存失败"
};
const en = {
	title: "Personalization",
	rulesToggleClosed: "Rules & limits ▾",
	rulesToggleOpen: "Rules & limits ▴",
	rulesPanelLabel: "Rules & limits",
	rulesOrderLabel: "Order",
	rulesOrderBody: "~/.dsh/AGENTS.md → ~/.agents/AGENTS.md → project root → working directory; more specific wins. Identical content in the same candidate group loads once.",
	rulesBudgetLabel: "Budgets",
	rulesBudgetBody: "The global chain and the project chain each get an independent default 64.0 KB rendering budget (about 128 KB combined; a host-configured maxBytes may differ). Counts are source-file estimates and exclude files over 1 MiB, files with NUL bytes or invalid UTF-8, and deduplicated files.",
	rulesSyncLabel: "Sync",
	rulesSyncBody: "No file watcher. Saves are guaranteed in new sessions; open sessions sync on the next successful read/write/edit tool touch or on session resume.",
	rulesNestedLabel: "Nested",
	rulesNestedBody: "Nested instruction files below the working directory load dynamically only after a first-party read/write/edit tool touches that directory. To edit them, change them externally or add that subdirectory as a project.",
	globalTitle: "Global instructions",
	globalChainBudget: "Global chain {used} / {budget}",
	globalOverBudget: "⚠ Global chain over budget",
	projectsTitle: "Project instructions",
	projectCount: "{count} projects",
	projectChainBudget: "Project chain {used} / {budget}",
	projectOverBudget: "⚠ Project chain over budget",
	save: "Save",
	saved: "Saved",
	revert: "Revert",
	close: "Close",
	retry: "Retry",
	remove: "Remove",
	chooseDirectory: "Choose directory…",
	add: "Add",
	conflict: "File changed on disk. Reloading discards unsaved local edits.",
	reloadFromDisk: "Reload (discard edits)",
	overwrite: "Overwrite with mine",
	loading: "Loading…",
	noProjects: "No projects yet",
	projectOption: "{label} ({source})",
	sourceManual: "manual",
	sourceAuto: "auto",
	manualPathPlaceholder: "Or paste an absolute project path, e.g. E:\\path\\to\\project",
	globalPlaceholder: "## Global preferences\n\nWrite conventions every session should follow, such as language, code style, and reply habits…",
	projectRootBadge: "Root",
	newTag: "New",
	slotWithBytes: "{name} · {size}",
	slotDedup: "⧉ {name} (same as {other})",
	chipBytes: "· {size}",
	chipDedup: "⧉ same as {path}",
	chipOverLimit: "⚠ Over limit",
	chipNotText: "⚠ Non-text",
	globalStatusAbsentClean: "Not created yet · Save to create",
	globalStatusAbsentDirty: "{size} · New unsaved",
	globalStatusSaved: "{size} · Saved",
	globalStatusUnsaved: "{size} · Unsaved",
	draftStatusSaved: "{size} · Saved",
	draftStatusUnsaved: "{size} · Unsaved",
	draftStatusNewUnsaved: "{size} · New unsaved",
	tooltipGlobalOverLimit: "Over 1 MiB: the loader skips this file entirely and excludes it from the budget",
	tooltipGlobalNotText: "Contains NUL bytes or invalid UTF-8: the loader skips this file and the editor refuses to load it to prevent corruption",
	tooltipGlobalDedup: "Matches {path}; the loader deduplicates within the same candidate group. Editing changes the dedup result",
	tooltipSlotOverLimit: "Over 1 MiB: the loader skips this file entirely and excludes it from the budget",
	tooltipSlotNotText: "Contains NUL bytes or invalid UTF-8: the loader skips this file; opening it reports an error and refuses to load to prevent corruption",
	tooltipSlotReadFailed: "Read failed: the loader could not read this file and excludes it from the budget",
	tooltipSlotDedup: "Matches a sibling file; the loader deduplicated it. Editing breaks the dedup",
	newFileTitle: "Create {path}",
	tooLargeGlobalBody: "⚠ {path} is over 1 MiB: the loader skips it entirely (not counted in the budget), and the editor will not load a body this large — edit this file outside the plugin.",
	notTextGlobalBody: "⚠ {path} contains NUL bytes or invalid UTF-8: the loader skips it (not counted in the budget), and the editor refuses to load it to prevent file corruption — handle this file outside the plugin.",
	globalReadFailed: "Failed to read the global file: {message}",
	anyGlobalOverLimit: "⚠ A global file over 1 MiB exists: the loader skips it entirely (not counted in the global chain budget).",
	flashGlobalSavedDiverged: "Saved, but you typed more while saving and it is not on disk yet — save again.",
	flashGlobalSaved: "Global instructions saved. New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.",
	flashProjectSaved: "Saved {path}. New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.",
	flashProjectAdded: "Project added.",
	flashProjectsConflict: "The project list was changed in another window. Try again.",
	flashProjectRemoved: "Removed.",
	confirmRemoveProject: "Remove project \"{label}\" from the list?\n(This only removes it from the editor list; no files are deleted.)",
	flashPickerUnavailable: "Directory picker unavailable. Paste a path below.",
	saveFailed: "Save failed",
	addFailed: "Failed to add",
	removeFailed: "Failed to remove",
	errorAbsolutePath: "Provide an absolute path (e.g. E:\\path\\to\\project).",
	newSessionHint: "New sessions are guaranteed to pick this up; open sessions sync on the next successful read/write/edit tool touch or on session resume.",
	apiErrorNotReady: "Plugin service is not ready yet. Try again shortly.",
	apiErrorReadonly: "Settings are currently read-only and cannot be written.",
	apiErrorContentTypeJsonRequired: "Request rejected: writes only accept JSON.",
	apiErrorCrossOriginForbidden: "Request rejected: cross-origin write.",
	apiErrorHostNotAllowed: "Request rejected: target host is not a loopback address.",
	apiErrorOwnerRequired: "Request rejected: only the host owner session can access personalization instructions.",
	apiErrorBodyTooLarge: "Request body is too large.",
	apiErrorBadJson: "Request body is not valid JSON.",
	apiErrorInvalidName: "Invalid file name.",
	apiErrorInvalidTarget: "Invalid target.",
	apiErrorInvalidDir: "Provide an absolute project path.",
	apiErrorDirMissing: "Directory does not exist or is not accessible.",
	apiErrorNotADirectory: "That path is not a directory.",
	apiErrorUnknownProject: "Unknown project.",
	apiErrorDirNotEditable: "That directory is outside the editable range.",
	apiErrorFileTooLarge: "File exceeds the 1 MiB limit (the loader skips it too).",
	apiErrorNotText: "File contains NUL bytes or invalid UTF-8 (the loader skips it). Handle it outside the editor.",
	apiErrorRevisionRequired: "Missing revision. Refresh and try again.",
	apiErrorUnknownOp: "Unknown operation.",
	apiFallbackProjectsUnavailable: "Project list unavailable (is the plugin loaded?)",
	apiFallbackOperationFailed: "Operation failed",
	apiFallbackChainUnavailable: "Project chain unavailable",
	apiFallbackFileUnreadable: "File unreadable",
	apiFallbackSaveFailed: "Save failed"
};

//#endregion
//#region src/client/InstructionsSection.tsx
const encoder = new TextEncoder();
const bytesOf = (text) => encoder.encode(text).length;
function formatBytes(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	return `${(bytes / 1024).toFixed(1)} KB`;
}
/** Tiny `{name}` fallback formatter used when the locale seat is absent (tests / SSR). */
function formatTemplate(template, params) {
	if (params === void 0) return template;
	return template.replace(/\{(\w+)\}/g, (match, name) => {
		const value = params[name];
		return value === void 0 || value === null ? match : String(value);
	});
}
function makeTranslator(props) {
	const provided = props.t;
	if (typeof provided === "function") return (key, params) => provided(key, params);
	return (key, params) => formatTemplate(zh[key], params);
}
const OPEN_KEY = "aie.projects.open";
const SELECTED_KEY = "aie.selected.dir";
const STYLE_ID = "aie-editor-styles";
const EDITOR_CSS = `
.aie-root, .aie-root * { box-sizing: border-box; }
.aie-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  min-width: 0;
  max-width: 860px;
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
}
.aie-root button { font-family: inherit; }
.aie-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  padding: 2px 2px 0;
  min-width: 0;
}
.aie-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-heading {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
  line-height: 24px;
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-ghost {
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-size: 12.5px;
  line-height: 20px;
  font-weight: 400;
  padding: 3px 8px;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 140ms ease, background-color 140ms ease;
}
.aie-ghost:hover,
.aie-ghost[aria-expanded="true"] {
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.06));
}
.aie-rules {
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.06));
  border: none;
  border-radius: var(--dsw-radius-md, 12px);
  padding: 12px 14px;
  min-width: 0;
}
.aie-rules-grid {
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.aie-rules-row {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  min-width: 0;
}
.aie-rules-row dt {
  margin: 0;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.55;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
}
.aie-rules-row dd {
  margin: 0;
  min-width: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  overflow-wrap: anywhere;
}
.aie-surface {
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.06));
  border: none;
  border-radius: var(--dsw-radius-md, 12px);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.aie-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-project-heading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 22px;
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-section-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: -2px 0 -2px -4px;
  padding: 2px 5px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 14px;
  font-weight: 500;
  line-height: 22px;
  cursor: pointer;
}
.aie-section-toggle:hover {
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, rgba(128,128,128,0.08)));
}
.aie-chevron {
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-size: 11px;
  line-height: 1;
}
.aie-count {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.aie-budget-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-budget-text {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.aie-warn-text {
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: #b91c1c;
  white-space: nowrap;
}
body[data-ds-dark-theme] .aie-warn-text,
body[data-ds-dark-theme] .aie-btn-danger,
body[data-ds-dark-theme] .aie-alert-danger,
body[data-ds-dark-theme] .aie-flash-error {
  color: #fca5a5;
}
body[data-ds-dark-theme] .aie-alert-warn,
body[data-ds-dark-theme] .aie-conflict {
  background: rgba(217,119,6,0.18);
  color: #fde68a;
}
body[data-ds-dark-theme] .aie-flash-ok {
  background: rgba(22,163,74,0.16);
  color: #86efac;
}
.aie-meter {
  display: inline-flex;
  width: 96px;
  height: 5px;
  border-radius: 999px;
  background: var(--dsw-alias-border-l2, rgba(128,128,128,0.2));
  overflow: hidden;
  flex: 0 0 auto;
}
.aie-meter-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  transition: width 160ms ease;
}
.aie-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.aie-row-wrap { flex-wrap: wrap; }
.aie-chip-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 3px 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-family: Consolas, Menlo, ui-monospace, monospace;
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  overflow-wrap: anywhere;
  text-align: left;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;
}
.aie-chip:hover {
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, rgba(128,128,128,0.08)));
  border-color: var(--dsw-alias-border-l3, rgba(128,128,128,0.32));
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-chip-new {
  border-style: dashed;
  border-color: var(--dsw-alias-border-l3, rgba(128,128,128,0.32));
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  opacity: 1;
}
.aie-chip-new:hover {
  border-color: var(--dsw-alias-border-l4, rgba(128,128,128,0.42));
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-chip-warn {
  border-color: rgba(185,28,28,0.34);
  background: rgba(220,38,38,0.07);
  color: #b91c1c;
}
.aie-chip-warn:hover {
  border-color: rgba(185,28,28,0.52);
  background: rgba(220,38,38,0.11);
  color: #991b1b;
}
body[data-ds-dark-theme] .aie-chip-warn {
  border-color: rgba(252,165,165,0.34);
  background: rgba(220,38,38,0.16);
  color: #fca5a5;
}
body[data-ds-dark-theme] .aie-chip-warn:hover {
  border-color: rgba(252,165,165,0.55);
  background: rgba(220,38,38,0.24);
  color: #fecaca;
}
.aie-chip.aie-chip-active,
.aie-chip.aie-chip-active:hover {
  border-style: solid;
  border-color: var(--dsw-alias-button-info-fill, #4d6bfe);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, transparent));
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
  opacity: 1;
}
.aie-textarea {
  display: block;
  width: 100%;
  min-height: 220px;
  padding: 11px 13px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, transparent));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.65;
  resize: vertical;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.aie-textarea-project { min-height: 150px; }
.aie-textarea::placeholder,
.aie-input::placeholder {
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.82));
  opacity: 1;
}
.aie-editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-status {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.aie-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: auto;
}
.aie-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 30px;
  padding: 5px 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, filter 140ms ease;
}
.aie-btn-secondary {
  border-color: var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, transparent));
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
}
.aie-btn-secondary:hover:not(:disabled) {
  border-color: var(--dsw-alias-border-l3, rgba(128,128,128,0.32));
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-btn-primary {
  border-color: transparent;
  background: color-mix(in srgb, var(--dsw-alias-button-info-fill, #4d6bfe) 86%, #000);
  color: #fff;
}
.aie-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-info-fill, #4d6bfe);
}
.aie-btn-ghost {
  min-height: 26px;
  padding: 4px 8px;
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-weight: 400;
}
.aie-btn-ghost:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, rgba(128,128,128,0.06)));
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-btn-danger {
  border-color: transparent;
  background: transparent;
  color: #b91c1c;
}
.aie-btn-danger:hover:not(:disabled) { background: rgba(220,38,38,0.10); }
.aie-root button:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.aie-root :is(textarea, input, select):focus-visible {
  outline: none;
  border-color: var(--dsw-alias-button-info-fill, #4d6bfe);
  box-shadow: 0 0 0 2px rgba(77,107,254,0.22);
}
.aie-root button:focus-visible {
  outline: 1px solid var(--dsw-alias-button-info-fill, #4d6bfe);
  outline-offset: 1px;
  box-shadow: 0 0 0 2px rgba(77,107,254,0.18);
}
.aie-toolbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.aie-toolbar-btn {
  flex: 0 0 auto;
  min-width: 96px;
}
.aie-select {
  flex: 1 1 0;
  min-width: 0;
  max-width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
  font-size: 13px;
}
.aie-select option {
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, inherit);
}
.aie-input {
  flex: 1 1 0;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, transparent));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: Consolas, Menlo, ui-monospace, monospace;
  font-size: 12.5px;
}
.aie-chain {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.aie-dir {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.14));
  padding: 10px 0 2px;
  min-width: 0;
}
.aie-dir-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-dir-path {
  min-width: 0;
  font-family: Consolas, Menlo, ui-monospace, monospace;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  overflow-wrap: anywhere;
}
.aie-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, rgba(128,128,128,0.08)));
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  font-family: inherit;
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
}
.aie-inline-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.2));
  min-width: 0;
}
.aie-inline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.aie-inline-path {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.aie-mono {
  min-width: 0;
  font-family: Consolas, Menlo, ui-monospace, monospace;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  overflow-wrap: anywhere;
}
.aie-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
  overflow-wrap: anywhere;
}
.aie-alert {
  margin: 0;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.aie-alert-warn {
  background: rgba(217,119,6,0.12);
  color: #92400e;
}
.aie-alert-danger {
  background: rgba(220,38,38,0.10);
  color: #b91c1c;
}
.aie-flash {
  padding: 8px 11px;
  border: none;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.55;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.aie-flash-ok {
  background: rgba(22,163,74,0.10);
  color: #15803d;
}
.aie-flash-error {
  background: rgba(220,38,38,0.10);
  color: #b91c1c;
}
.aie-conflict {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: rgba(217,119,6,0.12);
  color: #92400e;
  font-size: 12.5px;
  line-height: 1.5;
}
.aie-conflict-text {
  flex: 1 1 200px;
  min-width: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.aie-conflict-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 520px) {
  .aie-root { gap: 10px; }
  .aie-surface { padding: 12px; }
  .aie-header { align-items: flex-start; }
  .aie-section-head { align-items: flex-start; }
  .aie-budget-wrap { justify-content: flex-start; width: 100%; }
  .aie-toolbar-btn { min-width: 78px; }
  .aie-editor-footer { align-items: flex-start; }
  .aie-actions { margin-left: 0; }
  .aie-rules-row { grid-template-columns: 1fr; gap: 2px; }
}
`;
let styleUsers = 0;
/** Inject the scoped style sheet once (idempotent + ref-counted). */
function acquireEditorStyles() {
	if (typeof document === "undefined" || !document.head) return () => {};
	let style = document.getElementById(STYLE_ID);
	if (style === null) {
		style = document.createElement("style");
		style.id = STYLE_ID;
		style.textContent = EDITOR_CSS;
		document.head.appendChild(style);
	}
	styleUsers += 1;
	let released = false;
	return () => {
		if (released) return;
		released = true;
		styleUsers = Math.max(0, styleUsers - 1);
		if (styleUsers === 0 && style.parentNode !== null) style.parentNode.removeChild(style);
	};
}
function byteColor(ratio) {
	if (ratio >= 1) return "var(--dsw-alias-state-error-primary, #dc2626)";
	if (ratio >= .7) return "var(--dsw-alias-state-warn-label, #d97706)";
	return "var(--dsw-alias-state-success-primary, #16a34a)";
}
const GLOBAL_ROOT_ORDER = ["dsh", "agents"];
const DEFAULT_GLOBAL_DISPLAY = {
	dsh: "~/.dsh/AGENTS.md",
	agents: "~/.agents/AGENTS.md"
};
const DEFAULT_BUDGET_BYTES = 65536;
function InstructionsSection(props) {
	const { readProjects: readProjects$1, writeProjects: writeProjects$1, readChain: readChain$1, readFile: readFile$1, writeFile: writeFile$1, pickDirectory, subscribeRefresh } = props;
	const t = makeTranslator(props);
	const aliveRef = (0, react.useRef)(true);
	(0, react.useEffect)(() => () => {
		aliveRef.current = false;
	}, []);
	(0, react.useEffect)(() => acquireEditorStyles(), []);
	const [projects, setProjects] = (0, react.useState)(null);
	const [loadError, setLoadError] = (0, react.useState)(null);
	const [open, setOpen] = (0, react.useState)(() => window.localStorage.getItem(OPEN_KEY) === "1");
	const [selectedDir, setSelectedDir] = (0, react.useState)(() => window.localStorage.getItem(SELECTED_KEY));
	const [chain, setChain] = (0, react.useState)(null);
	const [manualDir, setManualDir] = (0, react.useState)("");
	const [rulesOpen, setRulesOpen] = (0, react.useState)(false);
	const [flash, setFlash] = (0, react.useState)(null);
	const [globalEditors, setGlobalEditors] = (0, react.useState)({
		dsh: null,
		agents: null
	});
	const [activeGlobalRoot, setActiveGlobalRoot] = (0, react.useState)("dsh");
	const [editing, setEditing] = (0, react.useState)(null);
	const busyRef = (0, react.useRef)(false);
	const editingBusyRef = (0, react.useRef)(false);
	const pendingRefreshRef = (0, react.useRef)(false);
	const editingReqRef = (0, react.useRef)(0);
	const chainReqRef = (0, react.useRef)(0);
	const projectsReqRef = (0, react.useRef)(0);
	const selectionRef = (0, react.useRef)({
		open,
		selectedDir
	});
	(0, react.useEffect)(() => {
		selectionRef.current = {
			open,
			selectedDir
		};
	}, [open, selectedDir]);
	const setSelectedDirSynced = (next) => {
		selectionRef.current = {
			...selectionRef.current,
			selectedDir: next
		};
		setSelectedDir(next);
	};
	const globalDraftRefs = (0, react.useRef)({
		dsh: "",
		agents: ""
	});
	const globalReqRefs = (0, react.useRef)({
		dsh: 0,
		agents: 0
	});
	const say = (kind, text) => {
		setFlash({
			kind,
			text
		});
	};
	const showFlash = (next) => {
		setFlash(next);
	};
	/**
	* AIE-BUDGET-003: the budget bar's chain view folds in the global file's
	* loader-relevant bytes, so whenever the global file may have changed on
	* disk (save, reload, external edit + re-read) the current chain view must
	* be re-read or the bar shows stale numbers. Reads the CURRENT selection
	* from the mirror — never the closure captured when the async operation
	* was issued — and loadChain's generation guard drops the response if the
	* user has since switched projects or collapsed the section.
	*/
	const refreshBudget = () => {
		const current = selectionRef.current;
		if (current.open && current.selectedDir !== null) loadChain(current.selectedDir);
	};
	const globalDisplayFallback = (root) => {
		return projects?.globals?.find((file) => file.root === root)?.displayPath ?? DEFAULT_GLOBAL_DISPLAY[root];
	};
	const loadGlobal = async (root, options) => {
		const request = ++globalReqRefs.current[root];
		const syncSummary = options?.syncSummary !== false;
		try {
			const file = await readFile$1("global", void 0, "AGENTS.md", root);
			if (!aliveRef.current || globalReqRefs.current[root] !== request) return;
			globalDraftRefs.current[root] = file.content;
			setGlobalEditors((previous) => ({
				...previous,
				[root]: {
					root,
					displayPath: file.displayPath,
					exists: file.exists,
					content: file.content,
					draft: file.content,
					mtimeMs: file.exists && file.mtimeMs !== void 0 ? file.mtimeMs : null,
					bytes: file.bytes,
					conflict: false,
					readFailed: void 0,
					readErrorMessage: void 0
				}
			}));
			if (syncSummary) {
				loadProjects(true);
				refreshBudget();
			}
		} catch (error) {
			if (!aliveRef.current || globalReqRefs.current[root] !== request) return;
			const readState = classifyGlobalRead(error instanceof Error ? error.code : void 0);
			setGlobalEditors((previous) => ({
				...previous,
				[root]: {
					root,
					displayPath: globalDisplayFallback(root),
					exists: readState === "too-large" || readState === "not-text",
					content: "",
					draft: "",
					mtimeMs: null,
					bytes: 0,
					conflict: false,
					readFailed: readState,
					readErrorMessage: error instanceof Error ? error.message : String(error)
				}
			}));
			if (syncSummary && (readState === "too-large" || readState === "not-text")) {
				loadProjects(true);
				refreshBudget();
			}
		}
	};
	const loadProjects = async (keepSelection) => {
		const request = ++projectsReqRef.current;
		try {
			const view = await readProjects$1();
			if (!projectsResultMayLand({
				alive: aliveRef.current,
				requestIsNewest: responseIsCurrent(projectsReqRef.current, request)
			})) return;
			setProjects(view);
			setLoadError(null);
			const usable = view.projects.filter((entry) => !entry.missing);
			const currentSelected = selectionRef.current.selectedDir;
			if (!(keepSelection && currentSelected !== null && usable.some((entry) => (entry.realpath ?? entry.dir) === currentSelected))) {
				const first = usable[0]?.realpath ?? usable[0]?.dir ?? null;
				setSelectedDirSynced(first);
				if (first !== null) window.localStorage.setItem(SELECTED_KEY, first);
				else window.localStorage.removeItem(SELECTED_KEY);
			}
		} catch (error) {
			if (!projectsResultMayLand({
				alive: aliveRef.current,
				requestIsNewest: responseIsCurrent(projectsReqRef.current, request)
			})) return;
			setLoadError(String(error));
		}
	};
	/** A push that arrived while busy is re-run here instead of being lost. */
	const flushPendingRefresh = () => {
		if (!pendingRefreshRef.current) return;
		pendingRefreshRef.current = false;
		loadProjects(true);
	};
	const loadChain = async (dir) => {
		const request = ++chainReqRef.current;
		try {
			const view = await readChain$1(dir);
			const current = selectionRef.current;
			if (!chainResultMayLand({
				alive: aliveRef.current,
				requestIsNewest: responseIsCurrent(chainReqRef.current, request),
				open: current.open,
				selectedDir: current.selectedDir,
				requestedDir: dir
			})) return;
			setChain(view);
		} catch (error) {
			if (!aliveRef.current || !responseIsCurrent(chainReqRef.current, request)) return;
			say("error", String(error));
		}
	};
	(0, react.useEffect)(() => {
		loadProjects(false);
		loadGlobal("dsh", { syncSummary: false });
		loadGlobal("agents", { syncSummary: false });
		return subscribeRefresh(() => {
			if (busyRef.current || editingBusyRef.current) {
				pendingRefreshRef.current = true;
				return;
			}
			loadProjects(true);
		});
	}, []);
	(0, react.useEffect)(() => {
		if (open && selectedDir !== null) loadChain(selectedDir);
		else {
			++chainReqRef.current;
			setChain(null);
		}
	}, [open, selectedDir]);
	const toggleOpen = () => {
		setOpen((previous) => {
			window.localStorage.setItem(OPEN_KEY, previous ? "0" : "1");
			return !previous;
		});
	};
	const saveGlobal = async (force) => {
		const savedRoot = activeGlobalRoot;
		const current = globalEditors[savedRoot];
		if (current === null || busyRef.current) return;
		busyRef.current = true;
		const requestAtSave = globalReqRefs.current[savedRoot];
		try {
			let mtimeMs = current.mtimeMs;
			if (force) {
				const fresh = await readFile$1("global", void 0, "AGENTS.md", savedRoot);
				mtimeMs = fresh.exists && fresh.mtimeMs !== void 0 ? fresh.mtimeMs : null;
			}
			const snapshot = current.draft;
			const result = await writeFile$1({
				scope: "global",
				root: savedRoot,
				name: "AGENTS.md",
				content: snapshot,
				expectedMtimeMs: mtimeMs
			});
			if (!aliveRef.current) return;
			const stillCurrent = globalReqRefs.current[savedRoot] === requestAtSave;
			if (result.ok) {
				if (stillCurrent) setGlobalEditors((previous) => {
					const target = previous[savedRoot];
					if (target === null) return previous;
					return {
						...previous,
						[savedRoot]: {
							...mergeSaveSuccess(target, snapshot, result),
							bytes: result.bytes
						}
					};
				});
				await loadProjects(true);
				refreshBudget();
				showFlash({
					kind: "ok",
					text: globalDraftRefs.current[savedRoot] !== snapshot ? t("flashGlobalSavedDiverged") : t("flashGlobalSaved")
				});
			} else if (result.conflict) {
				if (stillCurrent) setGlobalEditors((previous) => {
					const target = previous[savedRoot];
					if (target === null) return previous;
					return {
						...previous,
						[savedRoot]: {
							...target,
							conflict: true
						}
					};
				});
			} else say("error", result.message ?? t("saveFailed"));
		} catch (error) {
			if (aliveRef.current) say("error", error instanceof Error ? error.message : String(error));
		} finally {
			busyRef.current = false;
			flushPendingRefresh();
		}
	};
	const addProject = async (dir) => {
		if (projects === null || busyRef.current) return;
		const trimmed = dir.trim();
		if (trimmed === "" || !(trimmed.startsWith("\\") || trimmed.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(trimmed))) {
			say("error", t("errorAbsolutePath"));
			return;
		}
		busyRef.current = true;
		try {
			const result = await writeProjects$1({
				op: "add",
				dir: trimmed
			}, projects.revision);
			if (!aliveRef.current) return;
			if (result.ok) {
				++projectsReqRef.current;
				setProjects(result.view);
				setManualDir("");
				const added = result.view.projects.find((entry) => entry.source === "manual" && (entry.realpath ?? entry.dir).toLowerCase() === trimmed.toLowerCase());
				const target = added?.realpath ?? added?.dir;
				if (target !== void 0) {
					setSelectedDirSynced(target);
					window.localStorage.setItem(SELECTED_KEY, target);
					setOpen(true);
					window.localStorage.setItem(OPEN_KEY, "1");
				}
				showFlash({
					kind: "ok",
					text: t("flashProjectAdded")
				});
			} else if (result.conflict) {
				say("error", t("flashProjectsConflict"));
				loadProjects(true);
			} else say("error", result.message ?? t("addFailed"));
		} finally {
			busyRef.current = false;
			flushPendingRefresh();
		}
	};
	const removeProject = async (id, label) => {
		if (projects === null || busyRef.current) return;
		if (!window.confirm(t("confirmRemoveProject", { label }))) return;
		busyRef.current = true;
		try {
			const result = await writeProjects$1({
				op: "remove",
				id
			}, projects.revision);
			if (!aliveRef.current) return;
			if (result.ok) {
				++projectsReqRef.current;
				setProjects(result.view);
				showFlash({
					kind: "ok",
					text: t("flashProjectRemoved")
				});
			} else if (result.conflict) {
				say("error", t("flashProjectsConflict"));
				loadProjects(true);
			} else say("error", result.message ?? t("removeFailed"));
		} finally {
			busyRef.current = false;
			flushPendingRefresh();
		}
	};
	const openEditor = async (dir, slot) => {
		if (editingBusyRef.current) return;
		const request = ++editingReqRef.current;
		try {
			const file = await readFile$1("project", dir, slot.name);
			if (!aliveRef.current || request !== editingReqRef.current) return;
			setEditing({
				dir,
				name: slot.name,
				displayPath: file.displayPath,
				exists: file.exists,
				content: file.content,
				draft: file.content,
				mtimeMs: file.exists && file.mtimeMs !== void 0 ? file.mtimeMs : null,
				conflict: false
			});
		} catch (error) {
			say("error", error instanceof Error ? error.message : String(error));
		}
	};
	const saveEditing = async (force) => {
		if (editing === null || editingBusyRef.current) return;
		editingBusyRef.current = true;
		const savedTarget = {
			dir: editing.dir,
			name: editing.name
		};
		try {
			let mtimeMs = editing.mtimeMs;
			if (force) {
				const fresh = await readFile$1("project", editing.dir, editing.name);
				mtimeMs = fresh.exists && fresh.mtimeMs !== void 0 ? fresh.mtimeMs : null;
			}
			const snapshot = editing.draft;
			const result = await writeFile$1({
				scope: "project",
				dir: savedTarget.dir,
				name: savedTarget.name,
				content: snapshot,
				expectedMtimeMs: mtimeMs
			});
			if (!aliveRef.current) return;
			if (result.ok) {
				setEditing((previous) => {
					if (previous === null) return previous;
					if (previous.dir !== savedTarget.dir || previous.name !== savedTarget.name) return previous;
					return mergeSaveSuccess(previous, snapshot, result);
				});
				refreshBudget();
				showFlash({
					kind: "ok",
					text: t("flashProjectSaved", { path: editing.displayPath })
				});
			} else if (result.conflict) setEditing((previous) => {
				if (previous === null) return previous;
				if (previous.dir !== savedTarget.dir || previous.name !== savedTarget.name) return previous;
				return {
					...previous,
					conflict: true
				};
			});
			else say("error", result.message ?? t("saveFailed"));
		} catch (error) {
			if (aliveRef.current) say("error", error instanceof Error ? error.message : String(error));
		} finally {
			editingBusyRef.current = false;
			flushPendingRefresh();
		}
	};
	const reloadEditing = async () => {
		if (editing === null || editingBusyRef.current) return;
		const requested = {
			dir: editing.dir,
			name: editing.name
		};
		const request = ++editingReqRef.current;
		try {
			const fresh = await readFile$1("project", requested.dir, requested.name);
			if (!aliveRef.current || request !== editingReqRef.current) return;
			setEditing((previous) => previous === null ? null : mergeFreshContent(previous, requested, {
				dir: previous.dir,
				name: previous.name
			}, fresh));
			refreshBudget();
		} catch (error) {
			if (!aliveRef.current || request !== editingReqRef.current) return;
			const code = error instanceof Error ? error.code : void 0;
			if (code === "file-too-large" || code === "not-text") refreshBudget();
			say("error", error instanceof Error ? error.message : String(error));
		}
	};
	const userGlobalBytes = projects?.userGlobalBytes ?? chain?.userGlobalBytes ?? 0;
	const userGlobalBudgetBytes = projects?.userGlobalBudgetBytes ?? chain?.userGlobalBudgetBytes ?? DEFAULT_BUDGET_BYTES;
	const userGlobalOverBudget = projects?.userGlobalOverBudget ?? chain?.userGlobalOverBudget ?? userGlobalBytes > userGlobalBudgetBytes;
	const globalRatio = userGlobalBudgetBytes > 0 ? userGlobalBytes / userGlobalBudgetBytes : 0;
	const projectBytes = chain?.projectBytes ?? 0;
	const projectBudgetBytes = chain?.projectBudgetBytes ?? projects?.budgetBytes ?? chain?.budgetBytes ?? DEFAULT_BUDGET_BYTES;
	const projectRatio = projectBudgetBytes > 0 ? projectBytes / projectBudgetBytes : 0;
	const projectOverBudget = chain?.projectOverBudget ?? false;
	const usableProjects = (projects?.projects ?? []).filter((entry) => !entry.missing);
	const selectedEntry = usableProjects.find((entry) => (entry.realpath ?? entry.dir) === selectedDir);
	const activeGlobal = globalEditors[activeGlobalRoot];
	const activeGlobalDisplay = (projects?.globals?.find((file) => file.root === activeGlobalRoot))?.displayPath ?? activeGlobal?.displayPath ?? DEFAULT_GLOBAL_DISPLAY[activeGlobalRoot];
	const anyGlobalOverLimit = (projects?.globals ?? chain?.globals ?? []).some((file) => file.overLimit === true);
	const globalDirty = activeGlobal !== null && activeGlobal.draft !== activeGlobal.content;
	const globalStatus = activeGlobal === null ? "" : !activeGlobal.exists ? globalDirty ? t("globalStatusAbsentDirty", { size: formatBytes(bytesOf(activeGlobal.draft)) }) : t("globalStatusAbsentClean") : globalDirty ? t("globalStatusUnsaved", { size: formatBytes(bytesOf(activeGlobal.draft)) }) : t("globalStatusSaved", { size: formatBytes(bytesOf(activeGlobal.draft)) });
	const editingStatus = editing === null ? "" : !editing.exists ? t("draftStatusNewUnsaved", { size: formatBytes(bytesOf(editing.draft)) }) : editing.draft !== editing.content ? t("draftStatusUnsaved", { size: formatBytes(bytesOf(editing.draft)) }) : t("draftStatusSaved", { size: formatBytes(bytesOf(editing.draft)) });
	const globalChip = (root) => {
		const fact = projects?.globals?.find((file) => file.root === root);
		const editor = globalEditors[root];
		const displayPath = fact?.displayPath ?? editor?.displayPath ?? DEFAULT_GLOBAL_DISPLAY[root];
		const exists = fact?.exists ?? editor?.exists ?? false;
		const bytes = fact?.bytes ?? (editor?.exists ? editor.bytes : void 0);
		const dedupWith = fact?.dedupWith;
		const overLimit = fact?.overLimit === true || editor?.readFailed === "too-large";
		const notText = fact?.notText === true || editor?.readFailed === "not-text";
		const dirty = editor !== null && editor.readFailed === void 0 && editor.draft !== editor.content;
		const active = activeGlobalRoot === root;
		const parts = [];
		if (!exists) parts.push(`+ ${displayPath}`);
		else if (dedupWith !== void 0) {
			parts.push(displayPath);
			parts.push(`· ${t("chipDedup", { path: dedupWith })}`);
		} else {
			parts.push(displayPath);
			if (bytes !== void 0) parts.push(t("chipBytes", { size: formatBytes(bytes) }));
		}
		if (overLimit) parts.push(t("chipOverLimit"));
		if (notText) parts.push(t("chipNotText"));
		if (dirty) parts.push("●");
		const title = overLimit ? t("tooltipGlobalOverLimit") : notText ? t("tooltipGlobalNotText") : dedupWith !== void 0 ? t("tooltipGlobalDedup", { path: dedupWith }) : displayPath;
		return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
			type: "button",
			className: [
				"aie-chip",
				exists ? "" : "aie-chip-new",
				overLimit || notText ? "aie-chip-warn" : "",
				active ? "aie-chip-active" : ""
			].filter(Boolean).join(" "),
			title,
			"aria-pressed": active,
			onClick: () => setActiveGlobalRoot(root),
			children: parts.join(" ")
		}, root);
	};
	const conflictBanner = (onReload, onOverwrite) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "aie-conflict",
		role: "alert",
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
			className: "aie-conflict-text",
			children: t("conflict")
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			className: "aie-conflict-actions",
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "aie-btn aie-btn-secondary",
				onClick: onReload,
				children: t("reloadFromDisk")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "aie-btn aie-btn-danger",
				onClick: onOverwrite,
				children: t("overwrite")
			})]
		})]
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		className: "aie-root",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
				className: "aie-header",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "aie-title",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SectionIcon, { size: 18 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
						className: "aie-heading",
						children: t("title")
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "aie-ghost",
					"aria-expanded": rulesOpen,
					"aria-controls": "aie-rules-panel",
					onClick: () => setRulesOpen((previous) => !previous),
					children: rulesOpen ? t("rulesToggleOpen") : t("rulesToggleClosed")
				})]
			}),
			rulesOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("section", {
				id: "aie-rules-panel",
				className: "aie-rules",
				"aria-label": t("rulesPanelLabel"),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
					className: "aie-rules-grid",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-rules-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("rulesOrderLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: t("rulesOrderBody") })]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-rules-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("rulesBudgetLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: t("rulesBudgetBody") })]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-rules-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("rulesSyncLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: t("rulesSyncBody") })]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-rules-row",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: t("rulesNestedLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: t("rulesNestedBody") })]
						})
					]
				})
			}),
			flash !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: `aie-flash ${flash.kind === "ok" ? "aie-flash-ok" : "aie-flash-error"}`,
				onClick: () => showFlash(null),
				role: "status",
				children: flash.text
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "aie-surface",
				"aria-label": t("globalTitle"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-section-head",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
							className: "aie-section-title",
							children: t("globalTitle")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-budget-wrap",
							children: [
								userGlobalOverBudget && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "aie-warn-text",
									role: "alert",
									children: t("globalOverBudget")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "aie-budget-text",
									children: t("globalChainBudget", {
										used: formatBytes(userGlobalBytes),
										budget: formatBytes(userGlobalBudgetBytes)
									})
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "aie-meter",
									role: "progressbar",
									"aria-label": t("globalTitle"),
									"aria-valuemin": 0,
									"aria-valuemax": 100,
									"aria-valuenow": Math.round(Math.min(100, globalRatio * 100)),
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "aie-meter-fill",
										style: {
											width: `${Math.min(100, globalRatio * 100)}%`,
											background: byteColor(globalRatio)
										}
									})
								})
							]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "aie-chip-row",
						children: GLOBAL_ROOT_ORDER.map((root) => globalChip(root))
					}),
					activeGlobal === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "aie-hint",
						children: t("loading")
					}) : activeGlobal.readFailed === "too-large" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "aie-alert aie-alert-warn",
						children: t("tooLargeGlobalBody", { path: activeGlobalDisplay })
					}) : activeGlobal.readFailed === "not-text" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "aie-alert aie-alert-warn",
						children: t("notTextGlobalBody", { path: activeGlobalDisplay })
					}) : activeGlobal.readFailed === "failed" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-row aie-row-wrap",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "aie-alert aie-alert-danger",
							style: {
								flex: "1 1 220px",
								minWidth: 0
							},
							children: t("globalReadFailed", { message: activeGlobal.readErrorMessage ?? "" })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "aie-btn aie-btn-secondary",
							onClick: () => void loadGlobal(activeGlobalRoot),
							children: t("retry")
						})]
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
							className: "aie-textarea",
							value: activeGlobal.draft,
							spellCheck: false,
							"aria-label": activeGlobalDisplay,
							onChange: (event) => {
								const draft = event.target.value;
								const root = activeGlobalRoot;
								globalDraftRefs.current[root] = draft;
								setGlobalEditors((previous) => {
									const target = previous[root];
									if (target === null) return previous;
									return {
										...previous,
										[root]: {
											...target,
											draft
										}
									};
								});
							},
							placeholder: t("globalPlaceholder")
						}),
						activeGlobal.conflict && conflictBanner(() => void loadGlobal(activeGlobalRoot), () => void saveGlobal(true)),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-editor-footer",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "aie-status",
								children: globalStatus
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "aie-actions",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "aie-btn aie-btn-secondary",
									onClick: () => {
										const root = activeGlobalRoot;
										setGlobalEditors((previous) => {
											const target = previous[root];
											if (target === null) return previous;
											globalDraftRefs.current[root] = target.content;
											return {
												...previous,
												[root]: {
													...target,
													draft: target.content
												}
											};
										});
									},
									disabled: activeGlobal.draft === activeGlobal.content,
									children: t("revert")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "aie-btn aie-btn-primary",
									onClick: () => void saveGlobal(false),
									disabled: busyRef.current || activeGlobal.draft === activeGlobal.content,
									children: t("save")
								})]
							})]
						})
					] }),
					anyGlobalOverLimit && activeGlobal?.readFailed !== "too-large" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "aie-alert aie-alert-warn",
						children: t("anyGlobalOverLimit")
					})
				]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "aie-surface",
				"aria-label": t("projectsTitle"),
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "aie-section-head",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-project-heading",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: "aie-section-toggle",
							"aria-expanded": open,
							onClick: toggleOpen,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "aie-chevron",
									"aria-hidden": "true",
									children: open ? "▾" : "▸"
								}),
								" ",
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("projectsTitle") })
							]
						}), projects !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "aie-count",
							children: t("projectCount", { count: usableProjects.length })
						})]
					}), chain !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-budget-wrap",
						children: [
							projectOverBudget && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "aie-warn-text",
								role: "alert",
								children: t("projectOverBudget")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "aie-budget-text",
								children: t("projectChainBudget", {
									used: formatBytes(projectBytes),
									budget: formatBytes(projectBudgetBytes)
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "aie-meter",
								role: "progressbar",
								"aria-label": t("projectsTitle"),
								"aria-valuemin": 0,
								"aria-valuemax": 100,
								"aria-valuenow": Math.round(Math.min(100, projectRatio * 100)),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "aie-meter-fill",
									style: {
										width: `${Math.min(100, projectRatio * 100)}%`,
										background: byteColor(projectRatio)
									}
								})
							})
						]
					})]
				}), open && (projects === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "aie-hint",
					children: loadError ?? t("loading")
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-toolbar-row",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
								className: "aie-select",
								value: selectedDir ?? "",
								onChange: (event) => {
									const dir = event.target.value;
									setSelectedDirSynced(dir === "" ? null : dir);
									++editingReqRef.current;
									setEditing(null);
									if (dir === "") window.localStorage.removeItem(SELECTED_KEY);
									else window.localStorage.setItem(SELECTED_KEY, dir);
								},
								children: [usableProjects.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
									value: "",
									children: t("noProjects")
								}), usableProjects.map((entry) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
									value: entry.realpath ?? entry.dir,
									children: t("projectOption", {
										label: entry.label,
										source: entry.source === "manual" ? t("sourceManual") : t("sourceAuto")
									})
								}, entry.id))]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "aie-btn aie-btn-secondary aie-toolbar-btn",
								onClick: () => {
									(async () => {
										const dir = await pickDirectory();
										if (dir !== null) addProject(dir);
										else say("error", t("flashPickerUnavailable"));
									})();
								},
								children: t("chooseDirectory")
							}),
							selectedEntry !== null && selectedEntry !== void 0 && selectedEntry.source === "manual" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "aie-btn aie-btn-secondary",
								onClick: () => void removeProject(selectedEntry.id.slice(7), selectedEntry.label),
								children: t("remove")
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "aie-toolbar-row",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: "aie-input",
							value: manualDir,
							placeholder: t("manualPathPlaceholder"),
							onChange: (event) => setManualDir(event.target.value),
							onKeyDown: (event) => {
								if (event.key === "Enter" && manualDir.trim() !== "") addProject(manualDir);
							}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "aie-btn aie-btn-secondary aie-toolbar-btn",
							disabled: manualDir.trim() === "" || busyRef.current,
							onClick: () => void addProject(manualDir),
							children: t("add")
						})]
					}),
					chain !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "aie-chain",
						children: chain.dirs.map((dir) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "aie-dir",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "aie-dir-head",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "aie-dir-path",
										children: dir.displayPath
									}), dir.isRoot && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "aie-badge",
										children: t("projectRootBadge")
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "aie-chip-row",
									children: dir.slots.map((slot) => {
										const label = `${slot.dedupWith !== void 0 ? t("slotDedup", {
											name: slot.name,
											other: slot.dedupWith
										}) : slot.bytes !== void 0 ? t("slotWithBytes", {
											name: slot.name,
											size: formatBytes(slot.bytes)
										}) : slot.name}${slot.overLimit ? ` ${t("chipOverLimit")}` : ""}${slot.notText ? ` ${t("chipNotText")}` : ""}`;
										const activeSlot = editing !== null && editing.dir === dir.absolutePath && editing.name === slot.name;
										if (slot.exists) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: [
												"aie-chip",
												slot.overLimit || slot.notText ? "aie-chip-warn" : "",
												activeSlot ? "aie-chip-active" : ""
											].filter(Boolean).join(" "),
											title: slot.overLimit ? t("tooltipSlotOverLimit") : slot.notText ? t("tooltipSlotNotText") : slot.readFailed ? t("tooltipSlotReadFailed") : slot.dedupWith !== void 0 ? t("tooltipSlotDedup") : void 0,
											onClick: () => void openEditor(dir.absolutePath, slot),
											children: label
										}, slot.name);
										return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
											type: "button",
											className: `aie-chip aie-chip-new${activeSlot ? " aie-chip-active" : ""}`,
											title: t("newFileTitle", { path: slot.displayPath }),
											onClick: () => void openEditor(dir.absolutePath, slot),
											children: ["+ ", slot.name]
										}, slot.name);
									})
								}),
								editing !== null && editing.dir === dir.absolutePath && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "aie-inline-editor",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "aie-inline-head",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "aie-inline-path",
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "aie-mono",
													children: editing.displayPath
												}), !editing.exists && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "aie-badge",
													children: t("newTag")
												})]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "aie-btn aie-btn-ghost",
												onClick: () => {
													++editingReqRef.current;
													setEditing(null);
												},
												children: t("close")
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
											className: "aie-textarea aie-textarea-project",
											value: editing.draft,
											spellCheck: false,
											"aria-label": editing.displayPath,
											onChange: (event) => {
												const draft = event.target.value;
												setEditing((previous) => previous === null ? previous : {
													...previous,
													draft
												});
											}
										}),
										editing.conflict && conflictBanner(() => void reloadEditing(), () => void saveEditing(true)),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "aie-editor-footer",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "aie-status",
												children: editingStatus
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "aie-actions",
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: "aie-btn aie-btn-secondary",
													onClick: () => setEditing((previous) => previous === null ? previous : {
														...previous,
														draft: previous.content
													}),
													disabled: editing.draft === editing.content,
													children: t("revert")
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: "aie-btn aie-btn-primary",
													onClick: () => void saveEditing(false),
													disabled: editingBusyRef.current || editing.draft === editing.content,
													children: t("save")
												})]
											})]
										})
									]
								})
							]
						}, dir.absolutePath))
					})
				] }))]
			})
		]
	});
}

//#endregion
//#region src/client/nav-icon.ts
function registerSettingsNavIcon(ctx) {
	ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
		name: "settings.section.icon",
		id: "agent-instructions-editor"
	}, SectionIcon));
}

//#endregion
//#region src/client/index.tsx
const NS = "agent-instructions-editor";
const API_BASE = "/agent-instructions/api";
let activeTranslate = null;
function formatZhMessage(key, params) {
	const template = zh[key];
	if (params === void 0) return template;
	return template.replace(/\{(\w+)\}/g, (match, name) => {
		const value = params[name];
		return value === void 0 || value === null ? match : String(value);
	});
}
function tr(key, params) {
	return activeTranslate !== null ? activeTranslate(key, params) : formatZhMessage(key, params);
}
function errorTextMap() {
	return {
		"not-ready": tr("apiErrorNotReady"),
		"readonly": tr("apiErrorReadonly"),
		"content-type-json-required": tr("apiErrorContentTypeJsonRequired"),
		"cross-origin-forbidden": tr("apiErrorCrossOriginForbidden"),
		"host-not-allowed": tr("apiErrorHostNotAllowed"),
		"owner-required": tr("apiErrorOwnerRequired"),
		"body-too-large": tr("apiErrorBodyTooLarge"),
		"bad-json": tr("apiErrorBadJson"),
		"invalid-name": tr("apiErrorInvalidName"),
		"invalid-target": tr("apiErrorInvalidTarget"),
		"invalid-dir": tr("apiErrorInvalidDir"),
		"dir-missing": tr("apiErrorDirMissing"),
		"not-a-directory": tr("apiErrorNotADirectory"),
		"unknown-project": tr("apiErrorUnknownProject"),
		"dir-not-editable": tr("apiErrorDirNotEditable"),
		"file-too-large": tr("apiErrorFileTooLarge"),
		"not-text": tr("apiErrorNotText"),
		"revision-required": tr("apiErrorRevisionRequired"),
		"unknown-op": tr("apiErrorUnknownOp")
	};
}
async function readProjects() {
	const response = await fetch(`${API_BASE}/projects`, { cache: "no-store" });
	const raw = await response.text();
	const fallback = tr("apiFallbackProjectsUnavailable");
	const parsed = parseApiResponse(response.status, response.ok, raw, fallback, errorTextMap());
	if (!parsed.ok || parsed.body === null) throw new Error(parsed.errorMessage ?? fallback);
	return parsed.body;
}
async function writeProjects(write, expectedRevision) {
	try {
		const response = await fetch(`${API_BASE}/projects`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				...write,
				expectedRevision
			}),
			cache: "no-store"
		});
		const raw = await response.text();
		const fallback = tr("apiFallbackOperationFailed");
		const parsed = parseApiResponse(response.status, response.ok, raw, fallback, errorTextMap());
		if (response.status === 409) return {
			ok: false,
			conflict: true
		};
		if (!parsed.ok || parsed.body === null) return {
			ok: false,
			message: parsed.errorMessage ?? fallback
		};
		return {
			ok: true,
			view: parsed.body
		};
	} catch (error) {
		return {
			ok: false,
			message: error instanceof Error ? error.message : String(error)
		};
	}
}
async function readChain(dir) {
	const response = await fetch(`${API_BASE}/chain?dir=${encodeURIComponent(dir)}`, { cache: "no-store" });
	const raw = await response.text();
	const fallback = tr("apiFallbackChainUnavailable");
	const parsed = parseApiResponse(response.status, response.ok, raw, fallback, errorTextMap());
	if (!parsed.ok || parsed.body === null) throw new Error(parsed.errorMessage ?? fallback);
	return parsed.body;
}
/** Fetch error carrying the API error code so callers can branch on it
* (e.g. the global editor's file-too-large / not-text states) instead of
* parsing text. */
var ApiError = class extends Error {
	code;
	status;
	constructor(code, status, message) {
		super(message);
		this.name = "ApiError";
		this.code = code;
		this.status = status;
	}
};
async function readFile(scope, dir, name, root) {
	const params = new URLSearchParams({
		scope,
		...dir !== void 0 ? { dir } : {},
		...root !== void 0 ? { root } : {},
		name
	});
	const response = await fetch(`${API_BASE}/file?${params.toString()}`, { cache: "no-store" });
	const raw = await response.text();
	const fallback = tr("apiFallbackFileUnreadable");
	const parsed = parseApiResponse(response.status, response.ok, raw, fallback, errorTextMap());
	if (!parsed.ok || parsed.body === null) throw new ApiError(parsed.errorCode ?? "unknown", response.status, parsed.errorMessage ?? fallback);
	return parsed.body;
}
async function writeFile(write) {
	try {
		const response = await fetch(`${API_BASE}/file`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(write),
			cache: "no-store"
		});
		const raw = await response.text();
		const fallback = tr("apiFallbackSaveFailed");
		const parsed = parseApiResponse(response.status, response.ok, raw, fallback, errorTextMap());
		if (response.status === 409) {
			const exists = parsed.body?.exists;
			return {
				ok: false,
				conflict: true,
				exists: typeof exists === "boolean" ? exists : void 0
			};
		}
		if (!parsed.ok || parsed.body === null) return {
			ok: false,
			message: parsed.errorMessage ?? fallback
		};
		const payload = parsed.body;
		return {
			ok: true,
			bytes: payload.bytes,
			mtimeMs: payload.mtimeMs
		};
	} catch (error) {
		return {
			ok: false,
			message: error instanceof Error ? error.message : String(error)
		};
	}
}
const inject = [
	"slots",
	"locale",
	"remote"
];
function apply(ctx) {
	ctx.effect(() => ctx.locale.register(NS, {
		zh,
		en
	}), "agent-instructions-editor: dictionaries");
	const tNav = typeof ctx.locale.bind === "function" ? ctx.locale.bind(NS) : null;
	activeTranslate = tNav !== null ? (key, params) => tNav(key, params) : null;
	const listeners = /* @__PURE__ */ new Set();
	const subscribeRefresh = (fn) => {
		listeners.add(fn);
		return () => {
			listeners.delete(fn);
		};
	};
	const refresh = () => {
		for (const fn of listeners) try {
			fn();
		} catch {}
	};
	ctx.effect(() => ctx.remote.$on("settings/document-updated", (ns) => {
		if (typeof ns === "string" && (ns === NS || ns.includes("agent-instructions-editor"))) refresh();
	}), "agent-instructions-editor: settings invalidation");
	const pickDirectory = async () => {
		try {
			const result = await ctx.remote.directoryPicker.pick();
			return result.ok ? result.value : null;
		} catch {
			return null;
		}
	};
	registerSettingsNavIcon(ctx);
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: NS,
		order: 42,
		locale: NS,
		label: () => tNav !== null ? tNav("title") : zh.title,
		inject: () => ({
			readProjects,
			writeProjects,
			readChain,
			readFile,
			writeFile,
			pickDirectory,
			subscribeRefresh
		})
	}, InstructionsSection));
}

//#endregion
exports.apply = apply;
exports.inject = inject;
return module.exports; } });
//# sourceMappingURL=client.js.map