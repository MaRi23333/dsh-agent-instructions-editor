/**
 * dsh-agent-instructions-editor — browser half.
 *
 * A Settings section ("个性化指令") that edits the harness workspace
 * instruction files through the plugin's own host routes
 * (`/agent-instructions/api/*`). The standard `api.settings.*` wire face
 * cannot serve a third-party namespace in this harness build (the gateway
 * only exposes its own allowlist), so the editor talks to the host directly,
 * exactly like dsh-subagent-library and dsh-plugin-fish-tts do.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { InstructionsSection, type InstructionsSectionInjected } from './InstructionsSection.tsx'
import { registerSettingsNavIcon } from './nav-icon.ts'
import { en, zh } from './locales.ts'
import { parseApiResponse } from './editState.ts'

const NS = 'agent-instructions-editor'
const API_BASE = '/agent-instructions/api'

// ── wire types ─────────────────────────────────────────────────────────────

export type GlobalRootId = 'dsh' | 'agents'

export interface GlobalFileFacts {
  absolutePath: string
  displayPath: string
  exists: boolean
  bytes?: number
  mtimeMs?: number
  dedupWith?: string
  overLimit?: boolean
  readFailed?: boolean
  notText?: boolean
}

export interface GlobalFileSlotView extends GlobalFileFacts {
  root: GlobalRootId
}

export interface ProjectEntryView {
  id: string
  dir: string
  realpath: string | null
  label: string
  source: 'manual' | 'session'
  missing?: boolean
}

export interface ProjectsView {
  writable: boolean
  revision?: number
  home: string
  agentsHome: string
  budgetBytes: number
  global: GlobalFileFacts
  globals: GlobalFileSlotView[]
  userGlobalBytes: number
  userGlobalBudgetBytes: number
  userGlobalOverBudget: boolean
  projects: ProjectEntryView[]
}

export interface FileSlotView {
  name: string
  kind: 'base' | 'overlay'
  absolutePath: string
  displayPath: string
  exists: boolean
  bytes?: number
  mtimeMs?: number
  dedupWith?: string
  overLimit?: boolean
  readFailed?: boolean
  notText?: boolean
}

export interface ChainDirView {
  absolutePath: string
  displayPath: string
  isRoot: boolean
  slots: FileSlotView[]
}

export interface ChainView {
  root: string
  workspaceDir: string
  dirs: ChainDirView[]
  totalBytes: number
  budgetBytes: number
  globals: GlobalFileSlotView[]
  global: { exists: boolean; bytes: number; overLimit?: boolean }
  userGlobalBytes: number
  userGlobalBudgetBytes: number
  userGlobalOverBudget: boolean
  projectBytes: number
  projectBudgetBytes: number
  projectOverBudget: boolean
  combinedBudgetBytes: number
}

export interface FileView {
  exists: boolean
  displayPath: string
  absolutePath?: string
  content: string
  bytes: number
  mtimeMs?: number
}

export type ProjectsWrite =
  | { op: 'add'; dir: string }
  | { op: 'remove'; id: string }

export type ProjectsWriteResult =
  | { ok: true; view: ProjectsView }
  | { ok: false; conflict?: boolean; message?: string }

export type FileWriteResult =
  | { ok: true; bytes: number; mtimeMs: number }
  | { ok: false; conflict?: boolean; exists?: boolean; message?: string }

// ── error mapping ──────────────────────────────────────────────────────────

const ERROR_TEXT: Record<string, string> = {
  'not-ready': '插件服务尚未就绪，请稍后重试。',
  'readonly': '设置当前为只读，无法写入。',
  'content-type-json-required': '请求被拒绝：写入只接受 JSON。',
  'cross-origin-forbidden': '请求被拒绝：跨源写入。',
  'host-not-allowed': '请求被拒绝：目标主机不是本机回环地址。',
  'owner-required': '请求被拒绝：只有宿主所有者会话可以访问个性化指令。',
  'body-too-large': '请求体超过上限。',
  'bad-json': '请求体不是合法 JSON。',
  'invalid-name': '非法的文件名。',
  'invalid-target': '非法的目标。',
  'invalid-dir': '请提供项目的绝对路径。',
  'dir-missing': '目录不存在或无法访问。',
  'not-a-directory': '该路径不是目录。',
  'unknown-project': '未知项目。',
  'dir-not-editable': '该目录不在可编辑范围内。',
  'file-too-large': '文件超过 1 MiB 上限（加载器同样会跳过它）。',
  'not-text': '文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。',
  'revision-required': '缺少版本号，请刷新后重试。',
  'unknown-op': '未知操作。',
}

// ── fetch wrappers ─────────────────────────────────────────────────────────

async function readProjects(): Promise<ProjectsView> {
  const response = await fetch(`${API_BASE}/projects`, { cache: 'no-store' })
  const raw = await response.text()
  const parsed = parseApiResponse(response.status, response.ok, raw, '项目列表不可用（插件未加载？）', ERROR_TEXT)
  if (!parsed.ok || parsed.body === null) throw new Error(parsed.errorMessage ?? '项目列表不可用（插件未加载？）')
  return parsed.body as unknown as ProjectsView
}

async function writeProjects(write: ProjectsWrite, expectedRevision?: number): Promise<ProjectsWriteResult> {
  try {
    const response = await fetch(`${API_BASE}/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...write, expectedRevision }),
      cache: 'no-store',
    })
    const raw = await response.text()
    const parsed = parseApiResponse(response.status, response.ok, raw, '操作失败', ERROR_TEXT)
    if (response.status === 409) return { ok: false, conflict: true }
    if (!parsed.ok || parsed.body === null) {
      return { ok: false, message: parsed.errorMessage ?? '操作失败' }
    }
    return { ok: true, view: parsed.body as unknown as ProjectsView }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

async function readChain(dir: string): Promise<ChainView> {
  const response = await fetch(`${API_BASE}/chain?dir=${encodeURIComponent(dir)}`, { cache: 'no-store' })
  const raw = await response.text()
  const parsed = parseApiResponse(response.status, response.ok, raw, '项目链不可用', ERROR_TEXT)
  if (!parsed.ok || parsed.body === null) throw new Error(parsed.errorMessage ?? '项目链不可用')
  return parsed.body as unknown as ChainView
}

/** Fetch error carrying the API error code so callers can branch on it
 * (e.g. the global editor's file-too-large / not-text states) instead of
 * parsing text. */
