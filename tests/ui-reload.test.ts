/**
 * Real-component reload regressions for `InstructionsSection`.
 *
 * The component is invoked directly with a minimal stateful React hook runner
 * (React's own dispatcher slot) so the actual effects, async loaders and
 * rendered tree are exercised without a DOM harness. Scenarios cover:
 *   A. 40 KB → 70 KB global conflict reload refreshes /projects + budget bar
 *   B. an older /projects response cannot overwrite a newer one
 *   C. global dedup after reload updates the chip and drops duplicate bytes
 *   D. project conflict reload refreshes /chain budget and over-budget alert
 * Run: pnpm test  (tsx --test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { InstructionsSection } from '../src/client/InstructionsSection.tsx'
import type { InstructionsSectionInjected, InstructionsSectionProps } from '../src/client/InstructionsSection.tsx'
import type {
  ChainView,
  FileWriteResult,
  GlobalFileSlotView,
  GlobalRootId,
  ProjectsView,
} from '../src/client/index.tsx'

const KB = 1024
const BUDGET = 65536
const MAX_SOURCE = 1048576
const PROJECT_DIR = '/w/proj'

type AnyElement = {
  type: unknown
  props: Record<string, any>
}

function isElement(value: unknown): value is AnyElement {
  return typeof value === 'object' && value !== null && 'type' in value && 'props' in value
}

function collect(nodes: unknown, predicate: (node: AnyElement) => boolean, out: AnyElement[] = []): AnyElement[] {
  if (Array.isArray(nodes)) {
    for (const node of nodes) collect(node, predicate, out)
    return out
  }
  if (!isElement(nodes)) return out
  if (predicate(nodes)) out.push(nodes)
  if (nodes.props.children !== undefined) {
    collect(nodes.props.children, predicate, out)
  }
  return out
}

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (!isElement(node)) return ''
  return textOf(node.props.children)
}

// ── minimal stateful React hook runner ─────────────────────────────────────

interface HookSlot {
  state?: unknown
  ref?: { current: unknown }
  deps?: unknown[]
  cleanup?: (() => void) | void
}

const internals = (React as unknown as {
  __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: { current: unknown } }
}).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED

class HookHarness {
  private hooks: HookSlot[] = []
  private cursor = 0
  private dirty = true
  private unmounted = false
  private pendingEffects: Array<{ slot: HookSlot; effect: () => (() => void) | void }> = []
  element: unknown = null

  constructor(private props: InstructionsSectionProps) {}

  private scheduleRender(): void {
    if (!this.unmounted) this.dirty = true
  }

  private renderOnce(): void {
    this.cursor = 0
    this.dirty = false
    const dispatcher = {
      useState: <T,>(initial: T | (() => T)): [T, (value: T | ((previous: T) => T)) => void] => {
        const index = this.cursor++
        if (this.hooks.length <= index) this.hooks.push({})
        const slot = this.hooks[index]
        if (!('state' in slot)) {
          slot.state = typeof initial === 'function' ? (initial as () => T)() : initial
        }
        const setState = (value: T | ((previous: T) => T)): void => {
          if (this.unmounted) return
          const next = typeof value === 'function' ? (value as (previous: T) => T)(slot.state as T) : value
          if (Object.is(next, slot.state)) return
          slot.state = next
          this.scheduleRender()
        }
        return [slot.state as T, setState]
      },
      useRef: <T,>(initial: T): { current: T } => {
        const index = this.cursor++
        if (this.hooks.length <= index) this.hooks.push({})
        const slot = this.hooks[index]
        if (slot.ref === undefined) slot.ref = { current: initial }
        return slot.ref as { current: T }
      },
      useEffect: (effect: () => (() => void) | void, deps?: unknown[]): void => {
        const index = this.cursor++
        if (this.hooks.length <= index) this.hooks.push({})
        const slot = this.hooks[index]
        const previous = slot.deps
        const changed = deps === undefined
          || previous === undefined
          || deps.length !== previous.length
          || deps.some((dep, i) => !Object.is(dep, previous[i]))
        slot.deps = deps
        if (changed) this.pendingEffects.push({ slot, effect })
      },
    }
    internals.ReactCurrentDispatcher.current = dispatcher
    try {
      this.element = InstructionsSection(this.props)
    } finally {
      internals.ReactCurrentDispatcher.current = null
    }
    const effects = this.pendingEffects
    this.pendingEffects = []
    for (const { slot, effect } of effects) {
      slot.cleanup?.()
      slot.cleanup = effect()
    }
  }

  /** Render and flush all pending async work until the tree is stable. */
  async settle(rounds = 30): Promise<void> {
    for (let i = 0; i < rounds; i += 1) {
      if (this.dirty) this.renderOnce()
      await new Promise<void>((resolve) => setImmediate(resolve))
      if (!this.dirty) {
        // A couple of extra microtask turns catch chained awaits.
        await Promise.resolve()
        await Promise.resolve()
        if (!this.dirty) break
      }
    }
    if (this.dirty) this.renderOnce()
  }

  unmount(): void {
    this.unmounted = true
    for (const slot of this.hooks) slot.cleanup?.()
  }

  text(): string {
    return textOf(this.element)
  }

  elements(predicate: (node: AnyElement) => boolean): AnyElement[] {
    return collect(this.element, predicate)
  }

  buttons(label: string): AnyElement[] {
    return this.elements((node) => node.type === 'button' && textOf(node).includes(label))
  }

  textareas(): AnyElement[] {
    return this.elements((node) => node.type === 'textarea')
  }
}

function createLocalStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.has(key) ? map.get(key)! : null,
    setItem: (key: string, value: string) => { map.set(key, String(value)) },
    removeItem: (key: string) => { map.delete(key) },
    clear: () => { map.clear() },
    key: () => null,
    get length() { return map.size },
  } as Storage
}

// ── in-memory backend mirroring the dual-root/project API views ────────────

interface FakeGlobal {
  exists: boolean
  content: string
  mtimeMs: number
}

interface FakeProjectFile {
  exists: boolean
  content: string
  mtimeMs: number
}

class FakeBackend implements InstructionsSectionInjected {
  dsh: FakeGlobal = { exists: false, content: '', mtimeMs: 0 }
  agents: FakeGlobal = { exists: false, content: '', mtimeMs: 0 }
  projectFile: FakeProjectFile = { exists: false, content: '', mtimeMs: 0 }
  projectsCalls = 0
  chainCalls = 0
  deferredProjects = false
  pendingProjects: Array<(view: ProjectsView) => void> = []
  listeners = new Set<() => void>()

  private globalFacts(): { globals: GlobalFileSlotView[]; totalBytes: number; overBudget: boolean } {
    const specs: Array<{ root: GlobalRootId; file: FakeGlobal; displayPath: string; absolutePath: string }> = [
      { root: 'dsh', file: this.dsh, displayPath: '~/.dsh/AGENTS.md', absolutePath: '/home/.dsh/AGENTS.md' },
      { root: 'agents', file: this.agents, displayPath: '~/.agents/AGENTS.md', absolutePath: '/home/.agents/AGENTS.md' },
    ]
    const globals: GlobalFileSlotView[] = specs.map(({ root, file, displayPath, absolutePath }) => {
      const bytes = file.exists ? Buffer.byteLength(file.content, 'utf8') : undefined
      const overLimit = file.exists && bytes! > MAX_SOURCE
      return {
        root,
        absolutePath,
        displayPath,
        exists: file.exists,
        ...(bytes !== undefined ? { bytes, mtimeMs: file.mtimeMs } : {}),
        ...(overLimit ? { overLimit: true } : {}),
        ...(file.exists && !overLimit && file.content.includes('\0') ? { readFailed: true, notText: true } : {}),
      }
    })
    const seen = new Map<string, string>()
    let totalBytes = 0
    for (const fact of globals) {
      if (!fact.exists || fact.bytes === undefined || fact.overLimit || fact.notText) continue
      const file = fact.root === 'dsh' ? this.dsh : this.agents
      const digest = file.content.trim()
      const winner = seen.get(digest)
      if (winner !== undefined) {
        fact.dedupWith = winner
      } else {
        seen.set(digest, fact.displayPath)
        totalBytes += fact.bytes
      }
    }
    return { globals, totalBytes, overBudget: totalBytes > BUDGET }
  }

  buildProjectsView(overrideGlobalBytes?: number): ProjectsView {
    const { globals, totalBytes, overBudget } = this.globalFacts()
    const bytes = overrideGlobalBytes ?? totalBytes
    const primary = globals[0]
    return {
      writable: true,
      revision: 1,
      home: '$DSH_HOME',
      agentsHome: '$DSH_AGENTS_HOME',
      budgetBytes: BUDGET,
      global: {
        absolutePath: primary.absolutePath,
        displayPath: primary.displayPath,
        exists: primary.exists,
        bytes: primary.bytes,
        mtimeMs: primary.mtimeMs,
        overLimit: primary.overLimit,
      },
      globals,
      userGlobalBytes: bytes,
      userGlobalBudgetBytes: BUDGET,
      userGlobalOverBudget: bytes > BUDGET,
      projects: [{
        id: 'manual:proj',
        dir: PROJECT_DIR,
        realpath: PROJECT_DIR,
        label: 'proj',
        source: 'manual',
      }],
    }
  }

