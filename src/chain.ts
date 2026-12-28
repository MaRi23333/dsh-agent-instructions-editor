/**
 * Discovery logic mirroring @deepseek-ai/dsh-agent-instructions and
 * @deepseek-ai/dsh-home-paths exactly, so the editor shows precisely the
 * files the loader would load. Sources of truth (verified against DSH 0.3
 * bundled loader, lib/index.js):
 *
 *   - user-global chain: $DSH_HOME/AGENTS.md then $DSH_AGENTS_HOME/AGENTS.md
 *     (defaults ~/.dsh and ~/.agents), one shared candidate/dedup group
 *   - project-root walk: stat-based marker test (file OR directory), upward
 *     until the filesystem root, no marker ⇒ cwd itself is the root
 *   - chain: project root → … → workspace dir, broadest first, inclusive
 *   - candidates per directory: base list first, then overlay list
 *   - presence: stat succeeds AND isFile()
 *   - strict text: NUL bytes or invalid UTF-8 are rejected as not-text
 *   - dedup: per candidate group, SHA-1 of content.trim(); earliest wins
 *   - budget: each chain gets its own maxBytes 65536; maxSourceBytes 1048576
 *
 * Pure Node — no cordis, no HTTP — so it is unit-testable in isolation.
 *
 * @module dsh-agent-instructions-editor/chain
 */
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export const DSH_HOME_DIR_NAME = '.dsh'
export const AGENTS_HOME_DIR_NAME = '.agents'
export const PROJECT_ROOT_MARKERS: readonly string[] = ['.git']
export const BASE_CANDIDATES: readonly string[] = ['AGENTS.md', 'CLAUDE.md']
export const LOCAL_CANDIDATES: readonly string[] = ['AGENTS.local.md', 'CLAUDE.local.md']
export const USER_GLOBAL_FILE = 'AGENTS.md'

/** The two user-global instruction roots, in loader precedence order. */
export type GlobalRootId = 'dsh' | 'agents'
export const GLOBAL_ROOT_IDS: readonly GlobalRootId[] = ['dsh', 'agents']
/** Every file name the editor may ever read or write. */
export const EDITABLE_NAMES: readonly string[] = [...BASE_CANDIDATES, ...LOCAL_CANDIDATES]
/** dsh-base's budget for the rendered baseline message. */
export const DEFAULT_MAX_BYTES = 65536
/** The loader's per-source-file read cap; bigger files are skipped by the loader. */
export const MAX_SOURCE_BYTES = 1048576

// ── harness home (dsh-home-paths semantics) ────────────────────────────────

/** Expand supported tilde prefixes against the OS home. */
export function expandHomePath(target: string): string {
  if (target === '~') return os.homedir()
  if (target.startsWith('~/') || target.startsWith('~\\')) return path.join(os.homedir(), target.slice(2))
  return target
}

/**
 * Resolve the harness home: explicit config, then a non-blank `$DSH_HOME`,
 * then `~/.dsh`; expanded and resolved to an absolute normalized path.
 */
export function resolveDshHome(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DSH_HOME
  const chosen = configured
    ?? (fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : path.join(os.homedir(), DSH_HOME_DIR_NAME))
  return path.resolve(expandHomePath(chosen))
}

/** `~/.dsh` for the default home, `$DSH_HOME` for anything else. */
export function dshHomeDisplay(resolvedHome: string): string {
  return path.resolve(resolvedHome) === path.resolve(path.join(os.homedir(), DSH_HOME_DIR_NAME)) ? '~/.dsh' : '$DSH_HOME'
}

/** Absolute path of the user-global instruction file. */
export function userGlobalPath(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveDshHome(configured, env), USER_GLOBAL_FILE)
}

