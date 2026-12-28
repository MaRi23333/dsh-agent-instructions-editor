/**
 * AIE-SETTINGS-020-001 regression coverage.
 *
 * The service below is the real dsh-settings SettingsForms prototype. Only
 * the profile/config-editor persistence seam is in-memory, so this exercises
 * the shipped schema projection, replace(), and revision/CAS checks without
 * touching a user's DSH_HOME or settings file.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { execSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { SettingsForms } from '@deepseek-ai/dsh-settings'
import { apply, Config, name } from '../src/index.ts'

type JsonObject = Record<string, unknown>
type AdmittedPeer = { principal?: { kind?: unknown } }
type Route = (req: IncomingMessage, res: ServerResponse, peer?: AdmittedPeer) => Promise<void>

interface Entry {
  id: string
  options: { id: string; config: JsonObject }
  fiber: {
    uid: string
    state: number
    runtime: { Config: typeof Config }
    config: JsonObject
    ctx: Record<string, unknown>
  }
}

interface Harness {
  entry: Entry
  settings: SettingsForms
  routes: Map<string, Route>
  routeSpecs: Map<string, JsonObject>
}

const clone = <T>(value: T): T => structuredClone(value)

class CapturedResponse {
  statusCode = 0
  headers: Record<string, string | number> = {}
  body = ''

  writeHead(status: number, headers: Record<string, string | number>): this {
    this.statusCode = status
    this.headers = headers
    return this
  }

  end(body?: unknown): this {
    this.body = body === undefined ? '' : String(body)
    return this
  }
}

function request(
  route: string,
  method: string,
  body: JsonObject | undefined,
  headers: Record<string, string> = {},
): { req: IncomingMessage; res: CapturedResponse } {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')])
  const req = Object.assign(stream, {
    method,
    url: route,
    headers: { host: '127.0.0.1:39123', ...headers },
  }) as unknown as IncomingMessage
  return { req, res: new CapturedResponse() }
}

async function invokePath(
  harness: Harness,
  routePath: string,
  method: string,
  body?: JsonObject,
  headers?: Record<string, string>,
  peer?: AdmittedPeer,
): Promise<{ status: number; body: JsonObject }> {
  const pathname = routePath.split('?')[0]
  const route = harness.routes.get(pathname)
  assert.ok(route, `apply() must register ${pathname}`)
  const pair = request(routePath, method, body, headers)
  await route(pair.req, pair.res as unknown as ServerResponse, peer)
  assert.notEqual(pair.res.statusCode, 0, 'route must send a response')
  return { status: pair.res.statusCode, body: JSON.parse(pair.res.body) as JsonObject }
}

async function invoke(harness: Harness, method: string, body?: JsonObject, headers?: Record<string, string>): Promise<{ status: number; body: JsonObject }> {
  return invokePath(harness, '/agent-instructions/api/projects', method, body, headers)
}

function projectEntries(body: JsonObject): Array<JsonObject> {
  assert.ok(Array.isArray(body.projects))
  return body.projects as Array<JsonObject>
}

function canonicalPath(target: unknown): string {
  assert.equal(typeof target, 'string', `expected path string, got ${typeof target}`)
  const resolved = realpathSync.native(target as string)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function sameCanonicalPath(actual: unknown, expected: string): boolean {
  if (typeof actual !== 'string' || actual === '') return false
  try {
    return canonicalPath(actual) === canonicalPath(expected)
  } catch {
    return false
  }
}

function assertSamePath(actual: unknown, expected: string, message?: string): void {
  assert.equal(canonicalPath(actual), canonicalPath(expected), message)
}

function windowsShortPath(target: string): string | null {
  if (process.platform !== 'win32' || target.includes('"') || target.includes('%')) return null
  try {
    const out = execSync(`for %I in ("${target}") do @echo %~sI`, {
      shell: 'cmd.exe',
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return out !== '' && existsSync(out) ? out : null
  } catch {
    return null
  }
}

function manualEntry(body: JsonObject, id: string): JsonObject | undefined {
  return projectEntries(body).find((entry) => entry.id === `manual:${id}`)
}

interface HarnessMocks {
  workspaceRegistry?: unknown
  sessionQuery?: unknown
}

async function createHarness(home: string, initial: Record<string, string>, mocks: HarnessMocks = {}): Promise<Harness> {
  const initialConfig = { manualProjects: clone(initial) }
  const entry: Entry = {
    id: 'fiber-entry-1',
    options: { id: name, config: clone(initialConfig) },
    fiber: {
      uid: 'fiber-uid-1',
      state: 2,
      runtime: { Config },
      config: clone(initialConfig),
      ctx: {},
    },
  }

  const configEditor = {
    entries: () => [entry],
    configuration: () => [{ entry, inherited: {}, override: clone(entry.options.config) }],
    edit: async (_entry: Entry, change: (current: JsonObject, inherited: JsonObject) => JsonObject) => {
      const next = change(clone(entry.options.config), {})
      entry.options.config = clone(next)
      entry.fiber.config = clone(next)
    },
    documentPath: path.join(home, 'profile.json'),
  }

  // Use the actual dsh-settings implementation; this is only its documented
  // profile/config-editor persistence seam, isolated to the temp fixture.
  const ownerContext = {
    configEditor,
    emit: () => {},
    effect: () => {},
  }
  const settings = Object.assign(Object.create(SettingsForms.prototype), {
    ownerContext,
    revisions: new Map(),
    presentations: new Map(),
    closed: false,
    scheduled: false,
  }) as SettingsForms

  const routes = new Map<string, Route>()
  const routeSpecs = new Map<string, JsonObject>()
  const webServer = {
    register: (spec: { path: string; auth?: string; handler: Route }) => {
      routes.set(spec.path, spec.handler)
      routeSpecs.set(spec.path, spec as unknown as JsonObject)
      return () => {
        routes.delete(spec.path)
        routeSpecs.delete(spec.path)
      }
    },
  }
  const ctx = {
    fiber: entry.fiber,
    inject: (services: string[], callback: (serviceContext: Record<string, unknown>) => void) => {
      const service = services[0]
      if (service === 'settings') callback({ settings })
      else if (service === 'configEditor') callback({ configEditor })
      else if (service === 'webServer') callback({ webServer, effect: (effect: () => unknown) => effect() })
      else if (service === 'workspaceRegistry' && mocks.workspaceRegistry !== undefined) callback({ workspaceRegistry: mocks.workspaceRegistry, effect: (effect: () => unknown) => effect() })
      else if (service === 'sessionQuery' && mocks.sessionQuery !== undefined) callback({ sessionQuery: mocks.sessionQuery, effect: (effect: () => unknown) => effect() })
    },
    effect: (effect: () => unknown) => effect(),
  }

  apply(ctx as never, { manualProjects: clone(initial) })
  assert.ok(routes.has('/agent-instructions/api/projects'))
  return { entry, settings, routes, routeSpecs }
}

interface FixtureHomes {
  dshHome: string
  agentsHome: string
}

async function withFixture(
  initial: Record<string, string>,
  callback: (root: string, harness: Harness, dirs: Record<string, string>, homes: FixtureHomes) => Promise<void>,
  mocks: HarnessMocks = {},
): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aie-settings-compat-'))
  const home = path.join(root, 'dsh-home')
  const agentsHome = path.join(root, 'agents-home')
  const dirs = {
    existing: path.join(root, 'existing-project'),
    other: path.join(root, 'other-project'),
    added: path.join(root, 'added-project'),
  }
  await mkdir(home, { recursive: true })
  await mkdir(agentsHome, { recursive: true })
  await Promise.all(Object.values(dirs).map((dir) => mkdir(dir, { recursive: true })))
  const previousHome = process.env.DSH_HOME
  const previousAgentsHome = process.env.DSH_AGENTS_HOME
  process.env.DSH_HOME = home
  process.env.DSH_AGENTS_HOME = agentsHome
  try {
    const harness = await createHarness(home, initial, mocks)
    await callback(root, harness, dirs, { dshHome: home, agentsHome })
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousAgentsHome === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = previousAgentsHome
    await rm(root, { recursive: true, force: true })
  }
}

const API = '/agent-instructions/api'
const KB = 1024

test('official SettingsForms exposes the volatile manual-project contract and numeric revision', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const schema = Config.toJSON() as { uid?: number; dict?: Record<string, unknown>; refs?: Record<string, { dict?: Record<string, unknown>; meta?: { volatile?: boolean } }> }
    const rootSchema = schema.refs?.[String(schema.uid)] ?? schema
    const manualRef = rootSchema.dict?.manualProjects
    const manualSchema = typeof manualRef === 'number' ? schema.refs?.[String(manualRef)] : manualRef as { meta?: { volatile?: boolean } } | undefined
    assert.equal(manualSchema?.meta?.volatile, true)

    const [descriptor] = harness.settings.describe()
    assert.ok(descriptor)
    assert.equal(typeof descriptor.revision, 'number')
    assert.deepEqual((descriptor.value as JsonObject).manualProjects, { existing: dirs.existing })
    assert.match(JSON.stringify(descriptor.schema), /manualProjects/)

    await harness.settings.replace(name, { manualProjects: { existing: dirs.existing, second: dirs.other } }, descriptor.revision)
    const after = harness.settings.describe()[0]
    assert.equal(typeof after.revision, 'number')
    assert.deepEqual((after.value as JsonObject).manualProjects, { existing: dirs.existing, second: dirs.other })
  })
})

test('apply projects route round-trips manual entries and preserves CAS/security boundaries', async () => {
  await withFixture({ existing: '', other: '' }, async (_root, harness, dirs) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing, other: dirs.other }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing, other: dirs.other }

    const initial = await invoke(harness, 'GET')
    assert.equal(initial.status, 200)
    assert.ok(manualEntry(initial.body, 'existing'))
    assert.ok(manualEntry(initial.body, 'other'))
    assert.equal(typeof initial.body.revision, 'number')
    const initialRevision = initial.body.revision as number

    // Windows accepts case-variant paths, while fs.realpath() returns the
    // filesystem's canonical spelling. Exercise that boundary explicitly and
    // compare the route result with the same canonical value it stores.
    const addedInput = process.platform === 'win32'
      ? path.join(path.dirname(dirs.added), path.basename(dirs.added).toUpperCase())
      : dirs.added
    const canonicalAdded = await realpath(addedInput)
    if (process.platform === 'win32') assert.notEqual(addedInput, canonicalAdded)

    const added = await invoke(harness, 'POST', { op: 'add', dir: addedInput, expectedRevision: initialRevision }, { 'content-type': 'application/json' })
    assert.equal(added.status, 200, JSON.stringify(added.body))
    const addedEntry = projectEntries(added.body).find((entry) => entry.dir === canonicalAdded)
    assert.ok(addedEntry)
    assert.equal(addedEntry.dir, canonicalAdded)
    const addedId = String(addedEntry.id).replace(/^manual:/, '')
    assert.ok(manualEntry(added.body, 'existing'))
    assert.ok(manualEntry(added.body, 'other'))
    const afterAddRevision = added.body.revision as number
    assert.notEqual(afterAddRevision, initialRevision)

    const afterAddRead = await invoke(harness, 'GET')
    assert.equal(afterAddRead.status, 200)
    assert.ok(manualEntry(afterAddRead.body, addedId))
    assert.ok(manualEntry(afterAddRead.body, 'existing'))
    assert.ok(manualEntry(afterAddRead.body, 'other'))

    const removed = await invoke(harness, 'POST', { op: 'remove', id: addedId, expectedRevision: afterAddRevision }, { 'content-type': 'application/json' })
    assert.equal(removed.status, 200)
    assert.equal(manualEntry(removed.body, addedId), undefined)
    assert.ok(manualEntry(removed.body, 'existing'))
    assert.ok(manualEntry(removed.body, 'other'))

    const afterRemoveRead = await invoke(harness, 'GET')
    assert.equal(afterRemoveRead.status, 200)
    assert.equal(manualEntry(afterRemoveRead.body, addedId), undefined, 'removed keys must not resurrect')
    assert.ok(manualEntry(afterRemoveRead.body, 'existing'))
    assert.ok(manualEntry(afterRemoveRead.body, 'other'))

    const stale = await invoke(harness, 'POST', { op: 'add', dir: addedInput, expectedRevision: initialRevision }, { 'content-type': 'application/json' })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.error, 'conflict')

    const missingRevision = await invoke(harness, 'POST', { op: 'remove', id: 'existing' }, { 'content-type': 'application/json' })
    assert.equal(missingRevision.status, 400)
    assert.equal(missingRevision.body.error, 'revision-required')

    const invalidHost = await invoke(harness, 'POST', { op: 'remove', id: 'existing', expectedRevision: afterRemoveRead.body.revision }, { 'content-type': 'application/json', host: 'attacker.invalid' })
    assert.equal(invalidHost.status, 403)
    assert.equal(invalidHost.body.error, 'host-not-allowed')

    const crossOrigin = await invoke(harness, 'POST', { op: 'remove', id: 'existing', expectedRevision: afterRemoveRead.body.revision }, { 'content-type': 'application/json', origin: 'http://127.0.0.1:39124' })
    assert.equal(crossOrigin.status, 403)
    assert.equal(crossOrigin.body.error, 'cross-origin-forbidden')
  })
})

// ── DSH 0.3 adaptation: auth policy, dual globals, dual-chain budgets ──────

test('all three API routes explicitly declare auth: required', async () => {
  await withFixture({}, async (_root, harness) => {
    for (const routePath of [`${API}/projects`, `${API}/chain`, `${API}/file`]) {
      const spec = harness.routeSpecs.get(routePath)
      assert.ok(spec, `${routePath} must be registered`)
      assert.equal(spec.kind, 'exact')
      assert.equal(spec.auth, 'required')
    }
  })
})

test('/projects exposes both global roots, independent global budget and dedup metadata', async () => {
  await withFixture({}, async (_root, harness, _dirs, homes) => {
    const dshText = '# dsh global'
    const agentsText = '# agents global'
    await writeFile(path.join(homes.dshHome, 'AGENTS.md'), dshText, 'utf8')
    await writeFile(path.join(homes.agentsHome, 'AGENTS.md'), agentsText, 'utf8')

    const initial = await invoke(harness, 'GET')
    assert.equal(initial.status, 200)
    assert.equal(initial.body.home, '$DSH_HOME')
    assert.equal(initial.body.agentsHome, '$DSH_AGENTS_HOME')
    assert.equal(initial.body.budgetBytes, 65536)
    const globals = initial.body.globals as JsonObject[]
    assert.equal(globals.length, 2)
    assert.deepEqual(globals.map((file) => file.root), ['dsh', 'agents'])
    assert.equal(globals[0].displayPath, '$DSH_HOME/AGENTS.md')
    assert.equal(globals[1].displayPath, '$DSH_AGENTS_HOME/AGENTS.md')
    assert.equal(globals[0].exists, true)
    assert.equal(globals[1].exists, true)
    assert.equal(globals[0].dedupWith, undefined)
    assert.equal(globals[1].dedupWith, undefined)
    assert.equal(initial.body.userGlobalBytes, Buffer.byteLength(dshText) + Buffer.byteLength(agentsText))
    assert.equal(initial.body.userGlobalBudgetBytes, 65536)
    assert.equal(initial.body.userGlobalOverBudget, false)
    const legacyGlobal = initial.body.global as JsonObject
    assert.equal(path.resolve(String(legacyGlobal.absolutePath)), path.resolve(homes.dshHome, 'AGENTS.md'))
    assert.equal(legacyGlobal.displayPath, '$DSH_HOME/AGENTS.md')
    assert.equal(legacyGlobal.exists, true)

    // Identical trimmed content across roots dedups agents against dsh and
    // counts the bytes only once.
    const sameDsh = '  # same global  '
    const sameAgents = '# same global\n'
    await writeFile(path.join(homes.dshHome, 'AGENTS.md'), sameDsh, 'utf8')
    await writeFile(path.join(homes.agentsHome, 'AGENTS.md'), sameAgents, 'utf8')
    const dedup = await invoke(harness, 'GET')
    assert.equal(dedup.status, 200)
    const dedupGlobals = dedup.body.globals as JsonObject[]
    assert.equal(dedupGlobals[0].dedupWith, undefined)
    assert.equal(dedupGlobals[1].dedupWith, dedupGlobals[0].displayPath)
    assert.equal(dedupGlobals[1].dedupWith, '$DSH_HOME/AGENTS.md')
    assert.equal(dedup.body.userGlobalBytes, Buffer.byteLength(sameDsh))
    assert.equal(dedup.body.userGlobalOverBudget, false)
  })
})

test('/chain reports independent dual-chain budgets and flags only the over-budget chain', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs, homes) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const dirReal = await realpath(dirs.existing)
    const chainPath = `${API}/chain?dir=${encodeURIComponent(dirReal)}`
    const dshGlobal = path.join(homes.dshHome, 'AGENTS.md')
    const projectGlobal = path.join(dirs.existing, 'AGENTS.md')

    // 40 KB global + 40 KB project -> neither chain exceeds its own 64 KB budget.
    await writeFile(dshGlobal, 'g'.repeat(40 * KB), 'utf8')
    await writeFile(projectGlobal, 'p'.repeat(40 * KB), 'utf8')
    const balanced = await invokePath(harness, chainPath, 'GET')
    assert.equal(balanced.status, 200, JSON.stringify(balanced.body))
    assert.equal(balanced.body.userGlobalBytes, 40 * KB)
    assert.equal(balanced.body.projectBytes, 40 * KB)
    assert.equal(balanced.body.userGlobalBudgetBytes, 65536)
    assert.equal(balanced.body.projectBudgetBytes, 65536)
    assert.equal(balanced.body.userGlobalOverBudget, false)
    assert.equal(balanced.body.projectOverBudget, false)
    assert.equal(balanced.body.combinedBudgetBytes, 131072)
    assert.equal(balanced.body.totalBytes, 80 * KB)
    assert.equal(balanced.body.budgetBytes, 65536)
    assert.equal((balanced.body.globals as JsonObject[]).length, 2)
    const globalFacts = balanced.body.global as JsonObject
    assert.equal(globalFacts.exists, true)
    assert.equal(globalFacts.bytes, 40 * KB)
    assert.equal(globalFacts.overLimit, false)

    // 70 KB global + 10 KB project -> only the global chain is over budget.
    await writeFile(dshGlobal, 'g'.repeat(70 * KB), 'utf8')
    await writeFile(projectGlobal, 'p'.repeat(10 * KB), 'utf8')
    const globalOver = await invokePath(harness, chainPath, 'GET')
    assert.equal(globalOver.status, 200, JSON.stringify(globalOver.body))
    assert.equal(globalOver.body.userGlobalBytes, 70 * KB)
    assert.equal(globalOver.body.projectBytes, 10 * KB)
    assert.equal(globalOver.body.userGlobalOverBudget, true)
    assert.equal(globalOver.body.projectOverBudget, false)
    assert.equal(globalOver.body.totalBytes, 80 * KB)

    // 10 KB global + 70 KB project -> only the project chain is over budget.
    await writeFile(dshGlobal, 'g'.repeat(10 * KB), 'utf8')
    await writeFile(projectGlobal, 'p'.repeat(70 * KB), 'utf8')
    const projectOver = await invokePath(harness, chainPath, 'GET')
    assert.equal(projectOver.status, 200, JSON.stringify(projectOver.body))
    assert.equal(projectOver.body.userGlobalBytes, 10 * KB)
    assert.equal(projectOver.body.projectBytes, 70 * KB)
    assert.equal(projectOver.body.userGlobalOverBudget, false)
    assert.equal(projectOver.body.projectOverBudget, true)
    assert.equal(projectOver.body.totalBytes, 80 * KB)
  })
})

test('/file reads and writes both global roots independently with an mtime conflict fence', async () => {
  await withFixture({}, async (_root, harness, _dirs, homes) => {
    const filePath = `${API}/file`
    const dshUrl = `${filePath}?${new URLSearchParams({ scope: 'global', name: 'AGENTS.md' })}`
    const agentsUrl = `${filePath}?${new URLSearchParams({ scope: 'global', root: 'agents', name: 'AGENTS.md' })}`

    // Absent initially; default root is dsh.
    const absentDsh = await invokePath(harness, dshUrl, 'GET')
    assert.equal(absentDsh.status, 200)
    assert.equal(absentDsh.body.exists, false)
    assert.equal(absentDsh.body.displayPath, '$DSH_HOME/AGENTS.md')
    const absentAgents = await invokePath(harness, agentsUrl, 'GET')
    assert.equal(absentAgents.status, 200)
    assert.equal(absentAgents.body.exists, false)
    assert.equal(absentAgents.body.displayPath, '$DSH_AGENTS_HOME/AGENTS.md')

    // Create agents-global only; dsh-global stays absent.
    const wroteAgents = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'agents', name: 'AGENTS.md', content: '# agents only', expectedMtimeMs: null,
    }, { 'content-type': 'application/json' })
    assert.equal(wroteAgents.status, 200, JSON.stringify(wroteAgents.body))
    assert.equal(wroteAgents.body.displayPath, '$DSH_AGENTS_HOME/AGENTS.md')
    assert.equal(await readFile(path.join(homes.agentsHome, 'AGENTS.md'), 'utf8'), '# agents only')
    await assert.rejects(readFile(path.join(homes.dshHome, 'AGENTS.md'), 'utf8'))

    // Create dsh-global independently.
    const wroteDsh = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'dsh', name: 'AGENTS.md', content: '# dsh only', expectedMtimeMs: null,
    }, { 'content-type': 'application/json' })
    assert.equal(wroteDsh.status, 200, JSON.stringify(wroteDsh.body))
    assert.equal(wroteDsh.body.displayPath, '$DSH_HOME/AGENTS.md')
    assert.equal(await readFile(path.join(homes.dshHome, 'AGENTS.md'), 'utf8'), '# dsh only')
    assert.equal(await readFile(path.join(homes.agentsHome, 'AGENTS.md'), 'utf8'), '# agents only')

    const agentsRead = await invokePath(harness, agentsUrl, 'GET')
    assert.equal(agentsRead.status, 200)
    assert.equal(agentsRead.body.content, '# agents only')
    const agentsMtime = agentsRead.body.mtimeMs as number
    assert.equal(typeof agentsMtime, 'number')

    // Stale mtime conflicts (409) without touching either file.
    const conflict = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'agents', name: 'AGENTS.md', content: '# stale', expectedMtimeMs: agentsMtime - 5000,
    }, { 'content-type': 'application/json' })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error, 'conflict')
    assert.equal(await readFile(path.join(homes.agentsHome, 'AGENTS.md'), 'utf8'), '# agents only')

    // Fresh mtime succeeds on agents only.
    const updated = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'agents', name: 'AGENTS.md', content: '# agents updated', expectedMtimeMs: agentsMtime,
    }, { 'content-type': 'application/json' })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.equal(await readFile(path.join(homes.agentsHome, 'AGENTS.md'), 'utf8'), '# agents updated')
    assert.equal(await readFile(path.join(homes.dshHome, 'AGENTS.md'), 'utf8'), '# dsh only')

    const dshDefault = await invokePath(harness, dshUrl, 'GET')
    assert.equal(dshDefault.status, 200)
    assert.equal(dshDefault.body.content, '# dsh only')
    const dshExplicit = await invokePath(harness, `${filePath}?${new URLSearchParams({ scope: 'global', root: 'dsh', name: 'AGENTS.md' })}`, 'GET')
    assert.equal(dshExplicit.status, 200)
    assert.equal(dshExplicit.body.content, '# dsh only')
  })
})

test('/file global scope rejects invalid root, dir, non-editable names and project-scope root', async () => {
  await withFixture({}, async (_root, harness) => {
    const filePath = `${API}/file`
    const getCases: Record<string, string>[] = [
      { scope: 'global', name: 'AGENTS.md', root: 'foo' },
      { scope: 'global', name: 'AGENTS.md', root: 'CLAUDE' },
      { scope: 'global', name: 'AGENTS.md', dir: '/tmp' },
      { scope: 'global', name: 'CLAUDE.md' },
      { scope: 'global', name: '../AGENTS.md' },
      { scope: 'global', name: 'foo.md' },
      { scope: 'project', name: 'AGENTS.md', dir: '/tmp', root: 'agents' },
    ]
    for (const params of getCases) {
      const res = await invokePath(harness, `${filePath}?${new URLSearchParams(params).toString()}`, 'GET')
      assert.equal(res.status, 400, `${JSON.stringify(params)} -> ${JSON.stringify(res.body)}`)
    }
    const postCases: JsonObject[] = [
      { scope: 'global', name: 'AGENTS.md', root: 'foo', content: 'x', expectedMtimeMs: null },
      { scope: 'global', name: 'AGENTS.md', dir: '/tmp', content: 'x', expectedMtimeMs: null },
      { scope: 'global', name: 'CLAUDE.md', content: 'x', expectedMtimeMs: null },
      { scope: 'global', name: '../AGENTS.md', content: 'x', expectedMtimeMs: null },
      { scope: 'global', name: 'foo.md', content: 'x', expectedMtimeMs: null },
      { scope: 'project', name: 'AGENTS.md', dir: '/tmp', root: 'dsh', content: 'x', expectedMtimeMs: null },
    ]
    for (const body of postCases) {
      const res = await invokePath(harness, filePath, 'POST', body, { 'content-type': 'application/json' })
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${JSON.stringify(res.body)}`)
    }
  })
})

test('/file returns 400 not-text for NUL-byte and invalid-UTF-8 files', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs, homes) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const filePath = `${API}/file`

    await writeFile(path.join(homes.dshHome, 'AGENTS.md'), Buffer.from([0x23, 0x20, 0x00, 0x6e, 0x75, 0x6c]))
    const nul = await invokePath(harness, `${filePath}?${new URLSearchParams({ scope: 'global', root: 'dsh', name: 'AGENTS.md' })}`, 'GET')
    assert.equal(nul.status, 400)
    assert.equal(nul.body.error, 'not-text')
    assert.match(String(nul.body.message), /UTF-8/)

    await writeFile(path.join(homes.agentsHome, 'AGENTS.md'), Buffer.from([0xc3, 0x28]))
    const invalid = await invokePath(harness, `${filePath}?${new URLSearchParams({ scope: 'global', root: 'agents', name: 'AGENTS.md' })}`, 'GET')
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.error, 'not-text')

    const dirReal = await realpath(dirs.existing)
    await writeFile(path.join(dirs.existing, 'AGENTS.md'), Buffer.from([0x23, 0x20, 0x00, 0x70]))
    const project = await invokePath(harness, `${filePath}?${new URLSearchParams({ scope: 'project', dir: dirReal, name: 'AGENTS.md' })}`, 'GET')
    assert.equal(project.status, 400)
    assert.equal(project.body.error, 'not-text')
  })
})

test('/file POST rejects NUL-byte content as not-text and writes nothing to disk', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs, homes) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const filePath = `${API}/file`
    const dirReal = await realpath(dirs.existing)
    const globalTarget = path.join(homes.dshHome, 'AGENTS.md')
    const projectTarget = path.join(dirs.existing, 'AGENTS.md')

    const globalRejected = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'dsh', name: 'AGENTS.md', content: '# bad\0global', expectedMtimeMs: null,
    }, { 'content-type': 'application/json' })
    assert.equal(globalRejected.status, 400)
    assert.equal(globalRejected.body.error, 'not-text')
    assert.equal(globalRejected.body.message, '内容包含空字节，无法作为文本指令文件写入。')
    await assert.rejects(readFile(globalTarget, 'utf8'))

    const projectRejected = await invokePath(harness, filePath, 'POST', {
      scope: 'project', dir: dirReal, name: 'AGENTS.md', content: '# bad\0project', expectedMtimeMs: null,
    }, { 'content-type': 'application/json' })
    assert.equal(projectRejected.status, 400)
    assert.equal(projectRejected.body.error, 'not-text')
    await assert.rejects(readFile(projectTarget, 'utf8'))

    // Existing content must remain untouched when a NUL write is refused.
    await writeFile(globalTarget, '# original', 'utf8')
    const readBack = await invokePath(harness, `${filePath}?${new URLSearchParams({ scope: 'global', root: 'dsh', name: 'AGENTS.md' })}`, 'GET')
    const overwriteRejected = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'dsh', name: 'AGENTS.md', content: '\0', expectedMtimeMs: readBack.body.mtimeMs,
    }, { 'content-type': 'application/json' })
    assert.equal(overwriteRejected.status, 400)
    assert.equal(overwriteRejected.body.error, 'not-text')
    assert.equal(await readFile(globalTarget, 'utf8'), '# original')
  })
})

test('/file POST refuses to overwrite an existing NUL-byte global AGENTS.md even with a matching mtime', async () => {
  await withFixture({}, async (_root, harness, _dirs, homes) => {
    const filePath = `${API}/file`
    const globalTarget = path.join(homes.dshHome, 'AGENTS.md')
    const original = Buffer.from([0x23, 0, 0x61])
    await writeFile(globalTarget, original)
    const exactMtime = (await stat(globalTarget)).mtimeMs

    const rejected = await invokePath(harness, filePath, 'POST', {
      scope: 'global', root: 'dsh', name: 'AGENTS.md', content: '# clean overwrite', expectedMtimeMs: exactMtime,
    }, { 'content-type': 'application/json' })
    assert.equal(rejected.status, 400, JSON.stringify(rejected.body))
    assert.equal(rejected.body.error, 'not-text')
    assert.deepEqual(await readFile(globalTarget), original, 'binary file bytes must be completely unchanged')
  })
})

test('/file POST refuses to overwrite an existing invalid-UTF-8 project AGENTS.md even with a matching mtime', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const filePath = `${API}/file`
    const dirReal = await realpath(dirs.existing)
    const projectTarget = path.join(dirs.existing, 'AGENTS.md')
    const original = Buffer.from([0xff, 0xfe, 0x23])
    await writeFile(projectTarget, original)
    const exactMtime = (await stat(projectTarget)).mtimeMs

    const rejected = await invokePath(harness, filePath, 'POST', {
      scope: 'project', dir: dirReal, name: 'AGENTS.md', content: '# clean overwrite', expectedMtimeMs: exactMtime,
    }, { 'content-type': 'application/json' })
    assert.equal(rejected.status, 400, JSON.stringify(rejected.body))
    assert.equal(rejected.body.error, 'not-text')
    assert.deepEqual(await readFile(projectTarget), original, 'invalid-UTF-8 file bytes must be completely unchanged')
  })
})

// ── explicit owner peer guard (DSH 0.3 WebServer third argument) ───────────

test('all three routes accept owner and legacy undefined peers but reject non-owner peers with 403 owner-required', async () => {
  await withFixture({ existing: '' }, async (_root, harness, dirs) => {
    harness.entry.options.config.manualProjects = { existing: dirs.existing }
    harness.entry.fiber.config.manualProjects = { existing: dirs.existing }
    const dirReal = await realpath(dirs.existing)
    const routes: Array<{ path: string; method: string }> = [
      { path: `${API}/projects`, method: 'GET' },
      { path: `${API}/chain?dir=${encodeURIComponent(dirReal)}`, method: 'GET' },
      { path: `${API}/file?${new URLSearchParams({ scope: 'global', root: 'dsh', name: 'AGENTS.md' })}`, method: 'GET' },
    ]
    const rejectedPeers: AdmittedPeer[] = [
      { principal: { kind: 'guest' } },
      { principal: {} },
      {},
    ]
    const allowedPeers: Array<AdmittedPeer | undefined> = [
      { principal: { kind: 'owner' } },
      undefined,
    ]

    for (const { path: routePath, method } of routes) {
      const label = routePath.split('?')[0]
      for (const peer of allowedPeers) {
        const allowed = await invokePath(harness, routePath, method, undefined, undefined, peer)
        assert.equal(allowed.status, 200, `${label} peer=${JSON.stringify(peer)} -> ${JSON.stringify(allowed.body)}`)
      }
      for (const peer of rejectedPeers) {
        const rejected = await invokePath(harness, routePath, method, undefined, undefined, peer)
        assert.equal(rejected.status, 403, `${label} peer=${JSON.stringify(peer)} -> ${JSON.stringify(rejected.body)}`)
        assert.equal(rejected.body.error, 'owner-required')
      }
    }
  })
})

// ── DSH 0.4 workspace environment contract & defensive /projects handling ──

test('/projects lists local DSH 0.4 workspaces via defaultEnvironmentId and skips remote/missing/throwing ones', async () => {
  const state = {
    localDir: '',
    remoteDir: '',
    workspaces: [] as Array<Record<string, unknown>>,
  }
  const environments = {
    get: (id: string): unknown => {
      if (id === 'env-local') return { resources: [{ kind: 'dir', path: state.localDir }] }
      if (id === 'env-remote') return { hostId: 'ssh-1', resources: [{ kind: 'dir', path: state.remoteDir }] }
      if (id === 'env-remote-resource') return { resources: [{ kind: 'dir', path: state.remoteDir, hostId: 'ssh-2' }] }
      if (id === 'env-throws') throw new Error('EnvironmentUnknownError')
      if (id === 'env-nondir') return { resources: [{ kind: 'remote', path: state.localDir }] }
      if (id === 'env-relative') return { resources: [{ kind: 'dir', path: 'relative/workspace' }] }
      return undefined
    },
  }
  const workspaceRegistry = { list: () => state.workspaces, environments }

  await withFixture({}, async (_root, harness, dirs) => {
    state.localDir = dirs.existing
    state.remoteDir = dirs.other
    state.workspaces = [
      { title: 'Local Project', defaultEnvironmentId: 'env-local' },
      { title: 'Missing', defaultEnvironmentId: 'env-missing' },
      { title: 'Remote', defaultEnvironmentId: 'env-remote' },
      { title: 'Remote Resource', defaultEnvironmentId: 'env-remote-resource' },
      { title: 'Throws', defaultEnvironmentId: 'env-throws' },
      { title: 'NonDir', defaultEnvironmentId: 'env-nondir' },
      { title: 'Relative', defaultEnvironmentId: 'env-relative' },
      { title: 'Workspace Remote', defaultEnvironmentId: 'env-local', hostId: 'ssh-3' },
    ]

    const res = await invoke(harness, 'GET')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const entries = projectEntries(res.body)
    assert.equal(entries.length, 1, JSON.stringify(entries))
    assert.equal(entries[0].id, `session:${dirs.existing}`)
    assertSamePath(entries[0].dir, dirs.existing)
    assertSamePath(entries[0].realpath, dirs.existing)
    assert.equal(entries[0].label, 'Local Project')
    assert.equal(entries[0].source, 'session')
  }, { workspaceRegistry })
})

test('/projects keeps legacy DSH 0.2/0.3 workspace.path registries working', async () => {
  const state = { workspaces: [] as Array<Record<string, unknown>> }
  const workspaceRegistry = { list: () => state.workspaces }

  await withFixture({}, async (_root, harness, dirs) => {
    state.workspaces = [{ path: dirs.existing, title: 'Legacy Project' }]

    const res = await invoke(harness, 'GET')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const entries = projectEntries(res.body)
    assert.equal(entries.length, 1, JSON.stringify(entries))
    assert.equal(entries[0].id, `session:${dirs.existing}`)
    assertSamePath(entries[0].dir, dirs.existing)
    assertSamePath(entries[0].realpath, dirs.existing)
    assert.equal(entries[0].label, 'Legacy Project')
  }, { workspaceRegistry })
})

test('/projects only includes valid local session cwds and skips missing, relative and remote ones', async () => {
  const state = { records: [] as unknown[] }
  const sessionQuery = { listSessions: async () => state.records }

  await withFixture({}, async (_root, harness, dirs) => {
    state.records = [
      { header: { cwd: dirs.existing, createdAt: 10 } },
      { header: { cwd: undefined, createdAt: 11 } },
      { header: { cwd: 'relative/session', createdAt: 12 } },
      { header: { cwd: dirs.other, hostId: 'remote-host', createdAt: 13 } },
      { header: { cwd: dirs.added, executionHost: 'remote-exec', createdAt: 14 } },
      { header: null },
      null,
    ]

    const res = await invoke(harness, 'GET')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const entries = projectEntries(res.body)
    assert.equal(entries.length, 1, JSON.stringify(entries))
    assert.equal(entries[0].source, 'session')
    assert.equal(entries[0].id, `session:${dirs.existing}`)
    assertSamePath(entries[0].dir, dirs.existing)
    assertSamePath(entries[0].realpath, dirs.existing)
    assert.ok(!entries.some((entry) =>
      sameCanonicalPath(entry.dir, dirs.other)
      || sameCanonicalPath(entry.dir, dirs.added)
      || sameCanonicalPath(entry.realpath, dirs.other)
      || sameCanonicalPath(entry.realpath, dirs.added),
    ))
  }, { sessionQuery })
})

test('/projects service restart unlinks disposed workspaceRegistry and sessionQuery without duplicating or inverting order', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aie-restart-'))
  const dshHome = path.join(root, 'dsh-home')
  const agentsHome = path.join(root, 'agents-home')
  const wsDir1 = path.join(root, 'ws-1')
  const wsDir2 = path.join(root, 'ws-2')
  const sessDir = path.join(root, 'sess-1')
  await Promise.all([dshHome, agentsHome, wsDir1, wsDir2, sessDir].map((d) => mkdir(d, { recursive: true })))
  const prevHome = process.env.DSH_HOME
  const prevAgents = process.env.DSH_AGENTS_HOME
  process.env.DSH_HOME = dshHome
  process.env.DSH_AGENTS_HOME = agentsHome
  try {
    let oldRegistryCalls = 0
    let oldQueryCalls = 0
    const injectCallbacks = new Map<string, (serviceCtx: Record<string, unknown>) => void>()
    const routes = new Map<string, Route>()
    const fiber = { uid: 'restart-fiber' }
    const entry = { options: { id: name }, fiber }
    const settings = {
      writable: true,
      describe: () => [{ ns: name, revision: 1, value: { manualProjects: {} }, user: { manualProjects: {} } }],
    }
    const configEditor = { entries: () => [entry] }
    const webServer = {
      register: (spec: { path: string; handler: Route }) => {
        routes.set(spec.path, spec.handler)
        return () => routes.delete(spec.path)
      },
    }
    const ctx = {
      fiber,
      inject: (services: string[], cb: (sctx: Record<string, unknown>) => void) => {
        injectCallbacks.set(services[0], cb)
        if (services[0] === 'settings') cb({ settings })
        else if (services[0] === 'configEditor') cb({ configEditor })
        else if (services[0] === 'webServer') cb({ webServer, effect: (fn: () => unknown) => fn() })
      },
      effect: (fn: () => unknown) => fn(),
    }
    apply(ctx as never, {})

    let disposeReg1: (() => void) | undefined
    let disposeQuery1: (() => void) | undefined
    injectCallbacks.get('workspaceRegistry')?.({
      workspaceRegistry: {
        list: () => { oldRegistryCalls += 1; return [{ title: 'Old WS', defaultEnvironmentId: 'e1' }] },
        environments: { get: () => ({ resources: [{ kind: 'dir', path: wsDir1 }] }) },
      },
      effect: (fn: () => () => void) => { disposeReg1 = fn() },
    })
    injectCallbacks.get('sessionQuery')?.({
      sessionQuery: {
        listSessions: async () => { oldQueryCalls += 1; return [{ header: { cwd: sessDir, createdAt: 10 } }] },
      },
      effect: (fn: () => () => void) => { disposeQuery1 = fn() },
    })

    const getProjects = async () => {
      const route = routes.get('/agent-instructions/api/projects')!
      const pair = request('/agent-instructions/api/projects', 'GET', undefined)
      await route(pair.req, pair.res as unknown as ServerResponse)
      return { status: pair.res.statusCode, body: JSON.parse(pair.res.body) as JsonObject }
    }

    const first = await getProjects()
    assert.equal(first.status, 200)
    assert.equal(oldRegistryCalls, 1)
    assert.equal(oldQueryCalls, 1)

    // Dispose both old service fibers and re-inject fresh instances (registry AFTER query).
    disposeReg1?.()
    disposeQuery1?.()
    injectCallbacks.get('sessionQuery')?.({
      sessionQuery: {
        listSessions: async () => [{ header: { cwd: sessDir, createdAt: 20 } }],
      },
      effect: (fn: () => () => void) => { fn() },
    })
    injectCallbacks.get('workspaceRegistry')?.({
      workspaceRegistry: {
        list: () => [{ title: 'New WS', defaultEnvironmentId: 'e2' }],
        environments: { get: () => ({ resources: [{ kind: 'dir', path: wsDir2 }] }) },
      },
      effect: (fn: () => () => void) => { fn() },
    })

    const second = await getProjects()
    assert.equal(second.status, 200)
    assert.equal(oldRegistryCalls, 1, 'disposed workspaceRegistry must not be called again')
    assert.equal(oldQueryCalls, 1, 'disposed sessionQuery must not be called again')
    const entries = projectEntries(second.body)
    assert.equal(entries.length, 2)
    assert.equal(entries[0].label, 'New WS', 'workspaceRegistry precedence must stay ahead of sessionQuery')
    assertSamePath(entries[0].dir, wsDir2)
    assertSamePath(entries[0].realpath, wsDir2)
    assertSamePath(entries[1].dir, sessDir)
    assertSamePath(entries[1].realpath, sessDir)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    if (prevAgents === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = prevAgents
    await rm(root, { recursive: true, force: true })
  }
})

test('/projects canonical path equivalence matches Windows 8.3 short/case-variant aliases and rejects unrelated directories', async () => {
  const state = {
    aliasDir: '',
    sessionDir: '',
  }
  const workspaceRegistry = {
    list: () => [{ title: 'Short Path Workspace', defaultEnvironmentId: 'env-alias' }],
    environments: {
      get: (id: string) => (id === 'env-alias' ? { resources: [{ kind: 'dir', path: state.aliasDir }] } : undefined),
    },
  }
  const sessionQuery = {
    listSessions: async () => [{ header: { cwd: state.sessionDir, createdAt: 42 } }],
  }

  await withFixture({}, async (root, harness) => {
    const longDir = path.join(root, 'long-workspace-name-for-83-test')
    const siblingDir = path.join(root, 'unrelated-workspace-sibling')
    await Promise.all([mkdir(longDir, { recursive: true }), mkdir(siblingDir, { recursive: true })])

    const longReal = realpathSync.native(longDir)
    let aliasDir: string
    let caseVariantDir: string | null = null
    if (process.platform === 'win32') {
      const shortDir = windowsShortPath(longDir)
      caseVariantDir = path.join(path.dirname(longReal), path.basename(longReal).toUpperCase())
      assert.notEqual(caseVariantDir, longReal)
      aliasDir = shortDir !== null && shortDir !== longReal ? shortDir : caseVariantDir
    } else {
      aliasDir = path.join(root, 'symlink-workspace-alias')
      await symlink(longDir, aliasDir)
    }
    assert.notEqual(aliasDir, longReal, 'test must exercise a non-literal alias path')

    state.aliasDir = aliasDir
    state.sessionDir = caseVariantDir ?? longReal

    const res = await invoke(harness, 'GET')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const entries = projectEntries(res.body)
    assert.equal(entries.length, 1, 'equivalent alias and canonical session cwd must dedup into one project')
    assert.equal(entries[0].label, 'Short Path Workspace')
    assert.equal(entries[0].dir, aliasDir)
    assertSamePath(entries[0].dir, longDir)
    assertSamePath(entries[0].dir, longReal)
    assertSamePath(entries[0].realpath, longReal)
    assert.equal(sameCanonicalPath(entries[0].dir, longReal), true)
    assert.equal(sameCanonicalPath(entries[0].dir, siblingDir), false)
    assert.equal(sameCanonicalPath(entries[0].realpath, siblingDir), false)
    assert.throws(() => assertSamePath(entries[0].dir, siblingDir))
    if (caseVariantDir !== null) {
      assertSamePath(caseVariantDir, longReal)
      assert.equal(sameCanonicalPath(caseVariantDir, siblingDir), false)
    }
  }, { workspaceRegistry, sessionQuery })
})

test('/projects returns structured JSON 500 projects-failed on unexpected projectsView error', async () => {
  await withFixture({}, async (_root, harness) => {
    const origDescribe = harness.settings.describe.bind(harness.settings)
    let calls = 0
    harness.settings.describe = (() => {
      calls += 1
      // First call inside GET /projects is resolveEntryId/projectsView -> force throw inside manualProjects
      if (calls >= 2) throw new Error('simulated settings failure')
      return origDescribe()
    }) as typeof harness.settings.describe

    const res = await invoke(harness, 'GET')
    assert.equal(res.status, 500)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.error, 'projects-failed')
    assert.equal(typeof res.body.message, 'string')
  })
})