  buildChainView(): ChainView {
    const { globals, totalBytes, overBudget } = this.globalFacts()
    const exists = this.projectFile.exists
    const bytes = exists ? Buffer.byteLength(this.projectFile.content, 'utf8') : 0
    const overLimit = exists && bytes > MAX_SOURCE
    return {
      root: PROJECT_DIR,
      workspaceDir: PROJECT_DIR,
      dirs: [{
        absolutePath: PROJECT_DIR,
        displayPath: '.',
        isRoot: true,
        slots: [{
          name: 'AGENTS.md',
          kind: 'base',
          absolutePath: `${PROJECT_DIR}/AGENTS.md`,
          displayPath: 'AGENTS.md',
          exists,
          ...(exists ? { bytes, mtimeMs: this.projectFile.mtimeMs } : {}),
          ...(overLimit ? { overLimit: true } : {}),
        }],
      }],
      totalBytes: totalBytes + bytes,
      budgetBytes: BUDGET,
      globals,
      global: { exists: globals[0].exists, bytes: globals[0].bytes ?? 0, overLimit: globals[0].overLimit === true },
      userGlobalBytes: totalBytes,
      userGlobalBudgetBytes: BUDGET,
      userGlobalOverBudget: overBudget,
      projectBytes: bytes,
      projectBudgetBytes: BUDGET,
      projectOverBudget: bytes > BUDGET,
      combinedBudgetBytes: BUDGET * 2,
    }
  }

  readProjects = (): Promise<ProjectsView> => {
    this.projectsCalls += 1
    if (this.deferredProjects) {
      return new Promise<ProjectsView>((resolve) => {
        this.pendingProjects.push(resolve)
      })
    }
    return Promise.resolve(this.buildProjectsView())
  }

  writeProjects = (): Promise<{ ok: true; view: ProjectsView }> => Promise.resolve({
    ok: true as const,
    view: this.buildProjectsView(),
  })

  readChain = (): Promise<ChainView> => {
    this.chainCalls += 1
    return Promise.resolve(this.buildChainView())
  }

  readFile = (scope: 'global' | 'project', _dir: string | undefined, _name: string, root?: GlobalRootId): Promise<{
    exists: boolean
    displayPath: string
    content: string
    bytes: number
    mtimeMs?: number
  }> => {
    if (scope === 'global') {
      const resolvedRoot = root ?? 'dsh'
      const file = resolvedRoot === 'agents' ? this.agents : this.dsh
      const displayPath = resolvedRoot === 'agents' ? '~/.agents/AGENTS.md' : '~/.dsh/AGENTS.md'
      if (!file.exists) return Promise.resolve({ exists: false, displayPath, content: '', bytes: 0 })
      return Promise.resolve({
        exists: true,
        displayPath,
        content: file.content,
        bytes: Buffer.byteLength(file.content, 'utf8'),
        mtimeMs: file.mtimeMs,
      })
    }
    const file = this.projectFile
    if (!file.exists) return Promise.resolve({ exists: false, displayPath: 'AGENTS.md', content: '', bytes: 0 })
    return Promise.resolve({
      exists: true,
      displayPath: 'AGENTS.md',
      content: file.content,
      bytes: Buffer.byteLength(file.content, 'utf8'),
      mtimeMs: file.mtimeMs,
    })
  }

  writeFile = async (write: {
    scope: 'global' | 'project'
    root?: GlobalRootId
    dir?: string
    name: string
    content: string
    expectedMtimeMs?: number | null
  }): Promise<FileWriteResult> => {
    const file: FakeGlobal | FakeProjectFile = write.scope === 'global'
      ? ((write.root ?? 'dsh') === 'agents' ? this.agents : this.dsh)
      : this.projectFile
    const expected = write.expectedMtimeMs
    if (file.exists) {
      if (typeof expected !== 'number' || Math.abs(file.mtimeMs - expected) > 1) {
        return { ok: false, conflict: true, exists: true }
      }
    } else if (expected !== null && expected !== undefined) {
      return { ok: false, conflict: true, exists: false }
    }
    file.exists = true
    file.content = write.content
    file.mtimeMs += 1
    return {
      ok: true,
      bytes: Buffer.byteLength(write.content, 'utf8'),
      mtimeMs: file.mtimeMs,
    }
  }