/** Display form of the user-global path, exactly as the loader renders it. */
export function userGlobalDisplayPath(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${dshHomeDisplay(resolveDshHome(configured, env))}/${USER_GLOBAL_FILE}`
}

/**
 * Resolve the agents home: explicit config, then a non-blank
 * `$DSH_AGENTS_HOME`, then `~/.agents`; expanded and resolved to an absolute
 * normalized path.
 */
export function resolveAgentsHome(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DSH_AGENTS_HOME
  const chosen = configured
    ?? (fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : path.join(os.homedir(), AGENTS_HOME_DIR_NAME))
  return path.resolve(expandHomePath(chosen))
}

/** `~/.agents` for the default home, `$DSH_AGENTS_HOME` for anything else. */
export function agentsHomeDisplay(resolvedHome: string): string {
  return path.resolve(resolvedHome) === path.resolve(path.join(os.homedir(), AGENTS_HOME_DIR_NAME)) ? '~/.agents' : '$DSH_AGENTS_HOME'
}

/** Absolute path of the agents-global instruction file. */
export function agentsGlobalPath(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveAgentsHome(configured, env), USER_GLOBAL_FILE)
}

/** Display form of the agents-global path, matching the loader's rendering. */
export function agentsGlobalDisplayPath(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${agentsHomeDisplay(resolveAgentsHome(configured, env))}/${USER_GLOBAL_FILE}`
}

/**
 * Resolve one user-global instruction target by root id. `dsh` maps to
 * `$DSH_HOME/AGENTS.md`, `agents` to `$DSH_AGENTS_HOME/AGENTS.md`.
 */
export function resolveGlobalTarget(
  root: GlobalRootId,
  options: { dshHome?: string; agentsHome?: string; env?: NodeJS.ProcessEnv } = {},
): { root: GlobalRootId; absolutePath: string; displayPath: string } {
  const env = options.env ?? process.env
  if (root === 'agents') {
    return {
      root,
      absolutePath: agentsGlobalPath(options.agentsHome, env),
      displayPath: agentsGlobalDisplayPath(options.agentsHome, env),
    }
  }
  return {
    root,
    absolutePath: userGlobalPath(options.dshHome, env),
    displayPath: userGlobalDisplayPath(options.dshHome, env),
  }
}

// ── strict text file reads (dsh-fs semantics in DSH 0.3) ───────────────────

/** Outcome of a strict UTF-8 text read; NUL bytes or invalid UTF-8 are `not-text`. */
export type StrictTextRead =
  | { ok: true; content: string; bytes: number }
  | { ok: false; error: 'not-text' | 'read-failed' }

/**
 * Read a file as strict UTF-8 text, matching the loader's dsh-fs text check:
 * raw read failures are `read-failed`; a NUL byte or invalid UTF-8 sequence
 * is `not-text` (the loader skips such sources entirely).
 */
export async function readStrictUtf8File(absolutePath: string): Promise<StrictTextRead> {
  let buffer: Buffer
  try {
    buffer = await fs.readFile(absolutePath)
  } catch {
    return { ok: false, error: 'read-failed' }
  }
  if (buffer.includes(0)) return { ok: false, error: 'not-text' }
  try {
    // ignoreBOM: true preserves a leading valid UTF-8 BOM verbatim (just like
    // fs.readFile(path, 'utf8')) so read + re-save never strips it; NUL bytes
    // and invalid UTF-8 sequences are still rejected above / here.
    const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer)
    return { ok: true, content, bytes: buffer.byteLength }
  } catch (error) {
    if (error instanceof TypeError) return { ok: false, error: 'not-text' }
    return { ok: false, error: 'read-failed' }
  }
}

// ── identity keys and budget accounting (shared by host routes; pure, unit-tested)

/**
 * Comparison key for directory identity (dedup and "already seen" sets).
 * Case-folded **only** on platforms whose default filesystem is
 * case-insensitive; on case-sensitive filesystems `/repo/A` and `/repo/a`
 * are distinct directories and must not collide. This key is for comparison
 * only — it must never be used as an actual filesystem path (AIE-PATH-004).
 */
