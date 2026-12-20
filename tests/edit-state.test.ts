/**
 * Regression tests for the editor-state contracts behind AIE-UI-001 and
 * AIE-UI-002 (pure transitions from src/client/editState.ts — the React
 * component delegates every risky merge to these, so pinning them here pins
 * the client behavior without a DOM harness).
 * Run: pnpm test  (tsx --test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chainResultMayLand, classifyGlobalRead, mergeFreshContent, mergeSaveSuccess, parseApiResponse, projectsResultMayLand, responseIsCurrent } from '../src/client/editState.ts'
import type { EditorTextState } from '../src/client/editState.ts'

function editorState(overrides: Partial<EditorTextState> = {}): EditorTextState {
  return {
    exists: true,
    content: 'A0',
    draft: 'A0',
    mtimeMs: 100,
    conflict: false,
    ...overrides,
  }
}

// ── AIE-UI-001: a save commits only the exact snapshot it sent ─────────────

test('mergeSaveSuccess commits the snapshot, not the in-flight draft', () => {
  // draft A was saved; while the request was in flight the user typed B.
  const state = editorState({ content: 'A0', draft: 'B' })
  const next = mergeSaveSuccess(state, 'A', { ok: true, mtimeMs: 200, bytes: 1 })
  assert.equal(next.content, 'A', 'content must reflect what actually hit the disk')
  assert.equal(next.draft, 'B', 'the newer draft stays in the editor')
  assert.notEqual(next.draft, next.content, 'the editor stays dirty so B can be saved')
})

test('mergeSaveSuccess refreshes disk facts and clears the conflict banner', () => {
  const state = editorState({ conflict: true, exists: false, mtimeMs: null })
  const next = mergeSaveSuccess(state, 'A', { ok: true, mtimeMs: 200 })
  assert.equal(next.conflict, false)
  assert.equal(next.exists, true)
  assert.equal(next.mtimeMs, 200)
})

test('mergeSaveSuccess keeps untouched drafts clean', () => {
  const state = editorState({ content: 'A0', draft: 'A0' })
  const next = mergeSaveSuccess(state, 'A0', { ok: true, mtimeMs: 200 })
  assert.equal(next.draft, next.content, 'no phantom dirty state')
})

// ── AIE-UI-002: a read only applies to the editor session that asked ───────

test('mergeFreshContent applies a matching-target reload', () => {
  const state = editorState({ draft: 'local mess', conflict: true })
  const next = mergeFreshContent(
    state,
    { dir: '/p/a', name: 'AGENTS.md' },
    { dir: '/p/a', name: 'AGENTS.md' },
    { exists: true, content: 'disk', mtimeMs: 300 },
  )
  assert.notEqual(next, null)
  assert.equal(next.content, 'disk')
  assert.equal(next.draft, 'disk')
  assert.equal(next.mtimeMs, 300)
  assert.equal(next.conflict, false)
})

test('mergeFreshContent refuses a late response bound for another file', () => {
  // A's reload resolved after the editor had already moved to B: A's
  // content/mtime must never land in B's editor.
  const stateB = editorState({ content: 'B-disk', draft: 'B-draft', mtimeMs: 9 })
  const refused = mergeFreshContent(
    stateB,
    { dir: '/p/a', name: 'AGENTS.md' },
    { dir: '/p/b', name: 'AGENTS.md' },
    { exists: true, content: 'A-disk', mtimeMs: 300 },
  )
  assert.equal(refused, null, 'identity mismatch → caller keeps the current state')
})

test('mergeFreshContent refuses when name matches but dir differs', () => {
  const state = editorState()
  const refused = mergeFreshContent(
    state,
    { dir: '/p/a', name: 'AGENTS.md' },
    { dir: '/p/other', name: 'AGENTS.md' },
    { exists: true, content: 'x', mtimeMs: 1 },
  )
  assert.equal(refused, null)
})

test('mergeFreshContent handles reload of a now-absent file', () => {
  const state = editorState()
  const next = mergeFreshContent(
    state,
    { dir: '/p/a', name: 'AGENTS.md' },
    { dir: '/p/a', name: 'AGENTS.md' },
    { exists: false, content: '' },
  )
  assert.notEqual(next, null)
  assert.equal(next.exists, false)
  assert.equal(next.mtimeMs, null)
  assert.equal(next.content, '')
})

// ── AIE-BUDGET-003: global read states and budget-refresh wiring ───────────

test('classifyGlobalRead maps file-too-large and not-text distinctly from other failures', () => {
  assert.equal(classifyGlobalRead('file-too-large'), 'too-large')
  assert.equal(classifyGlobalRead('not-text'), 'not-text')
  assert.equal(classifyGlobalRead('stat-failed'), 'failed')
  assert.equal(classifyGlobalRead('read-failed'), 'failed')
  assert.equal(classifyGlobalRead(undefined), 'failed')
  assert.equal(classifyGlobalRead('unknown'), 'failed')
})

test('mergeFreshContent respects global root identity', () => {
  const state = editorState({ content: 'dsh-disk', draft: 'dsh-draft', mtimeMs: 10 })
  // An agents response must never land on the dsh editor.
  const refusedAgentsOntoDsh = mergeFreshContent(
    state,
    { root: 'agents', name: 'AGENTS.md' },
    { root: 'dsh', name: 'AGENTS.md' },
    { exists: true, content: 'agents-disk', mtimeMs: 300 },
  )
  assert.equal(refusedAgentsOntoDsh, null)
  // A dsh response must never land on the agents editor either.
  const refusedDshOntoAgents = mergeFreshContent(
    state,
    { root: 'dsh', name: 'AGENTS.md' },
    { root: 'agents', name: 'AGENTS.md' },
    { exists: true, content: 'dsh-disk', mtimeMs: 300 },
  )
  assert.equal(refusedDshOntoAgents, null)
  // Same root applies normally.
  const applied = mergeFreshContent(
    state,
    { root: 'agents', name: 'AGENTS.md' },
    { root: 'agents', name: 'AGENTS.md' },
    { exists: true, content: 'agents-fresh', mtimeMs: 400 },
  )
  assert.notEqual(applied, null)
  assert.equal(applied?.content, 'agents-fresh')
  assert.equal(applied?.draft, 'agents-fresh')
  assert.equal(applied?.mtimeMs, 400)
  // Project targets (no root) still mismatch a rooted global target.
  assert.equal(mergeFreshContent(
    state,
    { root: 'dsh', name: 'AGENTS.md' },
    { name: 'AGENTS.md' },
    { exists: true, content: 'x', mtimeMs: 1 },
  ), null)
})

// ── safe API response parsing (plain-text auth rejections never throw) ─────

const API_ERRORS: Record<string, string> = {
  'file-too-large': '文件超过 1 MiB 上限（加载器同样会跳过它）。',
  'not-text': '文件包含空字节或无效 UTF-8 编码（加载器会跳过它），请在编辑器外处理。',
  'read-failed': '读取失败',
}

test('parseApiResponse: plain-text 401/403/503 auth rejections map to readable Chinese messages', () => {
  const unauthorized = parseApiResponse(401, false, 'Unauthorized', '文件不可读', API_ERRORS)
  assert.equal(unauthorized.ok, false)
  assert.equal(unauthorized.errorMessage, '认证失败或会话已失效（HTTP 401），请刷新页面后重试。')

  const forbidden = parseApiResponse(403, false, 'Forbidden\n', '文件不可读', API_ERRORS)
  assert.equal(forbidden.ok, false)
  assert.equal(forbidden.errorMessage, '访问被宿主拒绝（HTTP 403），请检查当前权限或同源设置。')

  const unavailable = parseApiResponse(503, false, 'Service Unavailable', '文件不可读', API_ERRORS)
  assert.equal(unavailable.ok, false)
  assert.equal(unavailable.errorMessage, '宿主认证或插件服务暂不可用（HTTP 503），请稍后重试。')

  // Empty bodies use the same status-based mapping.
  assert.equal(
    parseApiResponse(401, false, '', '文件不可读', API_ERRORS).errorMessage,
    '认证失败或会话已失效（HTTP 401），请刷新页面后重试。',
  )
  // HTML error pages never throw SyntaxError.
  const html = parseApiResponse(403, false, '<html><body>Forbidden</body></html>', '文件不可读', API_ERRORS)
  assert.equal(html.ok, false)
  assert.equal(html.errorMessage, '访问被宿主拒绝（HTTP 403），请检查当前权限或同源设置。')
})

test('parseApiResponse: other non-ok statuses return a trimmed snippet or fallback with HTTP status', () => {
  const snippet = parseApiResponse(502, false, '<html>\n  Bad Gateway  \n</html>', '文件不可读', API_ERRORS)
  assert.equal(snippet.ok, false)
  assert.equal(snippet.errorMessage, '<html>\n  Bad Gateway  \n</html>')

  const longRaw = 'x'.repeat(500)
  const truncated = parseApiResponse(500, false, longRaw, '文件不可读', API_ERRORS)
  assert.equal(truncated.ok, false)
  assert.equal(truncated.errorMessage?.length, 160)

  const empty = parseApiResponse(500, false, '   ', '保存失败', API_ERRORS)
  assert.equal(empty.ok, false)
  assert.equal(empty.errorMessage, '保存失败（HTTP 500）')
})

test('parseApiResponse: valid JSON objects keep the existing ok/error/message semantics', () => {
  const success = parseApiResponse(200, true, JSON.stringify({ ok: true, content: 'hi' }), '项目列表不可用', API_ERRORS)
  assert.equal(success.ok, true)
  assert.deepEqual(success.body, { ok: true, content: 'hi' })

  const withMessage = parseApiResponse(400, false, JSON.stringify({ ok: false, error: 'file-too-large', message: '自定义提示' }), '文件不可读', API_ERRORS)
  assert.equal(withMessage.ok, false)
  assert.equal(withMessage.errorCode, 'file-too-large')
  assert.equal(withMessage.errorMessage, '自定义提示')

  const mapped = parseApiResponse(400, false, JSON.stringify({ ok: false, error: 'not-text' }), '文件不可读', API_ERRORS)
  assert.equal(mapped.ok, false)
  assert.equal(mapped.errorCode, 'not-text')
  assert.equal(mapped.errorMessage, API_ERRORS['not-text'])

  const unknownCode = parseApiResponse(400, false, JSON.stringify({ ok: false, error: 'something-else' }), '文件不可读', API_ERRORS)
  assert.equal(unknownCode.ok, false)
  assert.equal(unknownCode.errorMessage, '文件不可读')
})

test('parseApiResponse: malformed JSON, non-object JSON and ok-without-envelope are handled safely', () => {
  const malformed = parseApiResponse(400, false, '{"ok":', '保存失败', API_ERRORS)
  assert.equal(malformed.ok, false)
  assert.equal(malformed.body, null)
  assert.equal(malformed.errorMessage, '{"ok":')

  const arrayBody = parseApiResponse(200, true, '[1,2,3]', '项目列表不可用', API_ERRORS)
  assert.equal(arrayBody.ok, false)
  assert.equal(arrayBody.body, null)
  assert.equal(arrayBody.errorMessage, '项目列表不可用')

  const plainOk = parseApiResponse(200, true, 'OK', '项目列表不可用', API_ERRORS)
  assert.equal(plainOk.ok, false)
  assert.equal(plainOk.errorMessage, '项目列表不可用')

  const jsonWithoutOk = parseApiResponse(200, true, JSON.stringify({ ok: false, error: 'read-failed' }), '文件不可读', API_ERRORS)
  assert.equal(jsonWithoutOk.ok, false)
  assert.equal(jsonWithoutOk.errorCode, 'read-failed')
  assert.equal(jsonWithoutOk.errorMessage, '读取失败')

  const nonObjectPrimitive = parseApiResponse(200, true, '42', '文件不可读', API_ERRORS)
  assert.equal(nonObjectPrimitive.ok, false)
  assert.equal(nonObjectPrimitive.errorMessage, '文件不可读')
})

// ── AIE-BUDGET-003 r3: chain responses land only while newest ──────────────

test('responseIsCurrent: newest request lands (A save→B switch→save completes)', () => {
  // refreshBudget issued for A (request 1); the user switched to B and the
  // selection effect issued request 2; A's save completion must not land.
  const generationAtSaveIssue = 1
  const generationAfterSwitch = 2
  assert.equal(responseIsCurrent(generationAfterSwitch, generationAtSaveIssue), false)
})

test('responseIsCurrent: A slow / B fast — the late A chain read is dropped', () => {
  const generationAtAIssue = 1
  const generationAfterBIssue = 2
  assert.equal(responseIsCurrent(generationAfterBIssue, generationAtAIssue), false)
  assert.equal(responseIsCurrent(generationAfterBIssue, generationAfterBIssue), true)
})

test('responseIsCurrent: a response arriving after the view was cleared is stale', () => {
  // Collapsing the section bumps the generation while clearing the view, so
  // the late response cannot repopulate it.
  const generationAtIssue = 3
  const generationAfterClear = 4
  assert.equal(responseIsCurrent(generationAfterClear, generationAtIssue), false)
})

// ── AIE-BUDGET-003 r4: the FULL chain landing predicate ────────────────────
// Generation equality alone cannot stop a stale async callback (a
// project-file save completing after a project switch) that ISSUES the
// newest request for an old directory — target, open state and generation
// must all be checked at landing time.

test('chainResultMayLand: happy path — alive, newest, open, matching dir', () => {
  assert.equal(chainResultMayLand({
    alive: true, requestIsNewest: true, open: true, selectedDir: '/w/a', requestedDir: '/w/a',
  }), true)
})

test('chainResultMayLand: the r4 hole — newest generation for a stale dir is refused', () => {
  // A file save completed after the user switched to B; its callback issued
  // a fresh (newest) loadChain for A. Generation says "current", the
  // selection says the user is looking at B — the A view must not land.
  assert.equal(chainResultMayLand({
    alive: true, requestIsNewest: true, open: true, selectedDir: '/w/b', requestedDir: '/w/a',
  }), false)
})

test('chainResultMayLand: save completed after the section was collapsed', () => {
  assert.equal(chainResultMayLand({
    alive: true, requestIsNewest: true, open: false, selectedDir: '/w/a', requestedDir: '/w/a',
  }), false)
})

test('chainResultMayLand: a superseded request is refused even for the right dir', () => {
  assert.equal(chainResultMayLand({
    alive: true, requestIsNewest: false, open: true, selectedDir: '/w/a', requestedDir: '/w/a',
  }), false)
})

test('chainResultMayLand: an unmounted component never lands anything', () => {
  assert.equal(chainResultMayLand({
    alive: false, requestIsNewest: true, open: true, selectedDir: '/w/a', requestedDir: '/w/a',
  }), false)
})

// ── /projects landing predicate (stale summary overwrite guard) ────────────

test('projectsResultMayLand: happy path — alive and newest lands', () => {
  assert.equal(projectsResultMayLand({ alive: true, requestIsNewest: true }), true)
})

test('projectsResultMayLand: a superseded older /projects response is refused', () => {
  // Request 1 (40 KB) resolves after request 2 (70 KB) already landed: its
  // generation no longer matches, so it must not roll the summary back.
  assert.equal(projectsResultMayLand({ alive: true, requestIsNewest: false }), false)
})

test('projectsResultMayLand: an unmounted component never lands a /projects response', () => {
  assert.equal(projectsResultMayLand({ alive: false, requestIsNewest: true }), false)
  assert.equal(projectsResultMayLand({ alive: false, requestIsNewest: false }), false)
})
