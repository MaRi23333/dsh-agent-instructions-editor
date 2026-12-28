import { promises, realpathSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import z from "@deepseek-ai/schemastery";

//#region src/chain.ts
const DSH_HOME_DIR_NAME = ".dsh";
const AGENTS_HOME_DIR_NAME = ".agents";
const PROJECT_ROOT_MARKERS = [".git"];
const BASE_CANDIDATES = ["AGENTS.md", "CLAUDE.md"];
const LOCAL_CANDIDATES = ["AGENTS.local.md", "CLAUDE.local.md"];
const USER_GLOBAL_FILE = "AGENTS.md";
const GLOBAL_ROOT_IDS = ["dsh", "agents"];
/** Every file name the editor may ever read or write. */
const EDITABLE_NAMES = [...BASE_CANDIDATES, ...LOCAL_CANDIDATES];
/** dsh-base's budget for the rendered baseline message. */
const DEFAULT_MAX_BYTES = 65536;
/** The loader's per-source-file read cap; bigger files are skipped by the loader. */
const MAX_SOURCE_BYTES = 1048576;
/** Expand supported tilde prefixes against the OS home. */
function expandHomePath(target) {
	if (target === "~") return os.homedir();
	if (target.startsWith("~/") || target.startsWith("~\\")) return path.join(os.homedir(), target.slice(2));
	return target;
}
/**
* Resolve the harness home: explicit config, then a non-blank `$DSH_HOME`,
* then `~/.dsh`; expanded and resolved to an absolute normalized path.
*/
function resolveDshHome(configured, env = process.env) {
	const fromEnv = env.DSH_HOME;
	const chosen = configured ?? (fromEnv !== void 0 && fromEnv.trim().length > 0 ? fromEnv : path.join(os.homedir(), DSH_HOME_DIR_NAME));
	return path.resolve(expandHomePath(chosen));
}
/** `~/.dsh` for the default home, `$DSH_HOME` for anything else. */
function dshHomeDisplay(resolvedHome) {
	return path.resolve(resolvedHome) === path.resolve(path.join(os.homedir(), DSH_HOME_DIR_NAME)) ? "~/.dsh" : "$DSH_HOME";
}
/** Absolute path of the user-global instruction file. */
function userGlobalPath(configured, env = process.env) {
	return path.join(resolveDshHome(configured, env), USER_GLOBAL_FILE);
}
/** Display form of the user-global path, exactly as the loader renders it. */
function userGlobalDisplayPath(configured, env = process.env) {
	return `${dshHomeDisplay(resolveDshHome(configured, env))}/${USER_GLOBAL_FILE}`;
}
/**
* Resolve the agents home: explicit config, then a non-blank
* `$DSH_AGENTS_HOME`, then `~/.agents`; expanded and resolved to an absolute
* normalized path.
*/
function resolveAgentsHome(configured, env = process.env) {
	const fromEnv = env.DSH_AGENTS_HOME;
	const chosen = configured ?? (fromEnv !== void 0 && fromEnv.trim().length > 0 ? fromEnv : path.join(os.homedir(), AGENTS_HOME_DIR_NAME));
	return path.resolve(expandHomePath(chosen));
}
/** `~/.agents` for the default home, `$DSH_AGENTS_HOME` for anything else. */
function agentsHomeDisplay(resolvedHome) {
	return path.resolve(resolvedHome) === path.resolve(path.join(os.homedir(), AGENTS_HOME_DIR_NAME)) ? "~/.agents" : "$DSH_AGENTS_HOME";
}
/** Absolute path of the agents-global instruction file. */
function agentsGlobalPath(configured, env = process.env) {
	return path.join(resolveAgentsHome(configured, env), USER_GLOBAL_FILE);
}
/** Display form of the agents-global path, matching the loader's rendering. */
function agentsGlobalDisplayPath(configured, env = process.env) {
	return `${agentsHomeDisplay(resolveAgentsHome(configured, env))}/${USER_GLOBAL_FILE}`;
}
/**
* Resolve one user-global instruction target by root id. `dsh` maps to
* `$DSH_HOME/AGENTS.md`, `agents` to `$DSH_AGENTS_HOME/AGENTS.md`.
*/
function resolveGlobalTarget(root, options = {}) {
	const env = options.env ?? process.env;
	if (root === "agents") return {
		root,
		absolutePath: agentsGlobalPath(options.agentsHome, env),
		displayPath: agentsGlobalDisplayPath(options.agentsHome, env)
	};
	return {
		root,
		absolutePath: userGlobalPath(options.dshHome, env),
		displayPath: userGlobalDisplayPath(options.dshHome, env)
	};
}
/**
* Read a file as strict UTF-8 text, matching the loader's dsh-fs text check:
* raw read failures are `read-failed`; a NUL byte or invalid UTF-8 sequence
* is `not-text` (the loader skips such sources entirely).
*/
async function readStrictUtf8File(absolutePath) {
	let buffer;
	try {
		buffer = await promises.readFile(absolutePath);
	} catch {
		return {
			ok: false,
			error: "read-failed"
		};
	}
	if (buffer.includes(0)) return {
		ok: false,
		error: "not-text"
	};
	try {
		return {
			ok: true,
			content: new TextDecoder("utf-8", {
				fatal: true,
				ignoreBOM: true
			}).decode(buffer),
			bytes: buffer.byteLength
		};
	} catch (error) {
		if (error instanceof TypeError) return {
			ok: false,
			error: "not-text"
		};
		return {
			ok: false,
			error: "read-failed"
		};
	}
}
/**
* Comparison key for directory identity (dedup and "already seen" sets).
* Case-folded **only** on platforms whose default filesystem is
* case-insensitive; on case-sensitive filesystems `/repo/A` and `/repo/a`
* are distinct directories and must not collide. This key is for comparison
* only — it must never be used as an actual filesystem path (AIE-PATH-004).
*/
function dirKey(target, platform = process.platform) {
	const resolved = path.resolve(target);
	return platform === "win32" ? resolved.toLowerCase() : resolved;
}
/**
* Evaluate the user-global chain and the project chain against independent
* per-chain budgets. Each chain may use up to `perChainBudgetBytes` on its
* own; exceeding one chain's budget never flags the other chain.
*/
function evaluateDualChainBudget(userGlobalBytes, projectBytes, perChainBudgetBytes = DEFAULT_MAX_BYTES) {
	const ratioOf = (bytes) => perChainBudgetBytes > 0 ? bytes / perChainBudgetBytes : 0;
	const userGlobal = {
		bytes: userGlobalBytes,
		budgetBytes: perChainBudgetBytes,
		overBudget: userGlobalBytes > perChainBudgetBytes,
		ratio: ratioOf(userGlobalBytes)
	};
	const project = {
		bytes: projectBytes,
		budgetBytes: perChainBudgetBytes,
		overBudget: projectBytes > perChainBudgetBytes,
		ratio: ratioOf(projectBytes)
	};
	return {
		userGlobal,
		project,
		combinedBytes: userGlobalBytes + projectBytes,
		combinedBudgetBytes: perChainBudgetBytes * 2,
		anyOverBudget: userGlobal.overBudget || project.overBudget
	};
}
function mergeSessionWorkspaces(previous, records, options) {
	const latest = /* @__PURE__ */ new Map();
	for (const record of records) {
		const cwd = record.cwd;
		if (typeof cwd !== "string" || cwd === "" || options.isNoise(cwd)) continue;
		const created = typeof record.createdAt === "number" ? record.createdAt : 0;
		const key = dirKey(cwd, options.platform);
		const known = latest.get(key);
		if (known === void 0 || created > known.created) latest.set(key, {
			dir: path.resolve(cwd),
			created
		});
	}
	const seen = new Set(previous.map((entry) => dirKey(entry.dir, options.platform)));
	const extra = [...latest.entries()].filter(([key]) => !seen.has(key)).sort((a, b) => b[1].created - a[1].created).slice(0, options.limit ?? 12).map(([, recent]) => ({ dir: recent.dir }));
	return [...previous, ...extra];
}
function hasHostMarker(value) {
	if (value === void 0 || value === null || value === false) return false;
	if (typeof value === "string") {
		const trimmed = value.trim().toLowerCase();
		return trimmed !== "" && trimmed !== "local";
	}
	if (typeof value === "object") {
		const record = value;
		if (typeof record.kind === "string" && record.kind.trim().toLowerCase() === "local") return false;
		if (typeof record.id === "string" && record.id.trim().toLowerCase() === "local") return false;
		return Object.keys(record).length > 0;
	}
	return true;
}
/** True when the value names a remote host (never a local filesystem path). */
function hasRemoteHost(value) {
	if (value === null || value === void 0 || typeof value !== "object") return false;
	return hasHostMarker(value.hostId) || hasHostMarker(value.host);
}
/** True when the value is a non-blank absolute path usable as a local directory. */
function isUsableLocalDir(value) {
	return typeof value === "string" && value.trim() !== "" && path.isAbsolute(value.trim());
}
/**
* Resolve the local working directory of one workspace.
*
* DSH 0.4 removed `Workspace.path`: each workspace carries
* `defaultEnvironmentId` and the registry's `environments` collection maps it
* to a resource list whose first directory resource is the main directory.
* DSH 0.2/0.3 workspaces still expose a direct `path` and remain supported.
* Remote hosts, non-directory resources, missing environments and malformed
* values all resolve to `null` instead of throwing.
*/
function resolveWorkspaceDir(workspace, environments) {
	if (!workspace || typeof workspace !== "object" || hasRemoteHost(workspace)) return null;
	const envId = workspace.defaultEnvironmentId;
	if (typeof envId === "string" && envId.trim() !== "" && environments != null && typeof environments === "object") {
		if (typeof environments.get === "function") try {
			const env = environments.get(envId);
			if (!env || typeof env !== "object" || hasRemoteHost(env)) return null;
			const main = Array.isArray(env.resources) ? env.resources[0] : void 0;
			if (!main || typeof main !== "object") return null;
			if (main.kind !== void 0 && main.kind !== "dir") return null;
			if (hasRemoteHost(main)) return null;
			return isUsableLocalDir(main.path) ? main.path.trim() : null;
		} catch {
			return null;
		}
		if (typeof environments.mainDirectory === "function") try {
			const dir = environments.mainDirectory(envId);
			return isUsableLocalDir(dir) ? dir.trim() : null;
		} catch {
			return null;
		}
		return null;
	}
	if (isUsableLocalDir(workspace.path)) return workspace.path.trim();
	return null;
}
/**
* Collect local workspace entries from a registry. Each workspace is resolved
* inside its own try/catch so one throwing or malformed entry never hides the
* remaining workspaces; `environments` being absent keeps the legacy path
* fallback working unchanged.
*/
function collectWorkspaceEntries(registry) {
	if (!registry || typeof registry.list !== "function") return [];
	let workspaces;
	try {
		workspaces = registry.list();
	} catch {
		return [];
	}
	if (!Array.isArray(workspaces)) return [];
	const entries = [];
	for (const item of workspaces) try {
		const workspace = item;
		const dir = resolveWorkspaceDir(workspace, registry.environments);
		if (dir === null) continue;
		const label = typeof workspace?.title === "string" && workspace.title.trim() !== "" ? workspace.title : void 0;
		entries.push({
			dir,
			...label !== void 0 ? { label } : {}
		});
	} catch {
		continue;
	}
	return entries;
}
/** One settled tail promise per resolved target path. */
const writeQueues = /* @__PURE__ */ new Map();
/**
* Run `task` only after every previously enqueued task for `key` has
* settled. The returned promise propagates the task's result/rejection to
* the caller, while the stored tail never rejects (the chain must survive
* failures). Callers re-check their version fence inside the task, so two
* concurrent same-version writers serialize and the second one conflicts
* instead of silently clobbering the first.
*/
function enqueueWrite(key, task) {
	const run = (writeQueues.get(key) ?? Promise.resolve()).then(task, task);
	const tail = run.then(() => void 0, () => void 0);
	writeQueues.set(key, tail);
	tail.then(() => {
		if (writeQueues.get(key) === tail) writeQueues.delete(key);
	});
	return run;
}
/** Tri-state presence test mirroring the loader: present only when stat succeeds and isFile(). */
async function statFile(absolutePath) {
	try {
		const info = await promises.stat(absolutePath);
		return info.isFile() ? {
			size: info.size,
			mtimeMs: info.mtimeMs
		} : "absent";
	} catch (error) {
		const code = error.code;
		return code === "ENOENT" || code === "ENOTDIR" ? "absent" : "unavailable";
	}
}
async function existsAsMarker(absolutePath) {
	try {
		await promises.stat(absolutePath);
		return true;
	} catch {
		return false;
	}
}
/**
* Walk upward from `cwd` testing markers (any existing entry — a worktree
* `.git` file counts); stop only at the filesystem root. No marker ⇒ the
* cwd itself is the root, exactly like the loader.
*/
async function findProjectRoot(cwd, markers = PROJECT_ROOT_MARKERS) {
	let current = path.resolve(cwd);
	for (;;) {
		for (const marker of markers) if (await existsAsMarker(path.join(current, marker))) return current;
		const parent = path.dirname(current);
		if (parent === current) return path.resolve(cwd);
		current = parent;
	}
}
/** Inclusive ancestor chain `[root, …, cwd]`, broadest first. */
function ancestorChain(root, cwd) {
	const resolvedRoot = path.resolve(root);
	const chain = [];
	let current = path.resolve(cwd);
	while (current !== resolvedRoot) {
		chain.push(current);
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	chain.push(resolvedRoot);
	return chain.reverse();
}
/** SHA-1 of content.trim(), the loader's dedup digest. */
function trimmedDigest(content) {
	return createHash("sha1").update(content.trim(), "utf8").digest("hex");
}
/**
* Probe every candidate in every chain directory (base list first, then
* overlays), then compute per-directory content dedup by reading existing
* files. Read failures leave `dedupWith` unset rather than lying.
*/
async function buildChain(workspaceDir, markers = PROJECT_ROOT_MARKERS) {
	const resolvedWorkspace = path.resolve(workspaceDir);
	const root = await findProjectRoot(resolvedWorkspace, markers);
	const dirs = [];
	for (const dir of ancestorChain(root, resolvedWorkspace)) {
		const relative = path.relative(root, dir);
		const chainDir = {
			absolutePath: dir,
			displayPath: relative === "" ? "." : relative,
			isRoot: dir === root,
			slots: []
		};
		for (const [kind, candidates] of [["base", BASE_CANDIDATES], ["overlay", LOCAL_CANDIDATES]]) for (const name$1 of candidates) {
			const absolutePath = path.join(dir, name$1);
			const stat = await statFile(absolutePath);
			chainDir.slots.push({
				name: name$1,
				kind,
				absolutePath,
				displayPath: path.relative(root, absolutePath),
				exists: stat !== "absent" && stat !== "unavailable",
				...typeof stat === "object" ? {
					bytes: stat.size,
					mtimeMs: stat.mtimeMs,
					...stat.size > MAX_SOURCE_BYTES ? { overLimit: true } : {}
				} : {}
			});
		}
		dirs.push(chainDir);
	}
	for (const dir of dirs) {
		const seen = /* @__PURE__ */ new Map();
		for (const slot of dir.slots) {
			if (!slot.exists || slot.bytes === void 0 || slot.overLimit) continue;
			const read = await readStrictUtf8File(slot.absolutePath);
			if (!read.ok) {
				slot.readFailed = true;
				if (read.error === "not-text") slot.notText = true;
				continue;
			}
			const digest = trimmedDigest(read.content);
			const winner = seen.get(digest);
			if (winner !== void 0) slot.dedupWith = winner;
			else seen.set(digest, slot.displayPath);
		}
	}
	let totalBytes = 0;
	for (const dir of dirs) for (const slot of dir.slots) if (slot.exists && slot.dedupWith === void 0 && !slot.overLimit && !slot.readFailed && slot.bytes !== void 0) totalBytes += slot.bytes;
	return {
		root,
		workspaceDir: resolvedWorkspace,
		dirs,
		totalBytes
	};
}
/**
* Probe both user-global instruction roots in precedence order (`dsh` then
* `agents`). Both files belong to one candidate group: identical trimmed
* content deduplicates the later root against the earlier one, and bytes are
* counted once. Over-1 MiB, unreadable and non-text files are excluded from
* dedup and the budget, mirroring the loader.
*/
async function buildGlobalChain(options = {}) {
	const files = [];
	for (const root of GLOBAL_ROOT_IDS) {
		const target = resolveGlobalTarget(root, options);
		const stat = await statFile(target.absolutePath);
		const slot = {
			root,
			absolutePath: target.absolutePath,
			displayPath: target.displayPath,
			exists: stat !== "absent" && stat !== "unavailable",
			...typeof stat === "object" ? {
				bytes: stat.size,
				mtimeMs: stat.mtimeMs,
				...stat.size > MAX_SOURCE_BYTES ? { overLimit: true } : {}
			} : {}
		};
		files.push(slot);
	}
	const seen = /* @__PURE__ */ new Map();
	let totalBytes = 0;
	for (const slot of files) {
		if (!slot.exists || slot.bytes === void 0 || slot.overLimit) continue;
		const read = await readStrictUtf8File(slot.absolutePath);
		if (!read.ok) {
			slot.readFailed = true;
			if (read.error === "not-text") slot.notText = true;
			continue;
		}
		const digest = trimmedDigest(read.content);
		const winner = seen.get(digest);
		if (winner !== void 0) slot.dedupWith = winner;
		else {
			seen.set(digest, slot.displayPath);
			totalBytes += slot.bytes;
		}
	}
	return {
		files,
		totalBytes,
		budgetBytes: DEFAULT_MAX_BYTES,
		overBudget: totalBytes > DEFAULT_MAX_BYTES,
		hasOverLimit: files.some((file) => file.overLimit === true)
	};
}

//#endregion
//#region src/index.ts
const name = "agent-instructions-editor";
const inject = [];
const Config = z.object({ manualProjects: z.dict(z.string()).default({}).volatile() });
const NS = "agent-instructions-editor";
const API_BASE = "/agent-instructions/api";
const PROJECT_ID = /^[a-z0-9][a-z0-9-]*$/;
/** JSON body cap — 4 MiB: a ≤1 MiB instruction file with newline-heavy JSON escaping stays well inside it. */
const MAX_BODY_BYTES = 4 << 20;
const sendJson = (res, status, value) => {
	const body = JSON.stringify(value);
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"content-length": Buffer.byteLength(body),
		"cache-control": "no-store"
	});
	res.end(body);
};
const readJsonBody = async (req) => {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		const buffer = chunk;
		size += buffer.length;
		if (size > MAX_BODY_BYTES) return {
			ok: false,
			error: "too-large"
		};
		chunks.push(buffer);
	}
	if (chunks.length === 0) return {
		ok: true,
		body: {}
	};
	try {
		const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		return typeof parsed === "object" && parsed !== null ? {
			ok: true,
			body: parsed
		} : {
			ok: false,
			error: "bad-json"
		};
	} catch {
		return {
			ok: false,
			error: "bad-json"
		};
	}
};
/**
* Host-header allowlist — the anti-DNS-rebinding defense for these routes.
* A rebound attacker domain resolves to 127.0.0.1 but keeps its own name in
* the Host header; only loopback literals/localhost may pass, on any port.
*/
const HOSTNAME_LOOPBACK = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})$/;
const guardHost = (req, res) => {
	const hostHeader = req.headers.host;
	if (hostHeader === void 0) {
		sendJson(res, 403, {
			ok: false,
			error: "host-not-allowed"
		});
		return false;
	}
	const host = hostHeader.trim().toLowerCase();
	const colon = host.lastIndexOf(":");
	const hostname = colon === -1 ? host : host.slice(0, colon);
	if (!HOSTNAME_LOOPBACK.test(hostname)) {
		sendJson(res, 403, {
			ok: false,
			error: "host-not-allowed"
		});
		return false;
	}
	return true;
};
/**
* Explicit owner-only peer guard for DSH 0.3 hosts: when the WebServer passes
* the admitted peer, only a session whose principal kind is `owner` may reach
* the personalization routes. `peer === undefined` preserves compatibility
* with DSH 0.2 hosts and unit harnesses that do not pass a third argument.
*/
const guardOwner = (peer, res) => {
	if (peer === void 0) return true;
	if (peer.principal?.kind !== "owner") {
		sendJson(res, 403, {
			ok: false,
			error: "owner-required",
			message: "只有宿主所有者会话可以访问个性化指令。"
		});
		return false;
	}
	return true;
};
const guardWrite = (req, res) => {
	if ((req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() !== "application/json") {
		sendJson(res, 415, {
			ok: false,
			error: "content-type-json-required"
		});
		return false;
	}
	const origin = req.headers.origin;
	if (origin !== void 0) {
		let originHost = "";
		try {
			originHost = new URL(origin).host;
		} catch {
			originHost = "";
		}
		const hostHeader = req.headers.host ?? "";
		if (originHost === "" || originHost !== hostHeader) {
			sendJson(res, 403, {
				ok: false,
				error: "cross-origin-forbidden"
			});
			return false;
		}
	}
	return true;
};
/** Directories never worth listing as projects. */
function isNoiseDir(dir) {
	if (typeof dir !== "string" || dir.trim() === "" || !path.isAbsolute(dir.trim())) return true;
	const resolved = path.resolve(dir.trim());
	if (path.dirname(resolved) === resolved) return true;
	const home = resolveDshHome();
	if (resolved === home || resolved === path.dirname(home)) return true;
	const agentsHome = resolveAgentsHome();
	if (resolved === agentsHome || resolved === path.dirname(agentsHome)) return true;
	return resolved === path.resolve(os.homedir()) || resolved === os.tmpdir();
}
async function safeRealpath(target) {
	try {
		return await promises.realpath(target);
	} catch {
		return null;
	}
}
function labelFor(dir) {
	const base = path.basename(dir);
	return base === "" ? dir : base;
}
function apply(ctx, config) {
	let settingsService;
	let configEditorService;
	let settingsFailure;
	let entryId;
	let activeWorkspaceRegistry;
	let activeSessionQuery;
	const recentSessionWorkspaces = async () => {
		let entries = [];
		const registry = activeWorkspaceRegistry;
		if (registry !== void 0) try {
			entries = collectWorkspaceEntries(registry);
		} catch {
			entries = [];
		}
		const query = activeSessionQuery;
		if (query !== void 0) try {
			const rawRecords = await query.listSessions();
			if (Array.isArray(rawRecords)) {
				const records = [];
				for (const record of rawRecords) try {
					const header = record?.header;
					if (header === null || header === void 0 || typeof header !== "object") continue;
					if (hasRemoteHost({
						hostId: header.hostId,
						host: header.executionHost
					})) continue;
					if (typeof header.cwd !== "string") continue;
					const cwd = header.cwd.trim();
					if (cwd === "" || !path.isAbsolute(cwd)) continue;
					records.push({
						cwd,
						createdAt: header.createdAt
					});
				} catch {
					continue;
				}
				entries = mergeSessionWorkspaces(entries, records, { isNoise: isNoiseDir });
			}
		} catch {}
		return entries.filter((entry) => !isNoiseDir(entry.dir));
	};
	ctx.inject(["settings"], (sctx) => {
		settingsService = sctx.settings;
		settingsFailure = void 0;
	});
	ctx.inject(["configEditor"], (cctx) => {
		configEditorService = cctx.configEditor;
	});
	/**
	* Locate our own profile entry id. Lazy + cached: at apply time our fiber
	* may not be settled yet, so the config editor may not list us yet; HTTP
	* requests arrive after startup. Primary: fiber identity; fallback: entry
	* ids derived from our plugin/package names.
	*/
	const resolveEntryId = () => {
		if (entryId !== void 0) return entryId;
		const editor = configEditorService;
		if (editor === void 0) return void 0;
		const candidates = editor.entries();
		const own = candidates.find((entry) => entry.fiber === ctx.fiber) ?? candidates.find((entry) => {
			const id = entry.options.id;
			return typeof id === "string" && (id === NS || id.includes(NS) || id.includes("dsh-agent-instructions-editor"));
		});
		if (own !== void 0) entryId = own.options.id;
		return entryId;
	};
	const ownDescriptor = () => {
		const svc = settingsService;
		const id = resolveEntryId();
		if (svc === void 0 || id === void 0) return void 0;
		return svc.describe().find((candidate) => candidate.ns === id);
	};
	ctx.inject(["workspaceRegistry"], (wctx) => {
		const current = wctx.workspaceRegistry;
		activeWorkspaceRegistry = current;
		wctx.effect(() => () => {
			if (activeWorkspaceRegistry === current) activeWorkspaceRegistry = void 0;
		}, "agent-instructions-editor: registry source lifetime");
	});
	ctx.inject(["sessionQuery"], (qctx) => {
		const current = qctx.sessionQuery;
		activeSessionQuery = current;
		qctx.effect(() => () => {
			if (activeSessionQuery === current) activeSessionQuery = void 0;
		}, "agent-instructions-editor: session-query source lifetime");
	});
	const manualProjects = () => {
		const descriptor = ownDescriptor();
		const raw = (descriptor?.user ?? descriptor?.value)?.manualProjects;
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
		const out = {};
		for (const [id, dir] of Object.entries(raw)) if (PROJECT_ID.test(id) && typeof dir === "string" && dir !== "") out[id] = dir;
		return out;
	};
	const currentRevision = () => ownDescriptor()?.revision;
	const registeredProjects = async () => {
		const entries = [];
		for (const { dir, label } of await recentSessionWorkspaces()) {
			if (typeof dir !== "string" || dir === "") continue;
			entries.push({
				id: `session:${dir}`,
				dir,
				realpath: null,
				label: label ?? labelFor(dir),
				source: "session"
			});
		}
		for (const [id, dir] of Object.entries(manualProjects())) entries.push({
			id: `manual:${id}`,
			dir,
			realpath: null,
			label: labelFor(dir),
			source: "manual"
		});
		const byKey = /* @__PURE__ */ new Map();
		for (const entry of entries) {
			const real = await safeRealpath(entry.dir);
			if (real === null) {
				const key$1 = `missing:${dirKey(entry.dir)}`;
				if (!byKey.has(key$1)) byKey.set(key$1, entry);
				continue;
			}
			entry.realpath = real;
			const key = dirKey(real);
			const existing = byKey.get(key);
			if (existing === void 0 || existing.source !== "manual" && entry.source === "manual") byKey.set(key, entry);
		}
		return [...byKey.values()];
	};
	/** Global chain facts + project registry with realpaths resolved lazily. */
	const projectsView = async () => {
		const globalChain = await buildGlobalChain();
		const entries = [];
		for (const entry of await registeredProjects()) entries.push({
			...entry,
			...entry.realpath === null ? { missing: true } : {}
		});
		const { root: _root,...primaryFacts } = globalChain.files.find((file) => file.root === "dsh") ?? globalChain.files[0];
		return {
			writable: settingsService?.writable ?? false,
			revision: currentRevision(),
			home: dshHomeDisplay(resolveDshHome()),
			agentsHome: agentsHomeDisplay(resolveAgentsHome()),
			budgetBytes: DEFAULT_MAX_BYTES,
			global: primaryFacts,
			globals: globalChain.files,
			userGlobalBytes: globalChain.totalBytes,
			userGlobalBudgetBytes: globalChain.budgetBytes,
			userGlobalOverBudget: globalChain.overBudget,
			projects: entries
		};
	};
	/**
	* Every directory the editor may touch: for each registered workspace, the
	* loader's own root→workspace chain, realpathed. Returns the owning project
	* root too, because the loader renders display paths relative to it.
	*/
	const editableChainDirs = async () => {
		const dirs = /* @__PURE__ */ new Set();
		const rootsByDir = /* @__PURE__ */ new Map();
		for (const entry of await registeredProjects()) {
			const realWorkspace = entry.realpath ?? await safeRealpath(entry.dir);
			if (realWorkspace === null) continue;
			const root = await findProjectRoot(realWorkspace);
			for (const dir of ancestorChain(root, realWorkspace)) {
				const real = await safeRealpath(dir);
				if (real === null) continue;
				if (!rootsByDir.has(real)) rootsByDir.set(real, root);
				dirs.add(real);
			}
		}
		return {
			dirs,
			rootsByDir
		};
	};
	/** Whitelist + realpath containment — the whole write-path security model. */
	const resolveTarget = async (scope, dir, name$1, root) => {
		if (typeof name$1 !== "string" || !EDITABLE_NAMES.includes(name$1)) return { error: "invalid-name" };
		if (name$1.includes("/") || name$1.includes("\\") || name$1.includes("..")) return { error: "invalid-name" };
		if (scope === "global") {
			if (dir !== void 0 || name$1 !== USER_GLOBAL_FILE) return { error: "invalid-target" };
			if (root !== void 0 && root !== "dsh" && root !== "agents") return { error: "invalid-target" };
			const target = resolveGlobalTarget(root === void 0 ? "dsh" : root);
			return {
				absolutePath: target.absolutePath,
				displayPath: target.displayPath
			};
		}
		if (root !== void 0) return { error: "invalid-target" };
		if (scope !== "project" || typeof dir !== "string" || dir === "") return { error: "invalid-target" };
		const real = await safeRealpath(dir);
		if (real === null) return { error: "unknown-project" };
		const { dirs, rootsByDir } = await editableChainDirs();
		const projectRoot = dirs.has(real) ? rootsByDir.get(real) : void 0;
		if (projectRoot === void 0) return { error: "dir-not-editable" };
		return {
			absolutePath: path.join(real, name$1),
			displayPath: path.relative(projectRoot, path.join(real, name$1))
		};
	};
	const readFile = async (target) => {
		const stat = await statFile(target.absolutePath);
		if (stat === "unavailable") return {
			status: 503,
			payload: {
				ok: false,
				error: "stat-failed"
			}
		};
		if (stat === "absent") return {
			status: 200,
			payload: {
				ok: true,
				exists: false,
				...target,
				content: "",
				bytes: 0
			}
		};
		if (stat.size > MAX_SOURCE_BYTES) return {
			status: 400,
			payload: {
				ok: false,
				error: "file-too-large",
				message: `文件超过 ${MAX_SOURCE_BYTES} 字节上限（加载器也会跳过它），请在编辑器外处理。`
			}
		};
		const read = await readStrictUtf8File(target.absolutePath);
		if (!read.ok) {
			if (read.error === "not-text") return {
				status: 400,
				payload: {
					ok: false,
					error: "not-text",
					message: "文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。"
				}
			};
			return {
				status: 503,
				payload: {
					ok: false,
					error: "read-failed"
				}
			};
		}
		return {
			status: 200,
			payload: {
				ok: true,
				exists: true,
				...target,
				content: read.content,
				bytes: stat.size,
				mtimeMs: stat.mtimeMs
			}
		};
	};
	const atomicWrite = async (targetPath, content) => {
		const dir = path.dirname(targetPath);
		await promises.mkdir(dir, { recursive: true });
		try {
			const now = Date.now();
			const prefix = `.${path.basename(targetPath)}.tmp-`;
			for (const name$1 of await promises.readdir(dir)) {
				if (!name$1.startsWith(prefix)) continue;
				const stalePath = path.join(dir, name$1);
				const info = await promises.stat(stalePath).catch(() => null);
				if (info !== null && now - info.mtimeMs > 6e4) await promises.rm(stalePath, { force: true }).catch(() => {});
			}
		} catch {}
		const tmp = path.join(dir, `.${path.basename(targetPath)}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`);
		try {
			await promises.writeFile(tmp, content, "utf8");
			try {
				await promises.rename(tmp, targetPath);
			} catch (error) {
				if (error.code !== "EPERM") throw error;
				await new Promise((resolve) => setTimeout(resolve, 50));
				await promises.rename(tmp, targetPath);
			}
		} catch (error) {
			await promises.rm(tmp, { force: true }).catch(() => {});
			throw error;
		}
		const stat = await statFile(targetPath);
		if (typeof stat !== "object") throw new Error("写入后校验失败");
		return {
			bytes: stat.size,
			mtimeMs: stat.mtimeMs
		};
	};
	ctx.inject(["webServer"], (wctx) => {
		const web = wctx.webServer;
		wctx.effect(() => web.register({
			kind: "exact",
			path: `${API_BASE}/projects`,
			auth: "required",
			handler: async (req, res, peer) => {
				if (!guardHost(req, res)) return;
				if (!guardOwner(peer, res)) return;
				if (req.method === "GET") {
					if (settingsFailure !== void 0 || settingsService === void 0 || resolveEntryId() === void 0) {
						sendJson(res, 503, {
							ok: false,
							error: "not-ready",
							message: settingsFailure ?? "设置服务尚未就绪或未定位到自身 profile 条目。"
						});
						return;
					}
					try {
						sendJson(res, 200, {
							ok: true,
							...await projectsView()
						});
					} catch (error) {
						console.error("[agent-instructions-editor] projects read failed:", error);
						sendJson(res, 500, {
							ok: false,
							error: "projects-failed",
							message: "读取项目列表失败，请稍后重试。"
						});
					}
					return;
				}
				if (req.method !== "POST") {
					sendJson(res, 405, {
						ok: false,
						error: "method-not-allowed"
					});
					return;
				}
				if (!guardWrite(req, res)) return;
				const read = await readJsonBody(req);
				if (!read.ok) {
					if (read.error === "too-large") sendJson(res, 413, {
						ok: false,
						error: "body-too-large"
					});
					else sendJson(res, 400, {
						ok: false,
						error: "bad-json"
					});
					return;
				}
				const svc = settingsService;
				const entryNs = resolveEntryId();
				if (settingsFailure !== void 0 || svc === void 0 || entryNs === void 0) {
					sendJson(res, 503, {
						ok: false,
						error: "not-ready",
						message: settingsFailure ?? "设置服务尚未就绪或未定位到自身 profile 条目。"
					});
					return;
				}
				if (!svc.writable) {
					sendJson(res, 403, {
						ok: false,
						error: "readonly"
					});
					return;
				}
				const body = read.body;
				const op = body.op;
				if (typeof body.expectedRevision !== "number") {
					sendJson(res, 400, {
						ok: false,
						error: "revision-required"
					});
					return;
				}
				const expectedRevision = body.expectedRevision;
				let candidate;
				try {
					const current = manualProjects();
					if (op === "add") {
						const dir = typeof body.dir === "string" ? body.dir.trim() : "";
						if (dir === "" || !path.isAbsolute(dir)) {
							sendJson(res, 400, {
								ok: false,
								error: "invalid-dir",
								message: "请提供项目的绝对路径。"
							});
							return;
						}
						const real = await safeRealpath(dir);
						if (real === null) {
							sendJson(res, 400, {
								ok: false,
								error: "dir-missing",
								message: "目录不存在或无法访问。"
							});
							return;
						}
						if (!(await promises.stat(real)).isDirectory()) {
							sendJson(res, 400, {
								ok: false,
								error: "not-a-directory"
							});
							return;
						}
						if (Object.values(current).some((known) => safeRealpathSync(known) === real)) {
							sendJson(res, 200, {
								ok: true,
								...await projectsView()
							});
							return;
						}
						const base = labelFor(real).replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 24) || "project";
						let id = `${base}-${randomBytes(2).toString("hex")}`;
						while (Object.hasOwn(current, id)) id = `${base}-${randomBytes(2).toString("hex")}`;
						candidate = {
							...current,
							[id]: real
						};
					} else if (op === "remove") {
						const id = typeof body.id === "string" ? body.id : "";
						if (!PROJECT_ID.test(id) || !Object.hasOwn(current, id)) {
							sendJson(res, 400, {
								ok: false,
								error: "unknown-project"
							});
							return;
						}
						candidate = { ...current };
						delete candidate[id];
					} else {
						sendJson(res, 400, {
							ok: false,
							error: "unknown-op"
						});
						return;
					}
					const liveSection = svc.describe().find((row) => row.ns === entryNs)?.value ?? {};
					await svc.replace(entryNs, {
						...liveSection,
						manualProjects: candidate
					}, expectedRevision);
					sendJson(res, 200, {
						ok: true,
						...await projectsView()
					});
				} catch (error) {
					console.error("[agent-instructions-editor] projects write failed:", error);
					if (error.code === "SETTINGS_CONFLICT") sendJson(res, 409, {
						ok: false,
						error: "conflict"
					});
					else sendJson(res, 400, {
						ok: false,
						error: "rejected"
					});
				}
			}
		}), "agent-instructions-editor: projects route");
		wctx.effect(() => web.register({
			kind: "exact",
			path: `${API_BASE}/chain`,
			auth: "required",
			handler: async (req, res, peer) => {
				if (!guardHost(req, res)) return;
				if (!guardOwner(peer, res)) return;
				if (req.method !== "GET") {
					sendJson(res, 405, {
						ok: false,
						error: "method-not-allowed"
					});
					return;
				}
				const dir = new URL(req.url ?? "/", "http://localhost").searchParams.get("dir") ?? "";
				const real = dir === "" ? null : await safeRealpath(dir);
				if (real === null) {
					sendJson(res, 400, {
						ok: false,
						error: "unknown-project",
						message: "目录不存在或无法访问。"
					});
					return;
				}
				const { dirs } = await editableChainDirs();
				if (!dirs.has(real)) {
					sendJson(res, 403, {
						ok: false,
						error: "dir-not-editable"
					});
					return;
				}
				const view = await buildChain(real);
				const globalChain = await buildGlobalChain();
				const budget = evaluateDualChainBudget(globalChain.totalBytes, view.totalBytes, DEFAULT_MAX_BYTES);
				sendJson(res, 200, {
					ok: true,
					...view,
					globals: globalChain.files,
					global: {
						exists: globalChain.files.some((file) => file.exists),
						bytes: globalChain.totalBytes,
						overLimit: globalChain.hasOverLimit
					},
					userGlobalBytes: budget.userGlobal.bytes,
					userGlobalBudgetBytes: budget.userGlobal.budgetBytes,
					userGlobalOverBudget: budget.userGlobal.overBudget,
					projectBytes: budget.project.bytes,
					projectBudgetBytes: budget.project.budgetBytes,
					projectOverBudget: budget.project.overBudget,
					totalBytes: budget.combinedBytes,
					budgetBytes: DEFAULT_MAX_BYTES,
					combinedBudgetBytes: budget.combinedBudgetBytes
				});
			}
		}), "agent-instructions-editor: chain route");
		wctx.effect(() => web.register({
			kind: "exact",
			path: `${API_BASE}/file`,
			auth: "required",
			handler: async (req, res, peer) => {
				if (!guardHost(req, res)) return;
				if (!guardOwner(peer, res)) return;
				if (req.method === "GET") {
					const query = new URL(req.url ?? "/", "http://localhost").searchParams;
					const target$1 = await resolveTarget(query.get("scope") ?? void 0, query.get("dir") ?? void 0, query.get("name"), query.get("root") ?? void 0);
					if ("error" in target$1) {
						sendJson(res, target$1.error === "invalid-name" || target$1.error === "invalid-target" ? 400 : 403, {
							ok: false,
							error: target$1.error,
							message: target$1.message
						});
						return;
					}
					const result = await readFile(target$1);
					sendJson(res, result.status, result.payload);
					return;
				}
				if (req.method !== "POST") {
					sendJson(res, 405, {
						ok: false,
						error: "method-not-allowed"
					});
					return;
				}
				if (!guardWrite(req, res)) return;
				const read = await readJsonBody(req);
				if (!read.ok) {
					if (read.error === "too-large") sendJson(res, 413, {
						ok: false,
						error: "body-too-large"
					});
					else sendJson(res, 400, {
						ok: false,
						error: "bad-json"
					});
					return;
				}
				const body = read.body;
				const content = body.content;
				if (typeof content !== "string") {
					sendJson(res, 400, {
						ok: false,
						error: "content-required"
					});
					return;
				}
				if (Buffer.byteLength(content, "utf8") > MAX_SOURCE_BYTES) {
					sendJson(res, 413, {
						ok: false,
						error: "file-too-large",
						message: `内容超过 ${MAX_SOURCE_BYTES} 字节上限。`
					});
					return;
				}
				if (content.includes("\0")) {
					sendJson(res, 400, {
						ok: false,
						error: "not-text",
						message: "内容包含空字节，无法作为文本指令文件写入。"
					});
					return;
				}
				const target = await resolveTarget(body.scope, body.dir, body.name, body.root);
				if ("error" in target) {
					sendJson(res, target.error === "invalid-name" || target.error === "invalid-target" ? 400 : 403, {
						ok: false,
						error: target.error,
						message: target.message
					});
					return;
				}
				try {
					const queueDir = await safeRealpath(path.dirname(target.absolutePath)) ?? path.dirname(target.absolutePath);
					const written = await enqueueWrite(dirKey(path.join(queueDir, path.basename(target.absolutePath))), async () => {
						const stat = await statFile(target.absolutePath);
						if (stat === "unavailable") return {
							status: 503,
							payload: {
								ok: false,
								error: "stat-failed"
							}
						};
						const expectedMtimeMs = body.expectedMtimeMs;
						if (typeof stat === "object") {
							if (stat.size > MAX_SOURCE_BYTES) return {
								status: 400,
								payload: {
									ok: false,
									error: "file-too-large",
									message: `目标文件超过 ${MAX_SOURCE_BYTES} 字节上限，请在编辑器外处理。`
								}
							};
							const existing = await readStrictUtf8File(target.absolutePath);
							if (!existing.ok) {
								if (existing.error === "not-text") return {
									status: 400,
									payload: {
										ok: false,
										error: "not-text",
										message: "目标文件包含空字节或无效 UTF-8 编码，编辑器拒绝覆盖以防损坏非文本文件，请在编辑器外处理。"
									}
								};
								return {
									status: 503,
									payload: {
										ok: false,
										error: "read-failed"
									}
								};
							}
							if (typeof expectedMtimeMs !== "number" || Math.abs(stat.mtimeMs - expectedMtimeMs) > 1) return {
								status: 409,
								payload: {
									ok: false,
									error: "conflict",
									exists: true,
									bytes: stat.size,
									mtimeMs: stat.mtimeMs
								}
							};
						} else if (expectedMtimeMs !== null && expectedMtimeMs !== void 0) return {
							status: 409,
							payload: {
								ok: false,
								error: "conflict",
								exists: false
							}
						};
						const written$1 = await atomicWrite(target.absolutePath, content);
						return {
							status: 200,
							payload: {
								ok: true,
								...target,
								...written$1
							}
						};
					});
					sendJson(res, written.status, written.payload);
				} catch (error) {
					console.error("[agent-instructions-editor] file write failed:", error);
					sendJson(res, 500, {
						ok: false,
						error: "write-failed"
					});
				}
			}
		}), "agent-instructions-editor: file route");
	});
}
/** Best-effort synchronous realpath for duplicate detection; falls back to the raw path. */
function safeRealpathSync(target) {
	try {
		return realpathSync(target);
	} catch {
		return target;
	}
}

//#endregion
export { Config, apply, inject, name };
//# sourceMappingURL=index.js.map