export function dirKey(target: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = path.resolve(target)
  return platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Bytes of the user-global file that the instruction loader would actually
 * count toward its budget: sources over MAX_SOURCE_BYTES are skipped
 * entirely, so an over-limit global contributes zero (AIE-BUDGET-003).
 * The result is a source-file estimate for display — the loader's own
 * budget applies to the rendered context and is not byte-identical.
 */
export function countedGlobalBytes(global: { exists: boolean; bytes: number }): number {
  return global.exists && global.bytes <= MAX_SOURCE_BYTES ? global.bytes : 0
}

/** True when the global file exists but the loader would skip it for size. */
export function globalOverLimit(global: { exists: boolean; bytes: number }): boolean {
  return global.exists && global.bytes > MAX_SOURCE_BYTES
}

// ── dual-chain budget model (DSH 0.3: each chain gets its own maxBytes) ────

export interface ChainBudgetStatus {
  bytes: number
  budgetBytes: number
  overBudget: boolean
  ratio: number
}

export interface DualChainBudget {
  userGlobal: ChainBudgetStatus
  project: ChainBudgetStatus
  combinedBytes: number
  combinedBudgetBytes: number
  anyOverBudget: boolean
}

/**
 * Evaluate the user-global chain and the project chain against independent
 * per-chain budgets. Each chain may use up to `perChainBudgetBytes` on its
 * own; exceeding one chain's budget never flags the other chain.
 */
export function evaluateDualChainBudget(
  userGlobalBytes: number,
  projectBytes: number,
  perChainBudgetBytes: number = DEFAULT_MAX_BYTES,
): DualChainBudget {
  const ratioOf = (bytes: number): number => perChainBudgetBytes > 0 ? bytes / perChainBudgetBytes : 0
  const userGlobal: ChainBudgetStatus = {
    bytes: userGlobalBytes,
    budgetBytes: perChainBudgetBytes,
    overBudget: userGlobalBytes > perChainBudgetBytes,
    ratio: ratioOf(userGlobalBytes),
  }
  const project: ChainBudgetStatus = {
    bytes: projectBytes,
    budgetBytes: perChainBudgetBytes,
    overBudget: projectBytes > perChainBudgetBytes,
    ratio: ratioOf(projectBytes),
  }
  return {
    userGlobal,
    project,
    combinedBytes: userGlobalBytes + projectBytes,
    combinedBudgetBytes: perChainBudgetBytes * 2,
    anyOverBudget: userGlobal.overBudget || project.overBudget,
  }
}

/**
 * Fold session cwds into the already-known project list (pure; host passes
 * its noise filter). Newest session per directory identity wins, already
 * known directories are never duplicated, newest-first, capped. Identity
 * uses dirKey(), so case-sensitive filesystems keep `/repo/A` and `/repo/a`
 * apart and the returned `dir` values are always real paths, never
 * comparison keys (AIE-PATH-004).
 */
export interface SessionRecordLike {
  cwd: unknown
  createdAt?: unknown
}

export function mergeSessionWorkspaces(
  previous: SessionWorkspaceLike[],
  records: readonly SessionRecordLike[],
  options: { isNoise: (dir: string) => boolean; limit?: number; platform?: NodeJS.Platform },
): SessionWorkspaceLike[] {
  const latest = new Map<string, { dir: string; created: number }>()
  for (const record of records) {
    const cwd = record.cwd
    if (typeof cwd !== 'string' || cwd === '' || options.isNoise(cwd)) continue
    const created = typeof record.createdAt === 'number' ? record.createdAt : 0
    const key = dirKey(cwd, options.platform)
    const known = latest.get(key)
    if (known === undefined || created > known.created) latest.set(key, { dir: path.resolve(cwd), created })
  }
  const seen = new Set(previous.map((entry) => dirKey(entry.dir, options.platform)))
  const extra = [...latest.entries()]
    .filter(([key]) => !seen.has(key))
    .sort((a, b) => b[1].created - a[1].created)
    .slice(0, options.limit ?? 12)
    .map(([, recent]) => ({ dir: recent.dir }))
  return [...previous, ...extra]
}

/** Minimal shape of the workspace entries flowing through discovery. */
export interface SessionWorkspaceLike {
  dir: string
  label?: string
}

// ── workspace registry resolution (DSH 0.2/0.3 path, DSH 0.4 environments) ──

export interface WorkspaceResourceLike {
  kind?: unknown
  path?: unknown
  hostId?: unknown
  host?: unknown
}

export interface WorkspaceEnvironmentLike {
  resources?: readonly WorkspaceResourceLike[]
  hostId?: unknown
  host?: unknown
}

export interface WorkspaceEnvironmentsLike {
  get?: (id: string) => WorkspaceEnvironmentLike | undefined
  mainDirectory?: (id: string) => string
}

export interface WorkspaceLike {
  path?: unknown
  title?: unknown
  defaultEnvironmentId?: unknown
  hostId?: unknown
  host?: unknown
}

export interface WorkspaceRegistryLike {
  list: () => readonly WorkspaceLike[]
  environments?: WorkspaceEnvironmentsLike
}

function hasHostMarker(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return false
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase()
    return trimmed !== '' && trimmed !== 'local'
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.kind === 'string' && record.kind.trim().toLowerCase() === 'local') return false
    if (typeof record.id === 'string' && record.id.trim().toLowerCase() === 'local') return false
    return Object.keys(record).length > 0
  }
  return true
}

