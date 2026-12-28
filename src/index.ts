/**
 * dsh-agent-instructions-editor — host half.
 *
 * Serves the browser settings page through the plugin's OWN routes under
 * `/agent-instructions/api/*` (the standard api.settings.* wire face cannot
 * serve a third-party namespace in this harness build — the gateway only
 * exposes its own allowlist — so the editor talks to the host directly,
 * exactly like dsh-subagent-library and dsh-plugin-fish-tts do).
 *
 * Endpoints:
 *   GET  /agent-instructions/api/projects          — registry + global file facts
 *   POST /agent-instructions/api/projects          — add/remove a manual project
 *   GET  /agent-instructions/api/chain?dir=…       — loader-exact chain view
 *   GET  /agent-instructions/api/file?scope=…      — read one instruction file
 *   POST /agent-instructions/api/file              — atomic write with mtime fencing
 *
 * Write safety: candidate names come from a fixed whitelist, directories must
 * realpath into a registered project's root→workspace chain, and writes land
 * through temp-file + rename so the loader never observes a half-written file.
 *
 * @module dsh-agent-instructions-editor
 */
import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { promises as fs, realpathSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { randomBytes } from 'node:crypto'
import z from '@deepseek-ai/schemastery'
import type { SettingsDescriptor, SettingsForms } from '@deepseek-ai/dsh-settings'
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-workspace'
import type {} from '@deepseek-ai/dsh-session-query'
import {
  agentsHomeDisplay,
  ancestorChain,
  buildChain,
  buildGlobalChain,
  collectWorkspaceEntries,
  DEFAULT_MAX_BYTES,
  dirKey,
  dshHomeDisplay,
  EDITABLE_NAMES,
  enqueueWrite,
  evaluateDualChainBudget,
  findProjectRoot,
  hasRemoteHost,
  MAX_SOURCE_BYTES,
  mergeSessionWorkspaces,
  readStrictUtf8File,
  resolveAgentsHome,
  resolveDshHome,
  resolveGlobalTarget,
  statFile,
  USER_GLOBAL_FILE,
} from './chain.ts'
import type { GlobalRootId, SessionRecordLike, WorkspaceRegistryLike } from './chain.ts'

/** Optional third argument passed by the DSH 0.3 WebServer after auth. */
interface AdmittedPeerLike {
  principal?: {
    kind?: unknown
  }
}

declare module '@deepseek-ai/dsh-host-webserver' {
  interface WebRoute {
    auth?: 'required' | 'anonymous' | 'deny'
  }
}

export const name = 'agent-instructions-editor'
export const inject: string[] = []

export interface Config {
  /** Manual project registry, keyed by id (`[a-z0-9][a-z0-9-]*`). */
  manualProjects?: Record<string, string>
}

// No `z<Config>` annotation: 0.2 schemastery's Dict output type (Volatile<…>)
// is not assignable to Record<string, string>, and the loader consumes the
// schema by reflection — the `Config` interface stays the contract for
// apply()'s merged config.
export const Config = z.object({
  manualProjects: z.dict(z.string()).default({}).volatile(),
})

const NS = 'agent-instructions-editor'
const API_BASE = '/agent-instructions/api'
const PROJECT_ID = /^[a-z0-9][a-z0-9-]*$/
/** JSON body cap — 4 MiB: a ≤1 MiB instruction file with newline-heavy JSON escaping stays well inside it. */
const MAX_BODY_BYTES = 4 << 20

// ── HTTP helpers (same posture as dsh-subagent-library) ────────────────────

const sendJson = (res: ServerResponse, status: number, value: unknown): void => {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

type BodyRead =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: 'too-large' | 'bad-json' }

const readJsonBody = async (req: IncomingMessage): Promise<BodyRead> => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY_BYTES) return { ok: false, error: 'too-large' }
    chunks.push(buffer)
  }
  if (chunks.length === 0) return { ok: true, body: {} }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null
      ? { ok: true, body: parsed as Record<string, unknown> }
      : { ok: false, error: 'bad-json' }
  } catch {
    return { ok: false, error: 'bad-json' }
  }
}