class ApiError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

async function readFile(scope: 'global' | 'project', dir: string | undefined, name: string, root?: GlobalRootId): Promise<FileView> {
  const params = new URLSearchParams({
    scope,
    ...(dir !== undefined ? { dir } : {}),
    ...(root !== undefined ? { root } : {}),
    name,
  })
  const response = await fetch(`${API_BASE}/file?${params.toString()}`, { cache: 'no-store' })
  const raw = await response.text()
  const parsed = parseApiResponse(response.status, response.ok, raw, '文件不可读', ERROR_TEXT)
  if (!parsed.ok || parsed.body === null) {
    throw new ApiError(parsed.errorCode ?? 'unknown', response.status, parsed.errorMessage ?? '文件不可读')
  }
  return parsed.body as unknown as FileView
}

async function writeFile(
  write: {
    scope: 'global' | 'project'
    root?: GlobalRootId
    dir?: string
    name: string
    content: string
    expectedMtimeMs?: number | null
  },
): Promise<FileWriteResult> {
  try {
    const response = await fetch(`${API_BASE}/file`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(write),
      cache: 'no-store',
    })
    const raw = await response.text()
    const parsed = parseApiResponse(response.status, response.ok, raw, '保存失败', ERROR_TEXT)
    if (response.status === 409) {
      const exists = parsed.body?.exists
      return { ok: false, conflict: true, exists: typeof exists === 'boolean' ? exists : undefined }
    }
    if (!parsed.ok || parsed.body === null) {
      return { ok: false, message: parsed.errorMessage ?? '保存失败' }
    }
    const payload = parsed.body as unknown as { bytes: number; mtimeMs: number }
    return { ok: true, bytes: payload.bytes, mtimeMs: payload.mtimeMs }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

// ── slot registration ──────────────────────────────────────────────────────

export const inject = ['slots', 'locale', 'remote']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'agent-instructions-editor: dictionaries')

  // Pushed invalidation: the manual project registry lives in the settings
  // document, so any committed change re-reads it (multi-window sync).
  const listeners = new Set<() => void>()
  const subscribeRefresh = (fn: () => void): (() => void) => {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }
  const refresh = (): void => {
    for (const fn of listeners) {
      try {
        fn()
      } catch {
        // one stale subscriber must not break the others
      }
    }
  }
  ctx.effect(() => ctx.remote.$on('settings/document-updated', (ns: string) => {
    // 0.2: the payload is the profile entry id (not the plugin namespace) —
    // match loosely; a spurious refresh is one cheap no-store GET.
    if (typeof ns === 'string' && (ns === NS || ns.includes('agent-instructions-editor'))) refresh()
  }), 'agent-instructions-editor: settings invalidation')

  // Native directory chooser served by the host's directory-picker service.
  // Unsupported backends refuse the verb — degrade to manual paste in the UI.
  const pickDirectory = async (): Promise<string | null> => {
    try {
      const result = await ctx.remote.directoryPicker.pick()
      return result.ok ? result.value : null
    } catch {
      return null
    }
  }

  registerSettingsNavIcon(ctx)

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: NS,
    order: 42,
    label: () => '个性化指令',
    inject: (): InstructionsSectionInjected => ({ readProjects, writeProjects, readChain, readFile, writeFile, pickDirectory, subscribeRefresh }),
  }, InstructionsSection))
}