/** True when the value names a remote host (never a local filesystem path). */
export function hasRemoteHost(value: { hostId?: unknown; host?: unknown } | null | undefined): boolean {
  if (value === null || value === undefined || typeof value !== 'object') return false
  return hasHostMarker(value.hostId) || hasHostMarker(value.host)
}

/** True when the value is a non-blank absolute path usable as a local directory. */
export function isUsableLocalDir(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && path.isAbsolute(value.trim())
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
export function resolveWorkspaceDir(
  workspace: WorkspaceLike | null | undefined,
  environments?: WorkspaceEnvironmentsLike,
): string | null {
  if (!workspace || typeof workspace !== 'object' || hasRemoteHost(workspace)) return null

  const envId = workspace.defaultEnvironmentId
  if (typeof envId === 'string' && envId.trim() !== '' && environments != null && typeof environments === 'object') {
    if (typeof environments.get === 'function') {
      try {
        const env = environments.get(envId)
        if (!env || typeof env !== 'object' || hasRemoteHost(env)) return null
        const main = Array.isArray(env.resources) ? env.resources[0] : undefined
        if (!main || typeof main !== 'object') return null
        if (main.kind !== undefined && main.kind !== 'dir') return null
        if (hasRemoteHost(main)) return null
        return isUsableLocalDir(main.path) ? main.path.trim() : null
      } catch {
        return null
      }
    }
    if (typeof environments.mainDirectory === 'function') {
      try {
        const dir = environments.mainDirectory(envId)
        return isUsableLocalDir(dir) ? dir.trim() : null
      } catch {
        return null
      }
    }
    // envId is present and environments could not yield a local directory:
    // never fall through to legacy fields in that case.
    return null
  }

  if (isUsableLocalDir(workspace.path)) return workspace.path.trim()
  return null
}

/**
 * Collect local workspace entries from a registry. Each workspace is resolved
 * inside its own try/catch so one throwing or malformed entry never hides the
 * remaining workspaces; `environments` being absent keeps the legacy path
 * fallback working unchanged.
 */
export function collectWorkspaceEntries(registry: WorkspaceRegistryLike | null | undefined): SessionWorkspaceLike[] {
  if (!registry || typeof registry.list !== 'function') return []
  let workspaces: unknown
  try {
    workspaces = registry.list()
  } catch {
    return []
  }
  if (!Array.isArray(workspaces)) return []
  const entries: SessionWorkspaceLike[] = []
  for (const item of workspaces) {
    try {
      const workspace = item as WorkspaceLike | null | undefined
      const dir = resolveWorkspaceDir(workspace, registry.environments)
      if (dir === null) continue
      const label = typeof workspace?.title === 'string' && workspace.title.trim() !== '' ? workspace.title : undefined
      entries.push({ dir, ...(label !== undefined ? { label } : {}) })
    } catch {
      continue
    }
  }
  return entries
}

// ── per-target write serialization (AIE-WRITE-006) ─────────────────────────

/** One settled tail promise per resolved target path. */
const writeQueues = new Map<string, Promise<unknown>>()

/**
 * Run `task` only after every previously enqueued task for `key` has
 * settled. The returned promise propagates the task's result/rejection to
 * the caller, while the stored tail never rejects (the chain must survive
 * failures). Callers re-check their version fence inside the task, so two
 * concurrent same-version writers serialize and the second one conflicts
 * instead of silently clobbering the first.
 */
export function enqueueWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve()
  const run = previous.then(task, task)
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  writeQueues.set(key, tail)
  void tail.then(() => {
    // Drop the map entry once this is still the newest settled tail.
    if (writeQueues.get(key) === tail) writeQueues.delete(key)
  })
  return run
}

