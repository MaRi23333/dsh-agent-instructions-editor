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
import { zh, type LocaleKey } from './locales.ts'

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

export type InstructionsSectionProps = PropsRuntime<'settings.section'> & InjectFace<InstructionsSectionInjected> & {
  t?: (key: LocaleKey, params?: Record<string, unknown>) => string
}

const encoder = new TextEncoder()
const bytesOf = (text: string): number => encoder.encode(text).length

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

type Translate = (key: LocaleKey, params?: Record<string, unknown>) => string

/** Tiny `{name}` fallback formatter used when the locale seat is absent (tests / SSR). */
function formatTemplate(template: string, params?: Record<string, unknown>): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined || value === null ? match : String(value)
  })
}

function makeTranslator(props: InstructionsSectionProps): Translate {
  const provided = props.t
  if (typeof provided === 'function') {
    return (key, params) => provided(key, params)
  }
  return (key, params) => formatTemplate(zh[key], params)
}

const OPEN_KEY = 'aie.projects.open'
const SELECTED_KEY = 'aie.selected.dir'

// ── scoped styles (DSH 0.3 theme tokens with light/dark fallbacks) ──────────

const STYLE_ID = 'aie-editor-styles'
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
`

let styleUsers = 0

/** Inject the scoped style sheet once (idempotent + ref-counted). */
function acquireEditorStyles(): () => void {
  if (typeof document === 'undefined' || !document.head) return () => {}
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (style === null) {
    style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = EDITOR_CSS
    document.head.appendChild(style)
  }
  styleUsers += 1
  let released = false
  return () => {
    if (released) return
    released = true
    styleUsers = Math.max(0, styleUsers - 1)
    if (styleUsers === 0 && style.parentNode !== null) style.parentNode.removeChild(style)
  }
}

function byteColor(ratio: number): string {
  if (ratio >= 1) return 'var(--dsw-alias-state-error-primary, #dc2626)'
  if (ratio >= 0.7) return 'var(--dsw-alias-state-warn-label, #d97706)'
  return 'var(--dsw-alias-state-success-primary, #16a34a)'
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
  const t = makeTranslator(props)

  const aliveRef = useRef(true)
  useEffect(() => () => { aliveRef.current = false }, [])
  useEffect(() => acquireEditorStyles(), [])

  const [projects, setProjects] = useState<ProjectsView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [open, setOpen] = useState<boolean>(() => window.localStorage.getItem(OPEN_KEY) === '1')
  const [selectedDir, setSelectedDir] = useState<string | null>(() => window.localStorage.getItem(SELECTED_KEY))
  const [chain, setChain] = useState<ChainView | null>(null)
  const [manualDir, setManualDir] = useState('')
  const [rulesOpen, setRulesOpen] = useState(false)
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
          ? t('flashGlobalSavedDiverged')
          : t('flashGlobalSaved') })
      } else if (result.conflict) {
        if (stillCurrent) {
          setGlobalEditors((previous) => {
            const target = previous[savedRoot]
            if (target === null) return previous
            return { ...previous, [savedRoot]: { ...target, conflict: true } }
          })
        }
      } else {
        say('error', result.message ?? t('saveFailed'))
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
      say('error', t('errorAbsolutePath'))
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
        showFlash({ kind: 'ok', text: t('flashProjectAdded') })
      } else if (result.conflict) {
        say('error', t('flashProjectsConflict'))
        void loadProjects(true)
      } else {
        say('error', result.message ?? t('addFailed'))
      }
    } finally {
      busyRef.current = false
      flushPendingRefresh()
    }
  }

  const removeProject = async (id: string, label: string): Promise<void> => {
    if (projects === null || busyRef.current) return
    if (!window.confirm(t('confirmRemoveProject', { label }))) return
    busyRef.current = true
    try {
      const result = await writeProjects({ op: 'remove', id }, projects.revision)
      if (!aliveRef.current) return
      if (result.ok) {
        // Invalidate any earlier in-flight `/projects` read so it cannot
        // roll back the freshly mutated view.
        ++projectsReqRef.current
        setProjects(result.view)
        showFlash({ kind: 'ok', text: t('flashProjectRemoved') })
      } else if (result.conflict) {
        say('error', t('flashProjectsConflict'))
        void loadProjects(true)
      } else {
        say('error', result.message ?? t('removeFailed'))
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
        showFlash({ kind: 'ok', text: t('flashProjectSaved', { path: editing.displayPath }) })
      } else if (result.conflict) {
        setEditing((previous) => {
          if (previous === null) return previous
          if (previous.dir !== savedTarget.dir || previous.name !== savedTarget.name) return previous
          return { ...previous, conflict: true }
        })
      } else {
        say('error', result.message ?? t('saveFailed'))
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

  const globalDirty = activeGlobal !== null && activeGlobal.draft !== activeGlobal.content
  const globalStatus = activeGlobal === null
    ? ''
    : !activeGlobal.exists
      ? globalDirty
        ? t('globalStatusAbsentDirty', { size: formatBytes(bytesOf(activeGlobal.draft)) })
        : t('globalStatusAbsentClean')
      : globalDirty
        ? t('globalStatusUnsaved', { size: formatBytes(bytesOf(activeGlobal.draft)) })
        : t('globalStatusSaved', { size: formatBytes(bytesOf(activeGlobal.draft)) })

  const editingStatus = editing === null
    ? ''
    : !editing.exists
      ? t('draftStatusNewUnsaved', { size: formatBytes(bytesOf(editing.draft)) })
      : editing.draft !== editing.content
        ? t('draftStatusUnsaved', { size: formatBytes(bytesOf(editing.draft)) })
        : t('draftStatusSaved', { size: formatBytes(bytesOf(editing.draft)) })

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
    } else if (dedupWith !== undefined) {
      parts.push(displayPath)
      parts.push(`· ${t('chipDedup', { path: dedupWith })}`)
    } else {
      parts.push(displayPath)
      if (bytes !== undefined) parts.push(t('chipBytes', { size: formatBytes(bytes) }))
    }
    if (overLimit) parts.push(t('chipOverLimit'))
    if (notText) parts.push(t('chipNotText'))
    if (dirty) parts.push('●')
    const title = overLimit
      ? t('tooltipGlobalOverLimit')
      : notText
        ? t('tooltipGlobalNotText')
        : dedupWith !== undefined
          ? t('tooltipGlobalDedup', { path: dedupWith })
          : displayPath
    const className = [
      'aie-chip',
      exists ? '' : 'aie-chip-new',
      overLimit || notText ? 'aie-chip-warn' : '',
      active ? 'aie-chip-active' : '',
    ].filter(Boolean).join(' ')
    return (
      <button
        key={root}
        type="button"
        className={className}
        title={title}
        aria-pressed={active}
        onClick={() => setActiveGlobalRoot(root)}
      >{parts.join(' ')}</button>
    )
  }

  const conflictBanner = (onReload: () => void, onOverwrite: () => void): React.ReactElement => (
    <div className="aie-conflict" role="alert">
      <span className="aie-conflict-text">{t('conflict')}</span>
      <div className="aie-conflict-actions">
        <button type="button" className="aie-btn aie-btn-secondary" onClick={onReload}>{t('reloadFromDisk')}</button>
        <button type="button" className="aie-btn aie-btn-danger" onClick={onOverwrite}>{t('overwrite')}</button>
      </div>
    </div>
  )

  return (
    <div className="aie-root">
      <header className="aie-header">
        <div className="aie-title">
          <SectionIcon size={18} />
          <h3 className="aie-heading">{t('title')}</h3>
        </div>
        <button
          type="button"
          className="aie-ghost"
          aria-expanded={rulesOpen}
          aria-controls="aie-rules-panel"
          onClick={() => setRulesOpen((previous) => !previous)}
        >{rulesOpen ? t('rulesToggleOpen') : t('rulesToggleClosed')}</button>
      </header>

      {rulesOpen && (
        <section id="aie-rules-panel" className="aie-rules" aria-label={t('rulesPanelLabel')}>
          <dl className="aie-rules-grid">
            <div className="aie-rules-row">
              <dt>{t('rulesOrderLabel')}</dt>
              <dd>{t('rulesOrderBody')}</dd>
            </div>
            <div className="aie-rules-row">
              <dt>{t('rulesBudgetLabel')}</dt>
              <dd>{t('rulesBudgetBody')}</dd>
            </div>
            <div className="aie-rules-row">
              <dt>{t('rulesSyncLabel')}</dt>
              <dd>{t('rulesSyncBody')}</dd>
            </div>
            <div className="aie-rules-row">
              <dt>{t('rulesNestedLabel')}</dt>
              <dd>{t('rulesNestedBody')}</dd>
            </div>
          </dl>
        </section>
      )}

      {flash !== null && (
        <div className={`aie-flash ${flash.kind === 'ok' ? 'aie-flash-ok' : 'aie-flash-error'}`} onClick={() => showFlash(null)} role="status">
          {flash.text}
        </div>
      )}

      {/* ── 全局 ─────────────────────────────────────────────────────── */}
      <section className="aie-surface" aria-label={t('globalTitle')}>
        <div className="aie-section-head">
          <h4 className="aie-section-title">{t('globalTitle')}</h4>
          <div className="aie-budget-wrap">
            {userGlobalOverBudget && (
              <span className="aie-warn-text" role="alert">{t('globalOverBudget')}</span>
            )}
            <span className="aie-budget-text">
              {t('globalChainBudget', { used: formatBytes(userGlobalBytes), budget: formatBytes(userGlobalBudgetBytes) })}
            </span>
            <span
              className="aie-meter"
              role="progressbar"
              aria-label={t('globalTitle')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.min(100, globalRatio * 100))}
            >
              <span className="aie-meter-fill" style={{ width: `${Math.min(100, globalRatio * 100)}%`, background: byteColor(globalRatio) }} />
            </span>
          </div>
        </div>
        <div className="aie-chip-row">
          {GLOBAL_ROOT_ORDER.map((root) => globalChip(root))}
        </div>
        {activeGlobal === null
          ? <p className="aie-hint">{t('loading')}</p>
          : activeGlobal.readFailed === 'too-large' ? (
          <p className="aie-alert aie-alert-warn">{t('tooLargeGlobalBody', { path: activeGlobalDisplay })}</p>
          ) : activeGlobal.readFailed === 'not-text' ? (
          <p className="aie-alert aie-alert-warn">{t('notTextGlobalBody', { path: activeGlobalDisplay })}</p>
          ) : activeGlobal.readFailed === 'failed' ? (
          <div className="aie-row aie-row-wrap">
            <p className="aie-alert aie-alert-danger" style={{ flex: '1 1 220px', minWidth: 0 }}>
              {t('globalReadFailed', { message: activeGlobal.readErrorMessage ?? '' })}
            </p>
            <button type="button" className="aie-btn aie-btn-secondary" onClick={() => void loadGlobal(activeGlobalRoot)}>{t('retry')}</button>
          </div>
          ) : (
          <>
            <textarea
              className="aie-textarea"
              value={activeGlobal.draft}
              spellCheck={false}
              aria-label={activeGlobalDisplay}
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
              placeholder={t('globalPlaceholder')}
            />
            {activeGlobal.conflict && conflictBanner(
              () => void loadGlobal(activeGlobalRoot),
              () => void saveGlobal(true),
            )}
            <div className="aie-editor-footer">
              <span className="aie-status">{globalStatus}</span>
              <div className="aie-actions">
                <button
                  type="button"
                  className="aie-btn aie-btn-secondary"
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
                >{t('revert')}</button>
                <button
                  type="button"
                  className="aie-btn aie-btn-primary"
                  onClick={() => void saveGlobal(false)}
                  disabled={busyRef.current || activeGlobal.draft === activeGlobal.content}
                >{t('save')}</button>
              </div>
            </div>
          </>
          )}
        {/* AIE-BUDGET-003: the over-limit fact must not depend on reading the
            body — surface it from the facts in every editor state. */}
        {anyGlobalOverLimit && activeGlobal?.readFailed !== 'too-large' && (
          <p className="aie-alert aie-alert-warn">{t('anyGlobalOverLimit')}</p>
        )}
      </section>

      {/* ── 项目 ─────────────────────────────────────────────────────── */}
      <section className="aie-surface" aria-label={t('projectsTitle')}>
        <div className="aie-section-head">
          <div className="aie-project-heading">
            <button type="button" className="aie-section-toggle" aria-expanded={open} onClick={toggleOpen}>
              <span className="aie-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
              {' '}
              <span>{t('projectsTitle')}</span>
            </button>
            {projects !== null && (
              <span className="aie-count">{t('projectCount', { count: usableProjects.length })}</span>
            )}
          </div>
          {chain !== null && (
            <div className="aie-budget-wrap">
              {projectOverBudget && (
                <span className="aie-warn-text" role="alert">{t('projectOverBudget')}</span>
              )}
              <span className="aie-budget-text">
                {t('projectChainBudget', { used: formatBytes(projectBytes), budget: formatBytes(projectBudgetBytes) })}
              </span>
              <span
                className="aie-meter"
                role="progressbar"
                aria-label={t('projectsTitle')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.min(100, projectRatio * 100))}
              >
                <span className="aie-meter-fill" style={{ width: `${Math.min(100, projectRatio * 100)}%`, background: byteColor(projectRatio) }} />
              </span>
            </div>
          )}
        </div>

        {open && (
          projects === null
            ? <p className="aie-hint">{loadError ?? t('loading')}</p>
            : (
          <>
            <div className="aie-toolbar-row">
              <select
                className="aie-select"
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
                {usableProjects.length === 0 && <option value="">{t('noProjects')}</option>}
                {usableProjects.map((entry) => (
                  <option key={entry.id} value={entry.realpath ?? entry.dir}>
                    {t('projectOption', { label: entry.label, source: entry.source === 'manual' ? t('sourceManual') : t('sourceAuto') })}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="aie-btn aie-btn-secondary aie-toolbar-btn"
                onClick={() => {
                  void (async () => {
                    const dir = await pickDirectory()
                    if (dir !== null) void addProject(dir)
                    else say('error', t('flashPickerUnavailable'))
                  })()
                }}
              >{t('chooseDirectory')}</button>
              {selectedEntry !== null && selectedEntry !== undefined && selectedEntry.source === 'manual' && (
                <button
                  type="button"
                  className="aie-btn aie-btn-secondary"
                  onClick={() => void removeProject(selectedEntry.id.slice('manual:'.length), selectedEntry.label)}
                >{t('remove')}</button>
              )}
            </div>
            <div className="aie-toolbar-row">
              <input
                className="aie-input"
                value={manualDir}
                placeholder={t('manualPathPlaceholder')}
                onChange={(event) => setManualDir(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && manualDir.trim() !== '') void addProject(manualDir)
                }}
              />
              <button
                type="button"
                className="aie-btn aie-btn-secondary aie-toolbar-btn"
                disabled={manualDir.trim() === '' || busyRef.current}
                onClick={() => void addProject(manualDir)}
              >{t('add')}</button>
            </div>

            {chain !== null && (
              <div className="aie-chain">
                {chain.dirs.map((dir) => (
                  <div key={dir.absolutePath} className="aie-dir">
                    <div className="aie-dir-head">
                      <span className="aie-dir-path">{dir.displayPath}</span>
                      {dir.isRoot && <span className="aie-badge">{t('projectRootBadge')}</span>}
                    </div>
                    <div className="aie-chip-row">
                      {dir.slots.map((slot) => {
                        const base = slot.dedupWith !== undefined
                          ? t('slotDedup', { name: slot.name, other: slot.dedupWith })
                          : slot.bytes !== undefined
                            ? t('slotWithBytes', { name: slot.name, size: formatBytes(slot.bytes) })
                            : slot.name
                        const label = `${base}${slot.overLimit ? ` ${t('chipOverLimit')}` : ''}${slot.notText ? ` ${t('chipNotText')}` : ''}`
                        const activeSlot = editing !== null && editing.dir === dir.absolutePath && editing.name === slot.name
                        if (slot.exists) {
                          const slotClass = [
                            'aie-chip',
                            slot.overLimit || slot.notText ? 'aie-chip-warn' : '',
                            activeSlot ? 'aie-chip-active' : '',
                          ].filter(Boolean).join(' ')
                          return (
                            <button
                              key={slot.name}
                              type="button"
                              className={slotClass}
                              title={slot.overLimit
                                ? t('tooltipSlotOverLimit')
                                : slot.notText
                                  ? t('tooltipSlotNotText')
                                  : slot.readFailed
                                    ? t('tooltipSlotReadFailed')
                                    : slot.dedupWith !== undefined ? t('tooltipSlotDedup') : undefined}
                              onClick={() => void openEditor(dir.absolutePath, slot)}
                            >{label}</button>
                          )
                        }
                        return (
                          <button
                            key={slot.name}
                            type="button"
                            className={`aie-chip aie-chip-new${activeSlot ? ' aie-chip-active' : ''}`}
                            title={t('newFileTitle', { path: slot.displayPath })}
                            onClick={() => void openEditor(dir.absolutePath, slot)}
                          >+ {slot.name}</button>
                        )
                      })}
                    </div>
                    {editing !== null && editing.dir === dir.absolutePath && (
                      <div className="aie-inline-editor">
                        <div className="aie-inline-head">
                          <div className="aie-inline-path">
                            <span className="aie-mono">{editing.displayPath}</span>
                            {!editing.exists && <span className="aie-badge">{t('newTag')}</span>}
                          </div>
                          <button
                            type="button"
                            className="aie-btn aie-btn-ghost"
                            onClick={() => {
                              ++editingReqRef.current
                              setEditing(null)
                            }}
                          >{t('close')}</button>
                        </div>
                        <textarea
                          className="aie-textarea aie-textarea-project"
                          value={editing.draft}
                          spellCheck={false}
                          aria-label={editing.displayPath}
                          onChange={(event) => {
                            const draft = event.target.value
                            setEditing((previous) => previous === null ? previous : { ...previous, draft })
                          }}
                        />
                        {editing.conflict && conflictBanner(() => void reloadEditing(), () => void saveEditing(true))}
                        <div className="aie-editor-footer">
                          <span className="aie-status">{editingStatus}</span>
                          <div className="aie-actions">
                            <button
                              type="button"
                              className="aie-btn aie-btn-secondary"
                              onClick={() => setEditing((previous) => previous === null ? previous : { ...previous, draft: previous.content })}
                              disabled={editing.draft === editing.content}
                            >{t('revert')}</button>
                            <button
                              type="button"
                              className="aie-btn aie-btn-primary"
                              onClick={() => void saveEditing(false)}
                              disabled={editingBusyRef.current || editing.draft === editing.content}
                            >{t('save')}</button>
                          </div>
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
      </section>
    </div>
  )
}