  pickDirectory = (): Promise<string | null> => Promise.resolve(null)

  subscribeRefresh = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
}

function makeProps(backend: FakeBackend): InstructionsSectionProps {
  return {
    ...backend as unknown as Record<string, unknown>,
  } as unknown as InstructionsSectionProps
}

function mount(backend: FakeBackend, storage: Record<string, string> = {}): HookHarness {
  ;(globalThis as unknown as { window: unknown }).window = {
    localStorage: createLocalStorage(storage),
  }
  return new HookHarness(makeProps(backend))
}

async function typeInto(harness: HookHarness, textarea: AnyElement, value: string): Promise<void> {
  textarea.props.onChange({ target: { value } })
  await harness.settle()
}

// ── Scenario A: 40 KB → 70 KB global conflict reload ───────────────────────

test('Scenario A: global conflict reload updates body, budget bar and over-budget alert to 70 KB', async () => {
  const backend = new FakeBackend()
  backend.dsh = { exists: true, content: 'a'.repeat(40 * KB), mtimeMs: 100 }
  const harness = mount(backend)
  await harness.settle()

  // Mount issues one /projects read (the two initial global reads do not duplicate it).
  assert.equal(backend.projectsCalls, 1, 'mount must issue exactly one /projects read')
  assert.match(harness.text(), /全局链 40\.0 KB \/ 64\.0 KB/)
  assert.doesNotMatch(harness.text(), /超出全局链预算/)

  // User makes a local edit, then an external editor grows the file to 70 KB.
  const textarea = harness.textareas()[0]
  assert.ok(textarea, 'global editor textarea must render')
  await typeInto(harness, textarea, 'a'.repeat(40 * KB) + '\nlocal edit')
  backend.dsh.content = 'a'.repeat(70 * KB)
  backend.dsh.mtimeMs = 200

  // Save hits the mtime fence -> 409 conflict banner.
  const save = harness.buttons('保存')[0]
  assert.ok(save, 'global save button must render')
  save.props.onClick()
  await harness.settle()
  assert.match(harness.text(), /文件已被外部修改/)

  // Reload from disk: /file, /projects and /chain are refreshed.
  const reload = harness.buttons('从磁盘重新加载')[0]
  assert.ok(reload, 'conflict reload button must render')
  reload.props.onClick()
  await harness.settle()

  assert.equal(backend.projectsCalls, 2, 'reload must refresh /projects exactly once')
  const refreshed = harness.textareas()[0]
  assert.equal(refreshed.props.value, 'a'.repeat(70 * KB), 'editor body must show the 70 KB file')
  assert.match(harness.text(), /全局链 70\.0 KB \/ 64\.0 KB/, 'global budget bar must refresh to 70 KB')
  assert.match(harness.text(), /⚠ 超出全局链预算/, 'over-budget alert must appear after reload')
  harness.unmount()
})

// ── Scenario B: stale /projects response cannot overwrite newer facts ──────

test('Scenario B: an older /projects response resolving late cannot roll back 70 KB to 40 KB', async () => {
  const backend = new FakeBackend()
  backend.dsh = { exists: true, content: 'a'.repeat(40 * KB), mtimeMs: 1 }
  const harness = mount(backend)
  await harness.settle()
  assert.match(harness.text(), /全局链 40\.0 KB \/ 64\.0 KB/)

  // External growth + two overlapping /projects reads (e.g. push refresh then reload).
  backend.dsh.content = 'a'.repeat(70 * KB)
  backend.deferredProjects = true
  for (const listener of backend.listeners) listener()
  await harness.settle()
  for (const listener of backend.listeners) listener()
  await harness.settle()
  assert.equal(backend.pendingProjects.length, 2, 'both /projects reads must be in flight')

  const stale40Kb = backend.buildProjectsView(40 * KB)
  const fresh70Kb = backend.buildProjectsView(70 * KB)
  // Newer request resolves first with 70 KB facts.
  backend.pendingProjects[1](fresh70Kb)
  await harness.settle()
  assert.match(harness.text(), /全局链 70\.0 KB \/ 64\.0 KB/)
  assert.match(harness.text(), /⚠ 超出全局链预算/)

  // Older request resolves afterwards with stale 40 KB facts: it must be dropped.
  backend.pendingProjects[0](stale40Kb)
  await harness.settle()
  assert.match(harness.text(), /全局链 70\.0 KB \/ 64\.0 KB/, 'newer 70 KB summary must survive')
  assert.match(harness.text(), /⚠ 超出全局链预算/, 'over-budget alert must not disappear')
  assert.doesNotMatch(harness.text(), /40\.0 KB/, 'stale 40 KB facts must never land')
  harness.unmount()
})