// ── probing ────────────────────────────────────────────────────────────────

export interface StatInfo {
  size: number
  mtimeMs: number
}

/** Tri-state presence test mirroring the loader: present only when stat succeeds and isFile(). */
export async function statFile(absolutePath: string): Promise<StatInfo | 'absent' | 'unavailable'> {
  try {
    const info = await fs.stat(absolutePath)
    return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : 'absent'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'unavailable'
  }
}

async function existsAsMarker(absolutePath: string): Promise<boolean> {
  try {
    await fs.stat(absolutePath)
    return true
  } catch {
    return false
  }
}

// ── project root and chain ─────────────────────────────────────────────────

/**
 * Walk upward from `cwd` testing markers (any existing entry — a worktree
 * `.git` file counts); stop only at the filesystem root. No marker ⇒ the
 * cwd itself is the root, exactly like the loader.
 */
export async function findProjectRoot(cwd: string, markers: readonly string[] = PROJECT_ROOT_MARKERS): Promise<string> {
  let current = path.resolve(cwd)
  for (;;) {
    for (const marker of markers) {
      if (await existsAsMarker(path.join(current, marker))) return current
    }
    const parent = path.dirname(current)
    if (parent === current) return path.resolve(cwd)
    current = parent
  }
}

/** Inclusive ancestor chain `[root, …, cwd]`, broadest first. */
export function ancestorChain(root: string, cwd: string): string[] {
  const resolvedRoot = path.resolve(root)
  const chain: string[] = []
  let current = path.resolve(cwd)
  while (current !== resolvedRoot) {
    chain.push(current)
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  chain.push(resolvedRoot)
  return chain.reverse()
}

// ── chain view ─────────────────────────────────────────────────────────────

export type SlotKind = 'base' | 'overlay'

export interface FileSlot {
  /** Candidate file name, e.g. `AGENTS.local.md`. */
  name: string
  kind: SlotKind
  absolutePath: string
  /** Relative to the project root, platform separators (`AGENTS.md` at root). */
  displayPath: string
  exists: boolean
  bytes?: number
  mtimeMs?: number
  /** displayPath of an earlier sibling with identical trimmed content. */
  dedupWith?: string
  /** Exceeds the loader's per-source read cap; the loader skips it entirely. */
  overLimit?: boolean
  /** Content read failed; the loader would load nothing for it. */
  readFailed?: boolean
  /** Content contains a NUL byte or invalid UTF-8; the loader skips it. */
  notText?: boolean
}

export interface ChainDir {
  absolutePath: string
  /** Relative to the project root; the root itself is `.`. */
  displayPath: string
  isRoot: boolean
  slots: FileSlot[]
}

export interface ChainView {
  root: string
  workspaceDir: string
  dirs: ChainDir[]
  /** Post-dedup byte sum of existing chain files. */
  totalBytes: number
}

/** SHA-1 of content.trim(), the loader's dedup digest. */
function trimmedDigest(content: string): string {
  return createHash('sha1').update(content.trim(), 'utf8').digest('hex')
}

/**
 * Probe every candidate in every chain directory (base list first, then
 * overlays), then compute per-directory content dedup by reading existing
 * files. Read failures leave `dedupWith` unset rather than lying.
 */
export async function buildChain(workspaceDir: string, markers: readonly string[] = PROJECT_ROOT_MARKERS): Promise<ChainView> {
  const resolvedWorkspace = path.resolve(workspaceDir)
  const root = await findProjectRoot(resolvedWorkspace, markers)
  const dirs: ChainDir[] = []

  for (const dir of ancestorChain(root, resolvedWorkspace)) {
    const relative = path.relative(root, dir)
    const chainDir: ChainDir = {
      absolutePath: dir,
      displayPath: relative === '' ? '.' : relative,
      isRoot: dir === root,
      slots: [],
    }
    for (const [kind, candidates] of [['base', BASE_CANDIDATES], ['overlay', LOCAL_CANDIDATES]] as const) {
      for (const name of candidates) {
        const absolutePath = path.join(dir, name)
        const stat = await statFile(absolutePath)
        chainDir.slots.push({
          name,
          kind,
          absolutePath,
          displayPath: path.relative(root, absolutePath),
          exists: stat !== 'absent' && stat !== 'unavailable',
          ...(typeof stat === 'object'
            ? { bytes: stat.size, mtimeMs: stat.mtimeMs, ...(stat.size > MAX_SOURCE_BYTES ? { overLimit: true as const } : {}) }
            : {}),
        })
      }
    }
    dirs.push(chainDir)
  }

  // Per-directory dedup: read existing files strictly, later duplicates of an
  // earlier trimmed digest in the SAME directory are marked with the winner's
  // path. Over-cap, unreadable and non-text files are skipped entirely.
  for (const dir of dirs) {
    const seen = new Map<string, string>()
    for (const slot of dir.slots) {
      if (!slot.exists || slot.bytes === undefined || slot.overLimit) continue
      const read = await readStrictUtf8File(slot.absolutePath)
      if (!read.ok) {
        slot.readFailed = true
        if (read.error === 'not-text') slot.notText = true
        continue
      }
      const digest = trimmedDigest(read.content)
      const winner = seen.get(digest)
      if (winner !== undefined) {
        slot.dedupWith = winner
      } else {
        seen.set(digest, slot.displayPath)
      }
    }
  }

  let totalBytes = 0
  for (const dir of dirs) {
    for (const slot of dir.slots) {
      // Mirror the loader's budget contribution: over-cap, unreadable and
      // non-text files load nothing and contribute zero bytes.
      if (slot.exists && slot.dedupWith === undefined && !slot.overLimit && !slot.readFailed && slot.bytes !== undefined) {
        totalBytes += slot.bytes
      }
    }
  }
  return { root, workspaceDir: resolvedWorkspace, dirs, totalBytes }
}

// ── user-global chain view ─────────────────────────────────────────────────

export interface GlobalFileSlot {
  root: GlobalRootId
  absolutePath: string
  displayPath: string
  exists: boolean
  bytes?: number
  mtimeMs?: number
  /** displayPath of the earlier global root with identical trimmed content. */
  dedupWith?: string
  overLimit?: boolean
  readFailed?: boolean
  notText?: boolean
}

export interface GlobalChainView {
  files: GlobalFileSlot[]
  totalBytes: number
  budgetBytes: number
  overBudget: boolean
  hasOverLimit: boolean
}

/**
 * Probe both user-global instruction roots in precedence order (`dsh` then
 * `agents`). Both files belong to one candidate group: identical trimmed
 * content deduplicates the later root against the earlier one, and bytes are
 * counted once. Over-1 MiB, unreadable and non-text files are excluded from
 * dedup and the budget, mirroring the loader.
 */
export async function buildGlobalChain(
  options: { dshHome?: string; agentsHome?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<GlobalChainView> {
  const files: GlobalFileSlot[] = []
  for (const root of GLOBAL_ROOT_IDS) {
    const target = resolveGlobalTarget(root, options)
    const stat = await statFile(target.absolutePath)
    const slot: GlobalFileSlot = {
      root,
      absolutePath: target.absolutePath,
      displayPath: target.displayPath,
      exists: stat !== 'absent' && stat !== 'unavailable',
      ...(typeof stat === 'object'
        ? { bytes: stat.size, mtimeMs: stat.mtimeMs, ...(stat.size > MAX_SOURCE_BYTES ? { overLimit: true as const } : {}) }
        : {}),
    }
    files.push(slot)
  }

  const seen = new Map<string, string>()
  let totalBytes = 0
  for (const slot of files) {
    if (!slot.exists || slot.bytes === undefined || slot.overLimit) continue
    const read = await readStrictUtf8File(slot.absolutePath)
    if (!read.ok) {
      slot.readFailed = true
      if (read.error === 'not-text') slot.notText = true
      continue
    }
    const digest = trimmedDigest(read.content)
    const winner = seen.get(digest)
    if (winner !== undefined) {
      slot.dedupWith = winner
    } else {
      seen.set(digest, slot.displayPath)
      totalBytes += slot.bytes
    }
  }

  return {
    files,
    totalBytes,
    budgetBytes: DEFAULT_MAX_BYTES,
    overBudget: totalBytes > DEFAULT_MAX_BYTES,
    hasOverLimit: files.some((file) => file.overLimit === true),
  }
}
