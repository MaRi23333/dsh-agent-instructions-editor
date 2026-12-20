/**
 * The 个性化指令 settings section: a global-file editor (always visible) and
 * a collapsed-by-default project area (selector → loader-exact chain → chips
 * → one inline editor at a time). All writes fence on the server's mtime;
 * conflicts offer reload-from-disk vs. overwrite-with-mine.
 */
import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ChainView, FileSlotView, FileWriteResult, GlobalRootId, ProjectsView } from './index.tsx'
import { chainResultMayLand, classifyGlobalRead, mergeFreshContent, mergeSaveSuccess, projectsResultMayLand, responseIsCurrent } from './editState.ts'
import type { GlobalReadState } from './editState.ts'
import { SectionIcon } from './icon.tsx'

export interface InstructionsSectionInjected {
  readProjects: () => Promise<ProjectsView>
  writeProjects: (
    write: { op: 'add'; dir: string } | { op: 'remove'; id: string },
    expectedRevision?: number,
  ) => Promise<{ ok: true; view: ProjectsView } | { ok: false; conflict?: boolean; message?: string }>
  readChain: (dir: string) => Promise<ChainView>
  readFile: (
    scope: 'global' | 'project',
    dir: string | undefined,
    name: string,
    root?: GlobalRootId,
  ) => Promise<{
    exists: boolean
    displayPath: string
    content: string
    bytes: number
    mtimeMs?: number
  }>
  writeFile: (write: {
    scope: 'global' | 'project'
    root?: GlobalRootId
    dir?: string
    name: string
    content: string
    expectedMtimeMs?: number | null
  }) => Promise<FileWriteResult>
  pickDirectory: () => Promise<string | null>
  subscribeRefresh: (fn: () => void) => () => void
}

export type InstructionsSectionProps = PropsRuntime<'settings.section'> & InjectFace<InstructionsSectionInjected>

const encoder = new TextEncoder()
const bytesOf = (text: string): number => encoder.encode(text).length

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

const OPEN_KEY = 'aie.projects.open'
const SELECTED_KEY = 'aie.selected.dir'

// ── styles (theme-neutral: rgba grays work on light and dark) ───────────────

// ── typography（可读性分层：中文长文 vs 短技术值）───────────────────────────
// 正文字段（AGENTS.md 指令正文等长中文文本）——可读性关键：跟随界面字体，放弃等宽
const proseStyle = {
  fontFamily: 'inherit',
  fontSize: 13.5,
  lineHeight: 1.6,
} as const

// 技术/短字段（路径、字节读数、文件名等短英文值）——保留等宽，字号加大（原先 12/12.5 的等宽小字是看不清的主因）
const monoStyle = {
  fontFamily: 'Consolas, Menlo, monospace',
  fontSize: 13,
  lineHeight: 1.5,
} as const

// 标签与说明文字
const labelStyle = { fontSize: 13, opacity: 0.75 } as const

const S = {
  root: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 860 } as React.CSSProperties,
  heading: { fontSize: 15, fontWeight: 600, margin: 0 } as React.CSSProperties,
  sub: { ...labelStyle, margin: 0 } as React.CSSProperties,
  card: {
    border: '1px solid rgba(128,128,128,0.35)',
    borderRadius: 8,
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  } as React.CSSProperties,
  row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } as React.CSSProperties,
  path: { ...monoStyle, opacity: 0.65 } as React.CSSProperties,
  textarea: {
    width: '100%',
    minHeight: 170,
    boxSizing: 'border-box',
    ...proseStyle,
    padding: 8,
    border: '1px solid rgba(128,128,128,0.4)',
    borderRadius: 6,
    background: 'transparent',
    color: 'inherit',
    resize: 'vertical',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  } as React.CSSProperties,
  button: {
    padding: '4px 12px',
    fontSize: 13,
    borderRadius: 6,
    border: '1px solid rgba(128,128,128,0.4)',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
  } as React.CSSProperties,
  primary: {
    padding: '4px 14px',
    fontSize: 13,
    borderRadius: 6,
    border: '1px solid transparent',
    background: 'rgba(59,130,246,0.9)',
    color: '#fff',
    cursor: 'pointer',
  } as React.CSSProperties,
  danger: {
    padding: '4px 12px',
    fontSize: 13,
    borderRadius: 6,
    border: '1px solid rgba(220,38,38,0.55)',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
  } as React.CSSProperties,
  chip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '2px 9px',
    // 文件名/字节读数是短技术值 → 等宽（读数与大小时不打表）
    ...monoStyle,
    fontSize: 12.5,
    lineHeight: 1.4,
    borderRadius: 999,
    border: '1px solid rgba(128,128,128,0.45)',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
  } as React.CSSProperties,
  chipNew: {
    borderStyle: 'dashed',
    opacity: 0.7,
  } as React.CSSProperties,
  chipActive: {
    borderColor: 'rgba(59,130,246,0.9)',
    boxShadow: '0 0 0 1px rgba(59,130,246,0.45) inset',
    fontWeight: 600,
  } as React.CSSProperties,
  barOuter: {
    height: 6,
    borderRadius: 3,
    background: 'rgba(128,128,128,0.25)',
    overflow: 'hidden',
    flex: 1,
    minWidth: 120,
  } as React.CSSProperties,
  barInner: { height: '100%', borderRadius: 3 } as React.CSSProperties,
  hint: { fontSize: 12.5, opacity: 0.65, margin: 0 } as React.CSSProperties,
  banner: {
    fontSize: 13,
    padding: '6px 10px',
    borderRadius: 6,
    background: 'rgba(217,119,6,0.14)',
    border: '1px solid rgba(217,119,6,0.45)',
  } as React.CSSProperties,
  ok: {
    fontSize: 13,
    padding: '6px 10px',
    borderRadius: 6,
    background: 'rgba(22,163,74,0.12)',
    border: '1px solid rgba(22,163,74,0.4)',
  } as React.CSSProperties,
  error: {
    fontSize: 13,
    padding: '6px 10px',
    borderRadius: 6,
    background: 'rgba(220,38,38,0.12)',
    border: '1px solid rgba(220,38,38,0.45)',
  } as React.CSSProperties,
  select: {
    fontSize: 13,
    padding: '3px 6px',
    borderRadius: 6,
    border: '1px solid rgba(128,128,128,0.4)',
    // 不透明底色：原生 <select> 弹层会跟随该背景色渲染。
    // 若为 transparent，Chromium 会退回默认浅色弹层面板，
    // 而 option 文字沿用主题前景色，深色主题下即成白底白字。
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'inherit',
    maxWidth: 420,
  } as React.CSSProperties,
  input: {
    ...monoStyle,
    padding: '3px 8px',
    borderRadius: 6,
    border: '1px solid rgba(128,128,128,0.4)',
    background: 'transparent',
    color: 'inherit',
    flex: 1,
    minWidth: 220,
  } as React.CSSProperties,
}

