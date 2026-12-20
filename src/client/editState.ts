/**
 * Pure state transitions shared by the global and project editors, extracted
 * so the risky save/reload merges have runnable regression coverage without
 * a DOM test harness (AIE-UI-001 / AIE-UI-002).
 */

/** Text-bearing fields of an editor state (global or per-file editing). */
export interface EditorTextState {
  exists: boolean
  content: string
  draft: string
  mtimeMs: number | null
  conflict: boolean
}

/** What a successful write reports back (subset the merges consume). */
export interface SaveSuccess {
  ok: true
  mtimeMs: number
  bytes?: number
}

/**
 * AIE-UI-001: a successful save commits **only the exact snapshot that was
 * sent to the server**. Any draft the user typed while the request was in
 * flight stays untouched in `draft`, so the editor remains dirty and the
 * next save writes it — the page must never report more as persisted than
 * what actually hit the disk.
 */
export function mergeSaveSuccess<T extends EditorTextState>(
  previous: T,
  snapshot: string,
  result: SaveSuccess,
): T {
  return {
    ...previous,
    content: snapshot,
    mtimeMs: result.mtimeMs,
    exists: true,
    conflict: false,
  }
}

/** What a fresh read reports back (subset the merges consume). */
export interface FreshContent {
  exists: boolean
  content: string
  mtimeMs?: number
}

/** Identity of the file an editor session is bound to. */
export interface EditorTarget {
  /** User-global root for global targets (`'dsh'` | `'agents'`); unset for project files. */
  root?: 'dsh' | 'agents'
  dir?: string
  name: string
}

function sameTarget(a: EditorTarget, b: EditorTarget): boolean {
  return a.root === b.root && a.dir === b.dir && a.name === b.name
}

/**
 * AIE-UI-002: a finished read (initial open, conflict reload) may only be
 * applied to the editor session that requested it. `requested` is the
 * target captured when the request was issued, `current` the target of the
 * state about to be patched; on any mismatch the merge is refused (`null`)
 * and the caller keeps the current state — a late response must never move
 * another file's content or mtime into this editor.
 */
export function mergeFreshContent<T extends EditorTextState>(
  previous: T,
  requested: EditorTarget,
  current: EditorTarget,
  fresh: FreshContent,
): T | null {
  if (!sameTarget(requested, current)) return null
  return {
    ...previous,
    exists: fresh.exists,
    content: fresh.content,
    draft: fresh.content,
    mtimeMs: fresh.exists && fresh.mtimeMs !== undefined ? fresh.mtimeMs : null,
    conflict: false,
  }
}

/**
 * AIE-BUDGET-003: the global editor has states beyond "loaded ok" — a read
 * can fail (host down, permissions) or refuse an over-1 MiB file (the host
 * returns error code `file-too-large`, and the loader would skip that file
 * anyway). The over-limit fact must not depend on successfully reading the
 * body, so it gets its own state.
 */
export type GlobalReadState = 'ok' | 'too-large' | 'not-text' | 'failed'

export function classifyGlobalRead(code: string | undefined): GlobalReadState {
  if (code === 'file-too-large') return 'too-large'
  if (code === 'not-text') return 'not-text'
  return 'failed'
}

/**
 * Outcome of parsing an API response body without assuming JSON. Plain-text
 * auth rejections from the host (401/403/503) and HTML error pages must never
 * surface as `SyntaxError`; they map to readable messages instead.
 */
export interface ApiResponseParse {
  /** Parsed JSON object body, or null when the body was empty / non-JSON / not an object. */
  body: Record<string, unknown> | null
  /** True only when the HTTP response was ok and the body was a JSON object with `ok: true`. */
  ok: boolean
  /** API error code from a JSON error body, when present. */
  errorCode?: string
  /** Human-readable error message when `!ok`. */
  errorMessage?: string
}

const HTTP_AUTH_ERROR_TEXT: Record<number, string> = {
  401: '认证失败或会话已失效（HTTP 401），请刷新页面后重试。',
  403: '访问被宿主拒绝（HTTP 403），请检查当前权限或同源设置。',
  503: '宿主认证或插件服务暂不可用（HTTP 503），请稍后重试。',
}

const MAX_SNIPPET_CHARS = 160

/**
 * Parse a response body defensively. Valid JSON objects keep the existing
 * `{ ok, error, message }` semantics; empty or non-JSON bodies (plain-text
 * 401/403/503 auth rejections, HTML error pages) map to readable messages.
 */
export function parseApiResponse(
  status: number,
  ok: boolean,
  rawText: string,
  fallback: string,
  errorTextMap: Record<string, string>,
): ApiResponseParse {
  let body: Record<string, unknown> | null = null
  if (rawText.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(rawText)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>
      }
    } catch {
      body = null
    }
  }

  if (ok && body !== null && body.ok === true) {
    return { body, ok: true }
  }

  const errorCode = typeof body?.error === 'string' ? body.error : undefined
  const explicitMessage = typeof body?.message === 'string' && body.message !== '' ? body.message : undefined

  let errorMessage: string
  if (body !== null) {
    errorMessage = explicitMessage
      ?? (errorCode !== undefined && errorTextMap[errorCode] !== undefined ? errorTextMap[errorCode] : fallback)
  } else if (ok) {
    // HTTP success but the body was not a JSON object envelope.
    errorMessage = fallback
  } else {
    const authMessage = HTTP_AUTH_ERROR_TEXT[status]
    if (authMessage !== undefined) {
      errorMessage = authMessage
    } else {
      const snippet = rawText.trim().slice(0, MAX_SNIPPET_CHARS)
      errorMessage = snippet !== '' ? snippet : `${fallback}（HTTP ${status}）`
    }
  }
  return { body, ok: false, errorCode, errorMessage }
}

/**
 * Monotonic-request discipline shared by every async view (editing session,
 * chain/budget view): a response may only land while it is still the newest
 * request issued for its slot. `latestIssued` is the counter's current
 * value at completion time; `thisRequest` is the generation the response
 * belongs to.
 */
export function responseIsCurrent(latestIssued: number, thisRequest: number): boolean {
  return thisRequest === latestIssued
}

/**
 * AIE-BUDGET-003 r4: the full landing predicate for a chain response. A
 * read may only update the budget bar when ALL of these hold:
 * - the component is still mounted (`alive`),
 * - no newer chain request was issued since (`requestIsNewest`) — this
 *   alone is NOT enough: a stale async callback (e.g. a project-file save
 *   completing after the user switched projects) can ISSUE the newest
 *   request for an old directory,
 * - the section is still open (`open`) — a collapsed section has no live
 *   chain view,
 * - the response is for the project the user is still looking at
 *   (`selectedDir === requestedDir`).
 */
export interface ChainLandingContext {
  alive: boolean
  requestIsNewest: boolean
  open: boolean
  selectedDir: string | null
  requestedDir: string
}

export function chainResultMayLand(ctx: ChainLandingContext): boolean {
  return ctx.alive && ctx.requestIsNewest && ctx.open && ctx.selectedDir === ctx.requestedDir
}

/**
 * Landing predicate for `/projects` responses: a response may update the
 * project/global summary only while the component is still mounted and it is
 * still the newest `/projects` request. A stale response resolving after a
 * newer read — or after a mutation response landed — must not roll back
 * fresher global budget and dedup facts.
 */
export interface ProjectsLandingContext {
  alive: boolean
  requestIsNewest: boolean
}

export function projectsResultMayLand(ctx: ProjectsLandingContext): boolean {
  return ctx.alive && ctx.requestIsNewest
}