/**
 * Host-header allowlist — the anti-DNS-rebinding defense for these routes.
 * A rebound attacker domain resolves to 127.0.0.1 but keeps its own name in
 * the Host header; only loopback literals/localhost may pass, on any port.
 */
const HOSTNAME_LOOPBACK = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})$/

const guardHost = (req: IncomingMessage, res: ServerResponse): boolean => {
  const hostHeader = req.headers.host
  if (hostHeader === undefined) {
    sendJson(res, 403, { ok: false, error: 'host-not-allowed' })
    return false
  }
  const host = hostHeader.trim().toLowerCase()
  const colon = host.lastIndexOf(':')
  const hostname = colon === -1 ? host : host.slice(0, colon)
  if (!HOSTNAME_LOOPBACK.test(hostname)) {
    sendJson(res, 403, { ok: false, error: 'host-not-allowed' })
    return false
  }
  return true
}

/**
 * Explicit owner-only peer guard for DSH 0.3 hosts: when the WebServer passes
 * the admitted peer, only a session whose principal kind is `owner` may reach
 * the personalization routes. `peer === undefined` preserves compatibility
 * with DSH 0.2 hosts and unit harnesses that do not pass a third argument.
 */
const guardOwner = (peer: AdmittedPeerLike | undefined, res: ServerResponse): boolean => {
  if (peer === undefined) return true
  if (peer.principal?.kind !== 'owner') {
    sendJson(res, 403, { ok: false, error: 'owner-required', message: '只有宿主所有者会话可以访问个性化指令。' })
    return false
  }
  return true
}

const guardWrite = (req: IncomingMessage, res: ServerResponse): boolean => {
  const contentType = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') {
    sendJson(res, 415, { ok: false, error: 'content-type-json-required' })
    return false
  }
  const origin = req.headers.origin
  if (origin !== undefined) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    } catch {
      originHost = ''
    }
    const hostHeader = req.headers.host ?? ''
    // Strict same-origin only. The former loopback-prefix exemption let any
    // local web app's page (Origin 127.0.0.1:<other-port>) write instruction
    // files; non-browser local clients send no Origin and remain unaffected.
    if (originHost === '' || originHost !== hostHeader) {
      sendJson(res, 403, { ok: false, error: 'cross-origin-forbidden' })
      return false
    }
  }
  return true
}

// ── project registry ───────────────────────────────────────────────────────

interface ProjectEntry {
  id: string
  dir: string
  realpath: string | null
  label: string
  source: 'manual' | 'session'
}

/**
 * Session-sourced workspaces: the durable workspace registry (the GUI
 * sidebar's project list) plus the most recent distinct session cwds. Wired
 * in `apply` via `ctx.inject` so the plugin still loads if either service is
 * absent — manual projects always work without them.
 */
type SessionWorkspace = { dir: string; label?: string }

/** Directories never worth listing as projects. */
function isNoiseDir(dir: unknown): boolean {
  if (typeof dir !== 'string' || dir.trim() === '' || !path.isAbsolute(dir.trim())) return true
  const resolved = path.resolve(dir.trim())
  if (path.dirname(resolved) === resolved) return true // filesystem root
  const home = resolveDshHome()
  if (resolved === home || resolved === path.dirname(home)) return true
  const agentsHome = resolveAgentsHome()
  if (resolved === agentsHome || resolved === path.dirname(agentsHome)) return true
  return resolved === path.resolve(os.homedir()) || resolved === os.tmpdir()
}

async function safeRealpath(target: string): Promise<string | null> {
  try {
    return await fs.realpath(target)
  } catch {
    return null
  }
}

function labelFor(dir: string): string {
  const base = path.basename(dir)
  return base === '' ? dir : base
}