// ── Scenario C: global dedup badge + bytes after reload ────────────────────

test('Scenario C: global reload picks up cross-root dedup badge and drops duplicate bytes', async () => {
  const backend = new FakeBackend()
  backend.dsh = { exists: true, content: '# shared global\n', mtimeMs: 100 }
  backend.agents = { exists: true, content: '# agents only', mtimeMs: 100 }
  const harness = mount(backend)
  await harness.settle()
  const sumBytes = Buffer.byteLength('# shared global\n') + Buffer.byteLength('# agents only')
  assert.match(harness.text(), new RegExp(`全局链 ${sumBytes} B / 64\\.0 KB`))

  // Switch to the agents root chip.
  const agentsChip = harness.buttons('~/.agents/AGENTS.md')[0]
  assert.ok(agentsChip, 'agents chip must render')
  agentsChip.props.onClick()
  await harness.settle()
  const textarea = harness.textareas()[0]
  assert.ok(textarea, 'agents editor textarea must render')
  await typeInto(harness, textarea, '# agents only\nlocal')

  // External edit makes agents content match dsh (trimmed).
  backend.agents.content = '# shared global'
  backend.agents.mtimeMs = 200
  const save = harness.buttons('保存')[0]
  assert.ok(save)
  save.props.onClick()
  await harness.settle()
  assert.match(harness.text(), /文件已被外部修改/)

  const reload = harness.buttons('从磁盘重新加载')[0]
  assert.ok(reload)
  reload.props.onClick()
  await harness.settle()

  const sharedBytes = Buffer.byteLength('# shared global\n')
  assert.match(harness.text(), /⧉ 同 ~\/\.dsh\/AGENTS\.md/, 'dedup chip badge must appear after reload')
  assert.match(harness.text(), new RegExp(`全局链 ${sharedBytes} B / 64\\.0 KB`), 'duplicate bytes must be dropped from budget')
  harness.unmount()
})

// ── Scenario D: project file conflict reload refreshes /chain budget ───────

test('Scenario D: project conflict reload updates project chain budget bar to 70 KB', async () => {
  const backend = new FakeBackend()
  backend.projectFile = { exists: true, content: 'p'.repeat(40 * KB), mtimeMs: 100 }
  const harness = mount(backend, { 'aie.projects.open': '1', 'aie.selected.dir': PROJECT_DIR })
  await harness.settle()

  assert.match(harness.text(), /项目链 40\.0 KB \/ 64\.0 KB/)
  assert.doesNotMatch(harness.text(), /超出项目链预算/)
  const initialChainCalls = backend.chainCalls

  // Open the project AGENTS.md editor from its chip (exact project label,
  // not the global chip whose path also ends in AGENTS.md).
  const chip = harness.elements((node) => node.type === 'button' && textOf(node) === 'AGENTS.md · 40.0 KB')[0]
  assert.ok(chip, 'project AGENTS.md chip must render')
  chip.props.onClick()
  await harness.settle()
  const projectTextarea = harness.textareas().find((node) => node.props.value === 'p'.repeat(40 * KB))
  assert.ok(projectTextarea, 'project editor textarea must render with 40 KB content')
  await typeInto(harness, projectTextarea, 'p'.repeat(40 * KB) + '\nlocal')

  // External edit grows the project file to 70 KB.
  backend.projectFile.content = 'p'.repeat(70 * KB)
  backend.projectFile.mtimeMs = 200

  // The enabled 保存 button belongs to the project editor (the global one is clean).
  const projectSave = harness.buttons('保存').find((button) => button.props.disabled !== true)
  assert.ok(projectSave, 'project save button must be enabled')
  projectSave.props.onClick()
  await harness.settle()
  assert.match(harness.text(), /文件已被外部修改/)

  const reload = harness.buttons('从磁盘重新加载')[0]
  assert.ok(reload, 'project conflict reload button must render')
  reload.props.onClick()
  await harness.settle()

  assert.ok(backend.chainCalls > initialChainCalls, 'project conflict reload must call readChain')
  const refreshed = harness.textareas().find((node) => node.props.value === 'p'.repeat(70 * KB))
  assert.ok(refreshed, 'project editor must show the 70 KB file after reload')
  assert.match(harness.text(), /项目链 70\.0 KB \/ 64\.0 KB/, 'project budget bar must update to 70 KB')
  assert.match(harness.text(), /⚠ 超出项目链预算/, 'project over-budget alert must appear')
  harness.unmount()
})