function byteColor(ratio: number): string {
  if (ratio >= 1) return 'rgba(220,38,38,0.85)'
  if (ratio >= 0.7) return 'rgba(217,119,6,0.85)'
  return 'rgba(22,163,74,0.75)'
}

// ── component ───────────────────────────────────────────────────────────────

interface GlobalEditor {
  root: GlobalRootId
  displayPath: string
  exists: boolean
  content: string
  draft: string
  mtimeMs: number | null
  bytes: number
  conflict: boolean
  /** AIE-BUDGET-003: set when the initial read could not produce a body. */
  readFailed?: GlobalReadState
  readErrorMessage?: string
}

const GLOBAL_ROOT_ORDER: readonly GlobalRootId[] = ['dsh', 'agents']
const DEFAULT_GLOBAL_DISPLAY: Record<GlobalRootId, string> = {
  dsh: '~/.dsh/AGENTS.md',
  agents: '~/.agents/AGENTS.md',
}
const DEFAULT_BUDGET_BYTES = 65536

interface EditingState {
  dir: string
  name: string
  displayPath: string
  exists: boolean
  content: string
  draft: string
  mtimeMs: number | null
  conflict: boolean
}

export function InstructionsSection(props: InstructionsSectionProps): React.ReactElement {
  const { readProjects, writeProjects, readChain, readFile, writeFile, pickDirectory, subscribeRefresh } = props

  const aliveRef = useRef(true)
  useEffect(() => () => { aliveRef.current = false }, [])

  const [projects, setProjects] = useState<ProjectsView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [open, setOpen] = useState<boolean>(() => window.localStorage.getItem(OPEN_KEY) === '1')
  const [selectedDir, setSelectedDir] = useState<string | null>(() => window.localStorage.getItem(SELECTED_KEY))
  const [chain, setChain] = useState<ChainView | null>(null)
  const [manualDir, setManualDir] = useState('')
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [globalEditors, setGlobalEditors] = useState<Record<GlobalRootId, GlobalEditor | null>>({ dsh: null, agents: null })
  const [activeGlobalRoot, setActiveGlobalRoot] = useState<GlobalRootId>('dsh')
  const [editing, setEditing] = useState<EditingState | null>(null)
  const busyRef = useRef(false)
  const editingBusyRef = useRef(false)
  const pendingRefreshRef = useRef(false)
  // Monotonic request generation for the per-file editor: bumping it (open,
  // reload, project switch) invalidates every in-flight read so a late
  // response can never land in a newer editor session (AIE-UI-002).
  const editingReqRef = useRef(0)
  // Same discipline for the chain/budget view (AIE-BUDGET-003 r3): only the
  // newest loadChain response may land.
  const chainReqRef = useRef(0)
  // Request generation for `/projects`: a slow earlier response must never
  // overwrite fresher global budget/dedup facts, and a direct mutation
  // response bumps it so in-flight reads cannot roll the mutated view back.
  const projectsReqRef = useRef(0)
  // Latest selection, mirrored for async completions: an async callback must
  // refresh the project selected *now*, not the one captured when the
  // request was issued (AIE-BUDGET-003 r3 — stale closure).
  const selectionRef = useRef({ open, selectedDir })
  useEffect(() => {
    selectionRef.current = { open, selectedDir }
  }, [open, selectedDir])
  // Keep the async-completion mirror in sync synchronously whenever the
  // selected project changes, so a loadProjects(true) issued right after a
  // switch never reads the pre-switch value from a stale render closure.
  const setSelectedDirSynced = (next: string | null): void => {
    selectionRef.current = { ...selectionRef.current, selectedDir: next }
    setSelectedDir(next)
  }
  // Latest draft per global root as typed; lets the post-save flash report
  // honestly when the user kept typing while the request was in flight
  // (AIE-UI-001). Independent per root so switching roots never mixes drafts.
  const globalDraftRefs = useRef<Record<GlobalRootId, string>>({ dsh: '', agents: '' })
  // Per-root request generations (AIE-UI-002): a late global read response
  // may only land while it is still the newest request issued for that root.
  const globalReqRefs = useRef<Record<GlobalRootId, number>>({ dsh: 0, agents: 0 })

  const say = (kind: 'ok' | 'error', text: string): void => { setFlash({ kind, text }) }

  const showFlash = (next: { kind: 'ok' | 'error'; text: string } | null): void => { setFlash(next) }

  // ── data loading ──────────────────────────────────────────────────────
  /**
   * AIE-BUDGET-003: the budget bar's chain view folds in the global file's
   * loader-relevant bytes, so whenever the global file may have changed on
   * disk (save, reload, external edit + re-read) the current chain view must
   * be re-read or the bar shows stale numbers. Reads the CURRENT selection
   * from the mirror — never the closure captured when the async operation
   * was issued — and loadChain's generation guard drops the response if the
   * user has since switched projects or collapsed the section.
   */
  const refreshBudget = (): void => {
    const current = selectionRef.current
    if (current.open && current.selectedDir !== null) void loadChain(current.selectedDir)
  }

  const globalDisplayFallback = (root: GlobalRootId): string => {
    const fromProjects = projects?.globals?.find((file) => file.root === root)?.displayPath
    return fromProjects ?? DEFAULT_GLOBAL_DISPLAY[root]
  }

  const loadGlobal = async (root: GlobalRootId, options?: { syncSummary?: boolean }): Promise<void> => {
    const request = ++globalReqRefs.current[root]
    const syncSummary = options?.syncSummary !== false
    try {
      const file = await readFile('global', undefined, 'AGENTS.md', root)
      if (!aliveRef.current || globalReqRefs.current[root] !== request) return
      globalDraftRefs.current[root] = file.content
      setGlobalEditors((previous) => ({
        ...previous,
        [root]: {
          root,
          displayPath: file.displayPath,
          exists: file.exists,
          content: file.content,
          draft: file.content,
          mtimeMs: file.exists && file.mtimeMs !== undefined ? file.mtimeMs : null,
          bytes: file.bytes,
          conflict: false,
          readFailed: undefined,
          readErrorMessage: undefined,
        },
      }))
      // Reloads (conflict, retry, user-triggered) must refresh BOTH the
      // chain budget and the `/projects` summary: the global budget meter,
      // over-budget banner and chip facts prefer `/projects`, so refreshing
      // only `/chain` would leave 40 KB facts stuck beside a 70 KB body even
      // while the project section is collapsed.
      if (syncSummary) {
        void loadProjects(true)
        refreshBudget()
      }
    } catch (error) {
      // AIE-BUDGET-003: a failed read is a distinct editor state — most
      // importantly `file-too-large` and `not-text`, where the skip fact
      // stands even though no body was read (the loader skips such files).
      if (!aliveRef.current || globalReqRefs.current[root] !== request) return
      const code = error instanceof Error ? (error as { code?: string }).code : undefined
      const readState = classifyGlobalRead(code)
      setGlobalEditors((previous) => ({
        ...previous,
        [root]: {
          root,
          displayPath: globalDisplayFallback(root),
          exists: readState === 'too-large' || readState === 'not-text',
          content: '',
          draft: '',
          mtimeMs: null,
          bytes: 0,
          conflict: false,
          readFailed: readState,
          readErrorMessage: error instanceof Error ? error.message : String(error),
        },
      }))
      // A skipped-but-present global file still affects budget/chip facts
      // (e.g. after a conflict reload); refresh both views.
      if (syncSummary && (readState === 'too-large' || readState === 'not-text')) {
        void loadProjects(true)
        refreshBudget()
      }
    }
  }

  const loadProjects = async (keepSelection: boolean): Promise<void> => {
    const request = ++projectsReqRef.current
    try {
      const view = await readProjects()
      if (!projectsResultMayLand({
        alive: aliveRef.current,
        requestIsNewest: responseIsCurrent(projectsReqRef.current, request),
      })) return
      setProjects(view)
      setLoadError(null)
      const usable = view.projects.filter((entry) => !entry.missing)
      const currentSelected = selectionRef.current.selectedDir
      const currentStillUsable = keepSelection && currentSelected !== null
        && usable.some((entry) => (entry.realpath ?? entry.dir) === currentSelected)
      if (!currentStillUsable) {
        const first = usable[0]?.realpath ?? usable[0]?.dir ?? null
        setSelectedDirSynced(first)
        if (first !== null) window.localStorage.setItem(SELECTED_KEY, first)
        else window.localStorage.removeItem(SELECTED_KEY)
      }
    } catch (error) {
      if (!projectsResultMayLand({
        alive: aliveRef.current,
        requestIsNewest: responseIsCurrent(projectsReqRef.current, request),
      })) return
      setLoadError(String(error))
    }
  }

  /** A push that arrived while busy is re-run here instead of being lost. */
  const flushPendingRefresh = (): void => {
    if (!pendingRefreshRef.current) return
    pendingRefreshRef.current = false
    void loadProjects(true)
  }

  const loadChain = async (dir: string): Promise<void> => {
    // AIE-BUDGET-003 r4: a chain response lands only when ALL hold — the
    // component is alive, no newer chain request was issued, the section is
    // still open, and the response is for the project the user is STILL
    // looking at. Generation alone is not enough: a stale async callback
    // (e.g. a project-file save completing after a project switch) can issue
    // the newest request for an old directory.
    const request = ++chainReqRef.current
    try {
      const view = await readChain(dir)
      const current = selectionRef.current
      const lands = chainResultMayLand({
        alive: aliveRef.current,
        requestIsNewest: responseIsCurrent(chainReqRef.current, request),
        open: current.open,
        selectedDir: current.selectedDir,
        requestedDir: dir,
      })
      if (!lands) return
      setChain(view)
    } catch (error) {
      if (!aliveRef.current || !responseIsCurrent(chainReqRef.current, request)) return
      say('error', String(error))
    }
  }

  useEffect(() => {
    void loadProjects(false)
    // The mount already issues one `/projects` read; keep the two initial
    // global loads from duplicating it. Every later reload (conflict reload,
    // retry) uses the default syncSummary: true.
    void loadGlobal('dsh', { syncSummary: false })
    void loadGlobal('agents', { syncSummary: false })
    const off = subscribeRefresh(() => {
      if (busyRef.current || editingBusyRef.current) {
        pendingRefreshRef.current = true
        return
      }
      void loadProjects(true)
    })
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (open && selectedDir !== null) void loadChain(selectedDir)
    else {
      // AIE-BUDGET-003 r3: clearing the view also invalidates any in-flight
      // chain read so a late response cannot repopulate a collapsed section.
      ++chainReqRef.current
      setChain(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedDir])

  const toggleOpen = (): void => {
    setOpen((previous) => {
      window.localStorage.setItem(OPEN_KEY, previous ? '0' : '1')
      return !previous
    })
  }

  // ── global editor actions ─────────────────────────────────────────────
  const saveGlobal = async (force: boolean): Promise<void> => {
    const savedRoot = activeGlobalRoot
    const current = globalEditors[savedRoot]
    if (current === null || busyRef.current) return
    busyRef.current = true
    // AIE-UI-002: a global save result lands only while no newer read/reload
    // was issued for this root.
    const requestAtSave = globalReqRefs.current[savedRoot]
    try {
      let mtimeMs = current.mtimeMs
      if (force) {
        const fresh = await readFile('global', undefined, 'AGENTS.md', savedRoot)
        mtimeMs = fresh.exists && fresh.mtimeMs !== undefined ? fresh.mtimeMs : null
      }
      // AIE-UI-001: send this exact snapshot; the success handler commits
      // only it, so input typed during the flight stays dirty.
      const snapshot = current.draft
      const result = await writeFile({
        scope: 'global',
        root: savedRoot,
        name: 'AGENTS.md',
        content: snapshot,
        expectedMtimeMs: mtimeMs,
      })
      if (!aliveRef.current) return
      const stillCurrent = globalReqRefs.current[savedRoot] === requestAtSave
      if (result.ok) {
        if (stillCurrent) {
          setGlobalEditors((previous) => {
            const target = previous[savedRoot]
            if (target === null) return previous
            return {
              ...previous,
              [savedRoot]: { ...mergeSaveSuccess(target, snapshot, result), bytes: result.bytes },
            }
          })
        }
        // Refresh /projects so dedup badges & userGlobalBytes update immediately.
        await loadProjects(true)
        refreshBudget()
        const diverged = globalDraftRefs.current[savedRoot] !== snapshot
        showFlash({ kind: 'ok', text: diverged
          ? '已保存，但保存期间你又有新的输入尚未写入磁盘——请再次保存。'
          : '全局指令已保存。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。' })
      } else if (result.conflict) {
        if (stillCurrent) {
          setGlobalEditors((previous) => {
            const target = previous[savedRoot]
            if (target === null) return previous
            return { ...previous, [savedRoot]: { ...target, conflict: true } }
          })
        }
      } else {
        say('error', result.message ?? '保存失败')
      }
    } catch (error) {
      if (aliveRef.current) say('error', error instanceof Error ? error.message : String(error))
    } finally {
      busyRef.current = false
      flushPendingRefresh()
    }
  }

  // ── project actions ───────────────────────────────────────────────────
  const addProject = async (dir: string): Promise<void> => {
    if (projects === null || busyRef.current) return
    const trimmed = dir.trim()
    if (trimmed === '' || !(trimmed.startsWith('\\') || trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed))) {
      say('error', '请提供绝对路径（如 E:\\path\\to\\project）。')
      return
    }
    busyRef.current = true
    try {
      const result = await writeProjects({ op: 'add', dir: trimmed }, projects.revision)
      if (!aliveRef.current) return
      if (result.ok) {
        // Invalidate any earlier in-flight `/projects` read so it cannot
        // roll back the freshly mutated view.
        ++projectsReqRef.current
        setProjects(result.view)
        setManualDir('')
        const added = result.view.projects.find((entry) => entry.source === 'manual'
          && (entry.realpath ?? entry.dir).toLowerCase() === trimmed.toLowerCase())
        const target = added?.realpath ?? added?.dir
        if (target !== undefined) {
          setSelectedDirSynced(target)
          window.localStorage.setItem(SELECTED_KEY, target)
          setOpen(true)
          window.localStorage.setItem(OPEN_KEY, '1')
        }
        showFlash({ kind: 'ok', text: '项目已添加。' })
      } else if (result.conflict) {
        say('error', '项目列表已被其他窗口修改，请重试。')
        void loadProjects(true)
      } else {
        say('error', result.message ?? '添加失败')
      }
    } finally {
      busyRef.current = false
      flushPendingRefresh()
    }
  }

  const removeProject = async (id: string, label: string): Promise<void> => {
    if (projects === null || busyRef.current) return
    if (!window.confirm(`从列表移除项目「${label}」？\n（只从编辑器列表移除，不会删除任何文件）`)) return
    busyRef.current = true
    try {
      const result = await writeProjects({ op: 'remove', id }, projects.revision)
      if (!aliveRef.current) return
      if (result.ok) {
        // Invalidate any earlier in-flight `/projects` read so it cannot
        // roll back the freshly mutated view.
        ++projectsReqRef.current
        setProjects(result.view)
        showFlash({ kind: 'ok', text: '已移除。' })
      } else if (result.conflict) {
        say('error', '项目列表已被其他窗口修改，请重试。')
        void loadProjects(true)
      } else {
        say('error', result.message ?? '移除失败')
      }
    } finally {
      busyRef.current = false
      flushPendingRefresh()
    }
  }

  // ── file editor actions ───────────────────────────────────────────────
  const openEditor = async (dir: string, slot: FileSlotView): Promise<void> => {
    if (editingBusyRef.current) return
    // AIE-UI-002: this open invalidates any in-flight read; it applies only
    // while it is still the newest editing request.
    const request = ++editingReqRef.current
    try {
      const file = await readFile('project', dir, slot.name)
      if (!aliveRef.current || request !== editingReqRef.current) return
      setEditing({
        dir,
        name: slot.name,
        displayPath: file.displayPath,
        exists: file.exists,
        content: file.content,
        draft: file.content,
        mtimeMs: file.exists && file.mtimeMs !== undefined ? file.mtimeMs : null,
        conflict: false,
      })
    } catch (error) {
      say('error', error instanceof Error ? error.message : String(error))
    }
  }

  const saveEditing = async (force: boolean): Promise<void> => {
    if (editing === null || editingBusyRef.current) return
    editingBusyRef.current = true
    const savedTarget = { dir: editing.dir, name: editing.name }
    try {
      let mtimeMs = editing.mtimeMs
      if (force) {
        const fresh = await readFile('project', editing.dir, editing.name)
        mtimeMs = fresh.exists && fresh.mtimeMs !== undefined ? fresh.mtimeMs : null
      }
      // AIE-UI-001: send this exact snapshot; the success handler commits
      // only it, so input typed during the flight stays dirty.
      const snapshot = editing.draft
      const result = await writeFile({
        scope: 'project',
        dir: savedTarget.dir,
        name: savedTarget.name,
        content: snapshot,
        expectedMtimeMs: mtimeMs,
      })
      if (!aliveRef.current) return
      if (result.ok) {
        setEditing((previous) => {
          if (previous === null) return previous
          // AIE-UI-002: the editor may have switched targets while the
          // request was in flight — never land file A's result on B.
          if (previous.dir !== savedTarget.dir || previous.name !== savedTarget.name) return previous
          return mergeSaveSuccess(previous, snapshot, result)
        })
        // AIE-BUDGET-003 r4: refresh via the current-selection mirror — the
        // click-time `selectedDir` closure would re-read the OLD project if
        // the user switched while the save was in flight.
        refreshBudget()
        showFlash({ kind: 'ok', text: `已保存 ${editing.displayPath}。新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。` })
      } else if (result.conflict) {
        setEditing((previous) => {
          if (previous === null) return previous
          if (previous.dir !== savedTarget.dir || previous.name !== savedTarget.name) return previous
          return { ...previous, conflict: true }
        })
      } else {
        say('error', result.message ?? '保存失败')
      }
    } catch (error) {
      if (aliveRef.current) say('error', error instanceof Error ? error.message : String(error))
    } finally {
      editingBusyRef.current = false
      flushPendingRefresh()
    }
  }

  const reloadEditing = async (): Promise<void> => {
    if (editing === null || editingBusyRef.current) return
    const requested = { dir: editing.dir, name: editing.name }
    // AIE-UI-002: the response may only apply while this is still the newest
    // request AND the editor is still bound to the requested file.
    const request = ++editingReqRef.current
    try {
      const fresh = await readFile('project', requested.dir, requested.name)
      if (!aliveRef.current || request !== editingReqRef.current) return
      setEditing((previous) => previous === null ? null : mergeFreshContent(previous, requested, { dir: previous.dir, name: previous.name }, fresh))
      // The project chain budget, over-budget alert, file-size chips and
      // same-directory dedup badges all come from `/chain`; refresh them so a
      // conflict reload after external growth is reflected immediately.
      refreshBudget()
    } catch (error) {
      if (!aliveRef.current || request !== editingReqRef.current) return
      const code = error instanceof Error ? (error as { code?: string }).code : undefined
      // The chip must immediately reflect a file that became over-limit or
      // non-text on disk even though no body could be loaded.
      if (code === 'file-too-large' || code === 'not-text') refreshBudget()
      say('error', error instanceof Error ? error.message : String(error))
    }
  }

  // ── render ────────────────────────────────────────────────────────────
  // Dual-chain budgets: the global card uses the user-global chain's own
  // source-file estimate and budget, and the project card uses the project
  // chain's own figures — neither chain borrows the other's budget.
  const userGlobalBytes = projects?.userGlobalBytes ?? chain?.userGlobalBytes ?? 0
  const userGlobalBudgetBytes = projects?.userGlobalBudgetBytes ?? chain?.userGlobalBudgetBytes ?? DEFAULT_BUDGET_BYTES
  const userGlobalOverBudget = projects?.userGlobalOverBudget ?? chain?.userGlobalOverBudget ?? (userGlobalBytes > userGlobalBudgetBytes)
  const globalRatio = userGlobalBudgetBytes > 0 ? userGlobalBytes / userGlobalBudgetBytes : 0
  const projectBytes = chain?.projectBytes ?? 0
  const projectBudgetBytes = chain?.projectBudgetBytes ?? projects?.budgetBytes ?? chain?.budgetBytes ?? DEFAULT_BUDGET_BYTES
  const projectRatio = projectBudgetBytes > 0 ? projectBytes / projectBudgetBytes : 0
  const projectOverBudget = chain?.projectOverBudget ?? false
  const usableProjects = (projects?.projects ?? []).filter((entry) => !entry.missing)
  const selectedEntry = usableProjects.find((entry) => (entry.realpath ?? entry.dir) === selectedDir)
  const activeGlobal = globalEditors[activeGlobalRoot]
  const activeGlobalFacts = projects?.globals?.find((file) => file.root === activeGlobalRoot)
  const activeGlobalDisplay = activeGlobalFacts?.displayPath ?? activeGlobal?.displayPath ?? DEFAULT_GLOBAL_DISPLAY[activeGlobalRoot]
  const anyGlobalOverLimit = (projects?.globals ?? chain?.globals ?? []).some((file) => file.overLimit === true)

  const globalChip = (root: GlobalRootId): React.ReactElement => {
    const fact = projects?.globals?.find((file) => file.root === root)
    const editor = globalEditors[root]
    const displayPath = fact?.displayPath ?? editor?.displayPath ?? DEFAULT_GLOBAL_DISPLAY[root]
    const exists = fact?.exists ?? editor?.exists ?? false
    const bytes = fact?.bytes ?? (editor?.exists ? editor.bytes : undefined)
    const dedupWith = fact?.dedupWith
    const overLimit = fact?.overLimit === true || editor?.readFailed === 'too-large'
    const notText = fact?.notText === true || editor?.readFailed === 'not-text'
    const dirty = editor !== null && editor.readFailed === undefined && editor.draft !== editor.content
    const active = activeGlobalRoot === root
    const parts: string[] = []
    if (!exists) {
      parts.push(`+ ${displayPath}`)
    } else {
      parts.push(displayPath)
      if (bytes !== undefined) parts.push(`· ${formatBytes(bytes)}`)
    }
    if (dedupWith !== undefined) parts.push(`⧉ 同 ${dedupWith}`)
    if (overLimit) parts.push('⚠超限')
    if (notText) parts.push('⚠非文本')
    if (dirty) parts.push('●')
    const title = overLimit
      ? '超过 1 MiB：加载器会整体跳过该文件，不计入预算'
      : notText
        ? '包含空字节或无效 UTF-8 编码：加载器会跳过该文件，编辑器拒绝载入以防损坏'
        : dedupWith !== undefined
          ? `与 ${dedupWith} 内容一致，加载器在同一候选组内去重；编辑会改变去重结果`
          : displayPath
    return (
      <button
        key={root}
        type="button"
        style={{ ...S.chip, ...(exists ? {} : S.chipNew), ...(active ? S.chipActive : {}) }}
        title={title}
        aria-pressed={active}
        onClick={() => setActiveGlobalRoot(root)}
      >{parts.join(' ')}</button>
    )
  }

  const conflictBanner = (onReload: () => void, onOverwrite: () => void): React.ReactElement => (
    <div style={{ ...S.banner, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span>文件已被外部修改。</span>
      <button type="button" style={S.button} onClick={onReload}>从磁盘重新加载（丢弃本地修改）</button>
      <button type="button" style={S.danger} onClick={onOverwrite}>用当前内容覆盖</button>
    </div>
  )

  return (
    <div style={S.root}>
      <div>
        <h3 style={{ ...S.heading, display: 'flex', alignItems: 'center', gap: 8 }}>
          <SectionIcon size={18} />
          个性化指令
        </h3>
        <p style={S.sub}>
          编辑 DeepSeek Harness 的基线指令文件（AGENTS.md 体系）：全局链（~/.dsh/AGENTS.md → ~/.agents/AGENTS.md）与项目基线链（项目根 → 工作目录）。
          全局链和项目链各自拥有独立的默认 64.0 KB（65,536 字节）渲染预算，合计最多约 128 KB；若宿主配置了自定义 maxBytes，实际预算可能不同。
          字节合计为源文件估算（已排除超过 1 MiB、含空字节或无效 UTF-8、以及同组内容重复的文件），与加载器渲染后上下文的实际占用不完全等价。
          工作目录之下更深的嵌套指令文件不会预先探测：只有当前会话中一次成功的官方 read/write/edit 工具触及该目录下的文件后，DSH 才会动态加载它们——需要编辑时请在外部修改，或把该子目录作为项目加入。
        </p>
      </div>

      {flash !== null && (
        <div style={flash.kind === 'ok' ? S.ok : S.error} onClick={() => showFlash(null)} role="status">
          {flash.text}
        </div>
      )}

      {/* ── 全局 ─────────────────────────────────────────────────────── */}
      <div style={S.card}>
        <div style={S.row}>
          <strong style={{ fontSize: 13 }}>全局指令</strong>
          <span style={S.path}>
            全局链 {formatBytes(userGlobalBytes)} / {formatBytes(userGlobalBudgetBytes)}
          </span>
          <span style={{ ...S.barOuter, maxWidth: 180 }}>
            <span style={{ ...S.barInner, width: `${Math.min(100, globalRatio * 100)}%`, background: byteColor(globalRatio) }} />
          </span>
          {userGlobalOverBudget && (
            <span style={{ fontSize: 12.5, color: 'rgba(220,38,38,0.9)', fontWeight: 600 }}>
              ⚠ 超出全局链预算
            </span>
          )}
        </div>
        <div style={S.row}>
          {GLOBAL_ROOT_ORDER.map((root) => globalChip(root))}
        </div>
        {activeGlobal === null
          ? <p style={S.hint}>加载中…</p>
          : activeGlobal.readFailed === 'too-large' ? (
          <p style={S.hint}>⚠ {activeGlobalDisplay} 超过 1 MiB：加载器会整体跳过它（不计入预算），编辑器也不载入这么大的正文——请在本插件外编辑该文件。</p>
          ) : activeGlobal.readFailed === 'not-text' ? (
          <p style={S.hint}>⚠ {activeGlobalDisplay} 包含空字节或无效 UTF-8 编码：加载器会跳过它（不计入预算），编辑器拒绝载入以免损坏文件——请在本插件外处理该文件。</p>
          ) : activeGlobal.readFailed === 'failed' ? (
          <div style={S.row}>
            <p style={{ ...S.hint, margin: 0, flex: 1, minWidth: 0 }}>全局文件读取失败：{activeGlobal.readErrorMessage}</p>
            <button type="button" style={S.button} onClick={() => void loadGlobal(activeGlobalRoot)}>重试</button>
          </div>
          ) : (
          <>
            <span style={S.path}>{activeGlobalDisplay}</span>
            <textarea
              style={S.textarea}
              value={activeGlobal.draft}
              spellCheck={false}
              onChange={(event) => {
                const draft = event.target.value
                const root = activeGlobalRoot
                globalDraftRefs.current[root] = draft
                setGlobalEditors((previous) => {
                  const target = previous[root]
                  if (target === null) return previous
                  return { ...previous, [root]: { ...target, draft } }
                })
              }}
              placeholder={'## 全局偏好\n\n在这里写下希望所有会话遵守的约定，例如语言、代码风格、回复习惯……'}
            />
            {activeGlobal.conflict && conflictBanner(
              () => void loadGlobal(activeGlobalRoot),
              () => void saveGlobal(true),
            )}
            <div style={S.row}>
              <span style={S.path}>{bytesOf(activeGlobal.draft)} 字节 / {formatBytes(userGlobalBudgetBytes)} 全局链预算</span>
              <span style={{ flex: 1 }} />
              <button
                type="button"
                style={S.button}
                onClick={() => {
                  const root = activeGlobalRoot
                  setGlobalEditors((previous) => {
                    const target = previous[root]
                    if (target === null) return previous
                    globalDraftRefs.current[root] = target.content
                    return { ...previous, [root]: { ...target, draft: target.content } }
                  })
                }}
                disabled={activeGlobal.draft === activeGlobal.content}
              >还原</button>
              <button
                type="button"
                style={S.primary}
                onClick={() => void saveGlobal(false)}
                disabled={busyRef.current || activeGlobal.draft === activeGlobal.content}
              >保存</button>
            </div>
          </>
          )}
        {/* AIE-BUDGET-003: the over-limit fact must not depend on reading the
            body — surface it from the facts in every editor state. */}
        {anyGlobalOverLimit && activeGlobal?.readFailed !== 'too-large' && (
          <p style={S.hint}>⚠ 存在超过 1 MiB 的全局文件：加载器会整体跳过它（未计入全局链预算）。</p>
        )}
      </div>

      {/* ── 项目 ─────────────────────────────────────────────────────── */}
      <div style={S.card}>
        <div style={S.row}>
          <button type="button" style={{ ...S.button, border: 'none', padding: '2px 4px' }} onClick={toggleOpen}>
            {open ? '▾' : '▸'} 项目指令
          </button>
          {projects !== null && (
            <span style={S.path}>
              {usableProjects.length} 个项目
              {chain !== null ? ` · 项目链 ${formatBytes(projectBytes)} / ${formatBytes(projectBudgetBytes)}` : ''}
            </span>
          )}
          {chain !== null && projectOverBudget && (
            <span style={{ fontSize: 12.5, color: 'rgba(220,38,38,0.9)', fontWeight: 600 }}>
              ⚠ 超出项目链预算
            </span>
          )}
          <span style={{ flex: 1 }} />
          {chain !== null && (
            <span style={{ ...S.barOuter, maxWidth: 220 }}>
              <span style={{ ...S.barInner, width: `${Math.min(100, projectRatio * 100)}%`, background: byteColor(projectRatio) }} />
            </span>
          )}
        </div>

        {open && (
          projects === null
            ? <p style={S.hint}>{loadError ?? '加载中…'}</p>
            : (
          <>
            <div style={S.row}>
              <select
                style={S.select}
                value={selectedDir ?? ''}
                onChange={(event) => {
                  const dir = event.target.value
                  setSelectedDirSynced(dir === '' ? null : dir)
                  // AIE-UI-002: closing the editor invalidates its in-flight reads.
                  ++editingReqRef.current
                  setEditing(null)
                  if (dir === '') window.localStorage.removeItem(SELECTED_KEY)
                  else window.localStorage.setItem(SELECTED_KEY, dir)
                }}
              >
                {usableProjects.length === 0 && <option value="">（暂无项目）</option>}
                {usableProjects.map((entry) => (
                  <option key={entry.id} value={entry.realpath ?? entry.dir}>
                    {entry.label}（{entry.source === 'manual' ? '手动' : '自动'}）
                  </option>
                ))}
              </select>
              {selectedEntry !== null && selectedEntry !== undefined && selectedEntry.source === 'manual' && (
                <button
                  type="button"
                  style={S.button}
                  onClick={() => void removeProject(selectedEntry.id.slice('manual:'.length), selectedEntry.label)}
                >移除</button>
              )}
              <button
                type="button"
                style={S.button}
                onClick={() => {
                  void (async () => {
                    const dir = await pickDirectory()
                    if (dir !== null) void addProject(dir)
                    else say('error', '目录选择器不可用，请在下方粘贴路径。')
                  })()
                }}
              >选择目录…</button>
            </div>
            <div style={S.row}>
              <input
                style={S.input}
                value={manualDir}
                placeholder="或粘贴项目绝对路径，如 E:\path\to\project"
                onChange={(event) => setManualDir(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && manualDir.trim() !== '') void addProject(manualDir)
                }}
              />
              <button
                type="button"
                style={S.primary}
                disabled={manualDir.trim() === '' || busyRef.current}
                onClick={() => void addProject(manualDir)}
              >添加</button>
            </div>

            {chain !== null && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {chain.dirs.map((dir) => (
                  <div key={dir.absolutePath} style={{ borderTop: '1px solid rgba(128,128,128,0.2)', paddingTop: 6 }}>
                    <div style={{ ...S.path, marginBottom: 4 }}>
                      {dir.isRoot ? <strong>{dir.displayPath}（项目根）</strong> : dir.displayPath}
                    </div>
                    <div style={S.row}>
                      {dir.slots.map((slot) => {
                        const base = slot.dedupWith !== undefined
                          ? `⧉ ${slot.name}（同 ${slot.dedupWith}）`
                          : `${slot.name}${slot.bytes !== undefined ? ` · ${formatBytes(slot.bytes)}` : ''}`
                        const label = `${base}${slot.overLimit ? ' ⚠超限' : ''}${slot.notText ? ' ⚠非文本' : ''}`
                        if (slot.exists) {
                          return (
                            <button
                              key={slot.name}
                              type="button"
                              style={S.chip}
                              title={slot.overLimit
                                ? '超过 1 MiB：加载器会整体跳过该文件，不计入预算'
                                : slot.notText
                                  ? '包含空字节或无效 UTF-8 编码：加载器会跳过该文件，点击将报错并拒绝载入以防损坏'
                                  : slot.readFailed
                                    ? '读取失败：加载器无法读取该文件，不计入预算'
                                    : slot.dedupWith !== undefined ? '与同级文件内容一致，加载器已去重；编辑会破坏去重' : undefined}
                              onClick={() => void openEditor(dir.absolutePath, slot)}
                            >{label}</button>
                          )
                        }
                        return (
                          <button
                            key={slot.name}
                            type="button"
                            style={{ ...S.chip, ...S.chipNew }}
                            title={`新建 ${slot.displayPath}`}
                            onClick={() => void openEditor(dir.absolutePath, slot)}
                          >+ {slot.name}</button>
                        )
                      })}
                    </div>
                    {editing !== null && editing.dir === dir.absolutePath && (
                      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={S.path}>{editing.displayPath}{editing.exists ? '' : '（新建）'}</span>
                        <textarea
                          style={{ ...S.textarea, minHeight: 140 }}
                          value={editing.draft}
                          spellCheck={false}
                          onChange={(event) => {
                            const draft = event.target.value
                            setEditing((previous) => previous === null ? previous : { ...previous, draft })
                          }}
                        />
                        {editing.conflict && conflictBanner(() => void reloadEditing(), () => void saveEditing(true))}
                        <div style={S.row}>
                          <span style={S.path}>{bytesOf(editing.draft)} 字节</span>
                          <span style={{ flex: 1 }} />
                          <button type="button" style={S.button} onClick={() => { ++editingReqRef.current; setEditing(null) }}>关闭</button>
                          <button
                            type="button"
                            style={S.button}
                            onClick={() => setEditing((previous) => previous === null ? previous : { ...previous, draft: previous.content })}
                            disabled={editing.draft === editing.content}
                          >还原</button>
                          <button
                            type="button"
                            style={S.primary}
                            onClick={() => void saveEditing(false)}
                            disabled={editingBusyRef.current || editing.draft === editing.content}
                          >保存</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
          )
        )}
      </div>

      <p style={S.hint}>
        ⓘ 加载顺序：全局链（~/.dsh/AGENTS.md → ~/.agents/AGENTS.md）→ 项目根 → … → 工作目录，越具体的越优先；同一候选组内内容一致的文件只加载一份（⧉ 标记）；全局链与项目链各自独立适用默认 64.0 KB（65,536 字节）预算（合计最多约 128 KB，若宿主配置了自定义 maxBytes 则可能不同），超预算时较宽泛的文件先被省略。工作目录之下更深的嵌套指令只有当前会话中一次成功的官方 read/write/edit 工具触及该目录下的文件后才会被 DSH 动态加载——需要编辑时请在外部修改，或把该子目录作为项目加入。没有文件监视器：保存后新会话保证生效；已开启的会话会在下一次成功的 read/write/edit 工具操作或会话恢复后同步。
      </p>
    </div>
  )
}