export function apply(ctx: Context, config: Config): void {
  let settingsService: SettingsForms | undefined
  let configEditorService: ConfigEditor | undefined
  let settingsFailure: string | undefined
  let entryId: string | undefined

  // Per-apply active service slots: replacing them on fiber restart and
  // clearing on dispose keeps O(1) lookup, never retains disposed service
  // instances, and always preserves deterministic precedence (workspaceRegistry
  // before sessionQuery).
  let activeWorkspaceRegistry: WorkspaceRegistryLike | undefined
  let activeSessionQuery: { listSessions: () => Promise<unknown> } | undefined

  const recentSessionWorkspaces = async (): Promise<SessionWorkspace[]> => {
    let entries: SessionWorkspace[] = []
    const registry = activeWorkspaceRegistry
    if (registry !== undefined) {
      try {
        entries = collectWorkspaceEntries(registry)
      } catch {
        entries = []
      }
    }
    const query = activeSessionQuery
    if (query !== undefined) {
      try {
        const rawRecords: unknown = await query.listSessions()
        if (Array.isArray(rawRecords)) {
          const records: SessionRecordLike[] = []
          for (const record of rawRecords) {
            try {
              const header = (record as { header?: Record<string, unknown> } | null | undefined)?.header
              if (header === null || header === undefined || typeof header !== 'object') continue
              if (hasRemoteHost({ hostId: header.hostId, host: header.executionHost })) continue
              if (typeof header.cwd !== 'string') continue
              const cwd = header.cwd.trim()
              if (cwd === '' || !path.isAbsolute(cwd)) continue
              records.push({ cwd, createdAt: header.createdAt })
            } catch {
              continue
            }
          }
          entries = mergeSessionWorkspaces(entries, records, { isNoise: isNoiseDir })
        }
      } catch {
        // best effort — workspace registry entries remain usable
      }
    }
    return entries.filter((entry) => !isNoiseDir(entry.dir))
  }

  // 0.2.x: the settings service (SettingsForms) projects the plugin's
  // exported Config schema per profile entry — there is no runtime
  // `register` anymore. The manual-projects registry lives in our entry's
  // config and is read/written through describe()/update(). (The loader also
  // auto-migrates the removed 0.1 settings.yaml sections into the profile.)
  ctx.inject(['settings'], (sctx: Context) => {
    settingsService = sctx.settings
    settingsFailure = undefined
  })
  ctx.inject(['configEditor'], (cctx: Context) => {
    configEditorService = cctx.configEditor
  })

  /**
   * Locate our own profile entry id. Lazy + cached: at apply time our fiber
   * may not be settled yet, so the config editor may not list us yet; HTTP
   * requests arrive after startup. Primary: fiber identity; fallback: entry
   * ids derived from our plugin/package names.
   */
  const resolveEntryId = (): string | undefined => {
    if (entryId !== undefined) return entryId
    const editor = configEditorService
    if (editor === undefined) return undefined
    const candidates = editor.entries()
    const own = candidates.find((entry) => entry.fiber === ctx.fiber)
      ?? candidates.find((entry) => {
        const id = entry.options.id
        return typeof id === 'string' && (id === NS || id.includes(NS) || id.includes('dsh-agent-instructions-editor'))
      })
    if (own !== undefined) entryId = own.options.id
    return entryId
  }

  const ownDescriptor = (): SettingsDescriptor | undefined => {
    const svc = settingsService
    const id = resolveEntryId()
    if (svc === undefined || id === undefined) return undefined
    return svc.describe().find((candidate) => candidate.ns === id)
  }

  // Auto-discovered projects, best effort: the durable workspace registry
  // first, then the most recent distinct session cwds that the registry
  // does not already cover. Slot assignment (instead of closure wrapping)
  // ensures service fiber restarts replace the reference cleanly with no leak.
  ctx.inject(['workspaceRegistry'], (wctx: Context) => {
    const current = wctx.workspaceRegistry as unknown as WorkspaceRegistryLike
    activeWorkspaceRegistry = current
    wctx.effect(() => () => {
      if (activeWorkspaceRegistry === current) activeWorkspaceRegistry = undefined
    }, 'agent-instructions-editor: registry source lifetime')
  })
  ctx.inject(['sessionQuery'], (qctx: Context) => {
    const current = qctx.sessionQuery as unknown as { listSessions: () => Promise<unknown> }
    activeSessionQuery = current
    qctx.effect(() => () => {
      if (activeSessionQuery === current) activeSessionQuery = undefined
    }, 'agent-instructions-editor: session-query source lifetime')
  })

  const manualProjects = (): Record<string, string> => {
    const descriptor = ownDescriptor()
    const section = (descriptor?.user ?? descriptor?.value) as Record<string, unknown> | undefined
    const raw = section?.manualProjects
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    const out: Record<string, string> = {}
    for (const [id, dir] of Object.entries(raw as Record<string, unknown>)) {
      if (PROJECT_ID.test(id) && typeof dir === 'string' && dir !== '') out[id] = dir
    }
    return out
  }

  const currentRevision = (): number | undefined => ownDescriptor()?.revision

  const registeredProjects = async (): Promise<ProjectEntry[]> => {
    const entries: ProjectEntry[] = []
    for (const { dir, label } of await recentSessionWorkspaces()) {
      if (typeof dir !== 'string' || dir === '') continue
      entries.push({ id: `session:${dir}`, dir, realpath: null, label: label ?? labelFor(dir), source: 'session' })
    }
    for (const [id, dir] of Object.entries(manualProjects())) {
      entries.push({ id: `manual:${id}`, dir, realpath: null, label: labelFor(dir), source: 'manual' })
    }
    // Authoritative dedup by canonical path: realpath collapses drive-letter
    // case, 8.3 short names, separator drift, and any double-wrapped source.
    // Manual wins so its remove control survives; missing dirs pass through
    // keyed by their resolved raw path.
    const byKey = new Map<string, ProjectEntry>()
    for (const entry of entries) {
      const real = await safeRealpath(entry.dir)
      if (real === null) {
        const key = `missing:${dirKey(entry.dir)}`
        if (!byKey.has(key)) byKey.set(key, entry)
        continue
      }
      entry.realpath = real
      const key = dirKey(real)
      const existing = byKey.get(key)
      if (existing === undefined || (existing.source !== 'manual' && entry.source === 'manual')) byKey.set(key, entry)
    }
    return [...byKey.values()]
  }

  /** Global chain facts + project registry with realpaths resolved lazily. */
  const projectsView = async () => {
    const globalChain = await buildGlobalChain()
    const entries: (ProjectEntry & { missing?: boolean })[] = []
    for (const entry of await registeredProjects()) {
      entries.push({ ...entry, ...(entry.realpath === null ? { missing: true } : {}) })
    }
    const primary = globalChain.files.find((file) => file.root === 'dsh') ?? globalChain.files[0]
    const { root: _root, ...primaryFacts } = primary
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
      projects: entries,
    }
  }

  /**
   * Every directory the editor may touch: for each registered workspace, the
   * loader's own root→workspace chain, realpathed. Returns the owning project
   * root too, because the loader renders display paths relative to it.
   */
  const editableChainDirs = async (): Promise<{ dirs: Set<string>; rootsByDir: Map<string, string> }> => {
    const dirs = new Set<string>()
    const rootsByDir = new Map<string, string>()
    for (const entry of await registeredProjects()) {
      const realWorkspace = entry.realpath ?? await safeRealpath(entry.dir)
      if (realWorkspace === null) continue
      const root = await findProjectRoot(realWorkspace)
      for (const dir of ancestorChain(root, realWorkspace)) {
        const real = await safeRealpath(dir)
        if (real === null) continue
        if (!rootsByDir.has(real)) rootsByDir.set(real, root)
        dirs.add(real)
      }
    }
    return { dirs, rootsByDir }
  }

  type Target = { absolutePath: string; displayPath: string }
  type TargetFailure = { error: string; message?: string }

  /** Whitelist + realpath containment — the whole write-path security model. */
  const resolveTarget = async (scope: unknown, dir: unknown, name: unknown, root: unknown): Promise<Target | TargetFailure> => {
    if (typeof name !== 'string' || !EDITABLE_NAMES.includes(name)) return { error: 'invalid-name' }
    if (name.includes('/') || name.includes('\\') || name.includes('..')) return { error: 'invalid-name' }
    if (scope === 'global') {
      // The global scope is exactly one file per root, never any other name,
      // directory or path.
      if (dir !== undefined || name !== USER_GLOBAL_FILE) return { error: 'invalid-target' }
      if (root !== undefined && root !== 'dsh' && root !== 'agents') return { error: 'invalid-target' }
      const resolvedRoot: GlobalRootId = root === undefined ? 'dsh' : root
      const target = resolveGlobalTarget(resolvedRoot)
      return { absolutePath: target.absolutePath, displayPath: target.displayPath }
    }
    if (root !== undefined) return { error: 'invalid-target' }
    if (scope !== 'project' || typeof dir !== 'string' || dir === '') return { error: 'invalid-target' }
    const real = await safeRealpath(dir)
    if (real === null) return { error: 'unknown-project' }
    const { dirs, rootsByDir } = await editableChainDirs()
    const projectRoot = dirs.has(real) ? rootsByDir.get(real) : undefined
    if (projectRoot === undefined) return { error: 'dir-not-editable' }
    return { absolutePath: path.join(real, name), displayPath: path.relative(projectRoot, path.join(real, name)) }
  }

  type FileReadResult = { status: number; payload: Record<string, unknown> }

  const readFile = async (target: Target): Promise<FileReadResult> => {
    const stat = await statFile(target.absolutePath)
    if (stat === 'unavailable') return { status: 503, payload: { ok: false, error: 'stat-failed' } }
    if (stat === 'absent') {
      return { status: 200, payload: { ok: true, exists: false, ...target, content: '', bytes: 0 } }
    }
    if (stat.size > MAX_SOURCE_BYTES) {
      return { status: 400, payload: { ok: false, error: 'file-too-large', message: `文件超过 ${MAX_SOURCE_BYTES} 字节上限（加载器也会跳过它），请在编辑器外处理。` } }
    }
    const read = await readStrictUtf8File(target.absolutePath)
    if (!read.ok) {
      if (read.error === 'not-text') {
        return { status: 400, payload: { ok: false, error: 'not-text', message: '文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。' } }
      }
      return { status: 503, payload: { ok: false, error: 'read-failed' } }
    }
    return { status: 200, payload: { ok: true, exists: true, ...target, content: read.content, bytes: stat.size, mtimeMs: stat.mtimeMs } }
  }

  const atomicWrite = async (targetPath: string, content: string): Promise<{ bytes: number; mtimeMs: number }> => {
    const dir = path.dirname(targetPath)
    await fs.mkdir(dir, { recursive: true })
    // Sweep stale temp files left by crashed runs (older than one minute).
    try {
      const now = Date.now()
      const prefix = `.${path.basename(targetPath)}.tmp-`
      for (const name of await fs.readdir(dir)) {
        if (!name.startsWith(prefix)) continue
        const stalePath = path.join(dir, name)
        const info = await fs.stat(stalePath).catch(() => null)
        if (info !== null && now - info.mtimeMs > 60_000) await fs.rm(stalePath, { force: true }).catch(() => {})
      }
    } catch {
      // best effort — a failed sweep must never block the write
    }
    const tmp = path.join(dir, `.${path.basename(targetPath)}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`)
    try {
      await fs.writeFile(tmp, content, 'utf8')
      try {
        await fs.rename(tmp, targetPath)
      } catch (error) {
        // Windows: a watcher/AV holding the target briefly makes rename EPERM —
        // one retry after a beat before giving up.
        if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
        await new Promise((resolve) => setTimeout(resolve, 50))
        await fs.rename(tmp, targetPath)
      }
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {})
      throw error
    }
    const stat = await statFile(targetPath)
    if (typeof stat !== 'object') throw new Error('写入后校验失败')
    return { bytes: stat.size, mtimeMs: stat.mtimeMs }
  }

  // ── /projects ──────────────────────────────────────────────────────────
  ctx.inject(['webServer'], (wctx: Context) => {
    const web = wctx.webServer

    wctx.effect(() => web.register({
      kind: 'exact',
      path: `${API_BASE}/projects`,
      auth: 'required',
      handler: async (req: IncomingMessage, res: ServerResponse, peer?: AdmittedPeerLike) => {
        if (!guardHost(req, res)) return
        if (!guardOwner(peer, res)) return
        if (req.method === 'GET') {
          if (settingsFailure !== undefined || settingsService === undefined || resolveEntryId() === undefined) {
            sendJson(res, 503, { ok: false, error: 'not-ready', message: settingsFailure ?? '设置服务尚未就绪或未定位到自身 profile 条目。' })
            return
          }
          try {
            sendJson(res, 200, { ok: true, ...(await projectsView()) })
          } catch (error) {
            console.error('[agent-instructions-editor] projects read failed:', error)
            sendJson(res, 500, { ok: false, error: 'projects-failed', message: '读取项目列表失败，请稍后重试。' })
          }
          return
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
          return
        }
        if (!guardWrite(req, res)) return
        const read = await readJsonBody(req)
        if (!read.ok) {
          if (read.error === 'too-large') sendJson(res, 413, { ok: false, error: 'body-too-large' })
          else sendJson(res, 400, { ok: false, error: 'bad-json' })
          return
        }
        const svc = settingsService
        const entryNs = resolveEntryId()
        if (settingsFailure !== undefined || svc === undefined || entryNs === undefined) {
          sendJson(res, 503, { ok: false, error: 'not-ready', message: settingsFailure ?? '设置服务尚未就绪或未定位到自身 profile 条目。' })
          return
        }
        if (!svc.writable) {
          sendJson(res, 403, { ok: false, error: 'readonly' })
          return
        }
        const body = read.body
        const op = body.op
        // CAS is mandatory at the API layer: dsh-settings only enforces the
        // revision fence when expectedRevision is provided, so an absent
        // value would silently bypass optimistic concurrency.
        if (typeof body.expectedRevision !== 'number') {
          sendJson(res, 400, { ok: false, error: 'revision-required' })
          return
        }
        const expectedRevision = body.expectedRevision
        let candidate: Record<string, string>
        try {
          const current = manualProjects()
          if (op === 'add') {
            const dir = typeof body.dir === 'string' ? body.dir.trim() : ''
            if (dir === '' || !path.isAbsolute(dir)) {
              sendJson(res, 400, { ok: false, error: 'invalid-dir', message: '请提供项目的绝对路径。' })
              return
            }
            const real = await safeRealpath(dir)
            if (real === null) {
              sendJson(res, 400, { ok: false, error: 'dir-missing', message: '目录不存在或无法访问。' })
              return
            }
            const stat = await fs.stat(real)
            if (!stat.isDirectory()) {
              sendJson(res, 400, { ok: false, error: 'not-a-directory' })
              return
            }
            if (Object.values(current).some((known) => safeRealpathSync(known) === real)) {
              sendJson(res, 200, { ok: true, ...(await projectsView()) })
              return
            }
            const base = labelFor(real).replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 24) || 'project'
            let id = `${base}-${randomBytes(2).toString('hex')}`
            while (Object.hasOwn(current, id)) id = `${base}-${randomBytes(2).toString('hex')}`
            candidate = { ...current, [id]: real }
          } else if (op === 'remove') {
            const id = typeof body.id === 'string' ? body.id : ''
            if (!PROJECT_ID.test(id) || !Object.hasOwn(current, id)) {
              sendJson(res, 400, { ok: false, error: 'unknown-project' })
              return
            }
            candidate = { ...current }
            delete candidate[id]
          } else {
            sendJson(res, 400, { ok: false, error: 'unknown-op' })
            return
          }
          const saveDescriptor = svc.describe().find((row) => row.ns === entryNs)
          // Project the live (base+user) values so the wholesale replace
          // cannot drop composed fields; only manualProjects changes.
          const liveSection = (saveDescriptor?.value ?? {}) as Record<string, unknown>
          // Wholesale replace (never update): the map must be able to lose keys.
          await svc.replace(entryNs, { ...liveSection, manualProjects: candidate }, expectedRevision)
          sendJson(res, 200, { ok: true, ...(await projectsView()) })
        } catch (error) {
          console.error('[agent-instructions-editor] projects write failed:', error)
          if ((error as { code?: unknown }).code === 'SETTINGS_CONFLICT') {
            sendJson(res, 409, { ok: false, error: 'conflict' })
          } else {
            sendJson(res, 400, { ok: false, error: 'rejected' })
          }
        }
      },
    }), 'agent-instructions-editor: projects route')

    // ── /chain ───────────────────────────────────────────────────────────
    wctx.effect(() => web.register({
      kind: 'exact',
      path: `${API_BASE}/chain`,
      auth: 'required',
      handler: async (req: IncomingMessage, res: ServerResponse, peer?: AdmittedPeerLike) => {
        if (!guardHost(req, res)) return
        if (!guardOwner(peer, res)) return
        if (req.method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
          return
        }
        const query = new URL(req.url ?? '/', 'http://localhost').searchParams
        const dir = query.get('dir') ?? ''
        const real = dir === '' ? null : await safeRealpath(dir)
        if (real === null) {
          sendJson(res, 400, { ok: false, error: 'unknown-project', message: '目录不存在或无法访问。' })
          return
        }
        const { dirs } = await editableChainDirs()
        if (!dirs.has(real)) {
          sendJson(res, 403, { ok: false, error: 'dir-not-editable' })
          return
        }
        const view = await buildChain(real)
        const globalChain = await buildGlobalChain()
        const budget = evaluateDualChainBudget(globalChain.totalBytes, view.totalBytes, DEFAULT_MAX_BYTES)
        sendJson(res, 200, {
          ok: true,
          ...view,
          globals: globalChain.files,
          global: {
            exists: globalChain.files.some((file) => file.exists),
            bytes: globalChain.totalBytes,
            overLimit: globalChain.hasOverLimit,
          },
          // Dual-chain budgets: each chain is measured against its own
          // maxBytes (default 65,536). `totalBytes` remains the combined
          // source-file estimate for compatibility and is not the per-chain
          // comparison value. Over-1 MiB, unreadable and non-text sources are
          // already excluded above.
          userGlobalBytes: budget.userGlobal.bytes,
          userGlobalBudgetBytes: budget.userGlobal.budgetBytes,
          userGlobalOverBudget: budget.userGlobal.overBudget,
          projectBytes: budget.project.bytes,
          projectBudgetBytes: budget.project.budgetBytes,
          projectOverBudget: budget.project.overBudget,
          totalBytes: budget.combinedBytes,
          budgetBytes: DEFAULT_MAX_BYTES,
          combinedBudgetBytes: budget.combinedBudgetBytes,
        })
      },
    }), 'agent-instructions-editor: chain route')

    // ── /file ────────────────────────────────────────────────────────────
    wctx.effect(() => web.register({
      kind: 'exact',
      path: `${API_BASE}/file`,
      auth: 'required',
      handler: async (req: IncomingMessage, res: ServerResponse, peer?: AdmittedPeerLike) => {
        if (!guardHost(req, res)) return
        if (!guardOwner(peer, res)) return
        if (req.method === 'GET') {
          const query = new URL(req.url ?? '/', 'http://localhost').searchParams
          const target = await resolveTarget(query.get('scope') ?? undefined, query.get('dir') ?? undefined, query.get('name'), query.get('root') ?? undefined)
          if ('error' in target) {
            sendJson(res, target.error === 'invalid-name' || target.error === 'invalid-target' ? 400 : 403, { ok: false, error: target.error, message: target.message })
            return
          }
          const result = await readFile(target)
          sendJson(res, result.status, result.payload)
          return
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
          return
        }
        if (!guardWrite(req, res)) return
        const read = await readJsonBody(req)
        if (!read.ok) {
          if (read.error === 'too-large') sendJson(res, 413, { ok: false, error: 'body-too-large' })
          else sendJson(res, 400, { ok: false, error: 'bad-json' })
          return
        }
        const body = read.body
        const content = body.content
        if (typeof content !== 'string') {
          sendJson(res, 400, { ok: false, error: 'content-required' })
          return
        }
        if (Buffer.byteLength(content, 'utf8') > MAX_SOURCE_BYTES) {
          sendJson(res, 413, { ok: false, error: 'file-too-large', message: `内容超过 ${MAX_SOURCE_BYTES} 字节上限。` })
          return
        }
        if (content.includes('\0')) {
          sendJson(res, 400, { ok: false, error: 'not-text', message: '内容包含空字节，无法作为文本指令文件写入。' })
          return
        }
        const target = await resolveTarget(body.scope, body.dir, body.name, body.root)
        if ('error' in target) {
          sendJson(res, target.error === 'invalid-name' || target.error === 'invalid-target' ? 400 : 403, { ok: false, error: target.error, message: target.message })
          return
        }
        // AIE-WRITE-006: the version fence and the write must be one
        // transaction per target. Writes to the same resolved file are
        // serialized through an in-process queue; the mtime fence is
        // re-checked INSIDE the queue, so a second same-version writer now
        // sees the first writer's fresh mtime and gets 409 instead of
        // silently clobbering it. Different targets still run concurrently.
        try {
          // Canonicalize the target directory before building the queue key so
          // directory-symlinked homes (e.g. /tmp -> /private/tmp) and
          // case-variant paths on Windows share one write queue.
          const queueDir = (await safeRealpath(path.dirname(target.absolutePath))) ?? path.dirname(target.absolutePath)
          const queueKey = dirKey(path.join(queueDir, path.basename(target.absolutePath)))
          const written = await enqueueWrite(queueKey, async () => {
            const stat = await statFile(target.absolutePath)
            if (stat === 'unavailable') return { status: 503 as const, payload: { ok: false, error: 'stat-failed' } }
            const expectedMtimeMs = body.expectedMtimeMs
            if (typeof stat === 'object') {
              // Never overwrite an existing over-limit or non-text file: the
              // editor cannot represent its contents, so a blind overwrite
              // would destroy data it never showed the user. Check before the
              // mtime fence so even a matching mtime is refused.
              if (stat.size > MAX_SOURCE_BYTES) {
                return { status: 400 as const, payload: { ok: false, error: 'file-too-large', message: `目标文件超过 ${MAX_SOURCE_BYTES} 字节上限，请在编辑器外处理。` } }
              }
              const existing = await readStrictUtf8File(target.absolutePath)
              if (!existing.ok) {
                if (existing.error === 'not-text') {
                  return { status: 400 as const, payload: { ok: false, error: 'not-text', message: '目标文件包含空字节或无效 UTF-8 编码，编辑器拒绝覆盖以防损坏非文本文件，请在编辑器外处理。' } }
                }
                return { status: 503 as const, payload: { ok: false, error: 'read-failed' } }
              }
              // Existing file: a numeric matching mtime fences concurrent
              // edits; anything else (missing, stale, or a
              // create-over-appearance) is a conflict the client resolves by
              // re-reading.
              if (typeof expectedMtimeMs !== 'number' || Math.abs(stat.mtimeMs - expectedMtimeMs) > 1) {
                return { status: 409 as const, payload: { ok: false, error: 'conflict', exists: true, bytes: stat.size, mtimeMs: stat.mtimeMs } }
              }
            } else if (expectedMtimeMs !== null && expectedMtimeMs !== undefined) {
              return { status: 409 as const, payload: { ok: false, error: 'conflict', exists: false } }
            }
            const written = await atomicWrite(target.absolutePath, content)
            return { status: 200 as const, payload: { ok: true as const, ...target, ...written } }
          })
          sendJson(res, written.status, written.payload)
        } catch (error) {
          console.error('[agent-instructions-editor] file write failed:', error)
          sendJson(res, 500, { ok: false, error: 'write-failed' })
        }
      },
    }), 'agent-instructions-editor: file route')
  })
}

/** Best-effort synchronous realpath for duplicate detection; falls back to the raw path. */
function safeRealpathSync(target: string): string {
  try {
    return realpathSync(target)
  } catch {
    return target
  }
}
