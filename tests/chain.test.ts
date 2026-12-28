/**
 * Unit tests for the loader-mirroring discovery logic (src/chain.ts).
 * Run: pnpm test  (tsx --test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  agentsGlobalDisplayPath,
  agentsGlobalPath,
  agentsHomeDisplay,
  ancestorChain,
  buildChain,
  buildGlobalChain,
  collectWorkspaceEntries,
  dshHomeDisplay,
  expandHomePath,
  findProjectRoot,
  GLOBAL_ROOT_IDS,
  hasRemoteHost,
  isUsableLocalDir,
  MAX_SOURCE_BYTES,
  readStrictUtf8File,
  resolveAgentsHome,
  resolveDshHome,
  resolveGlobalTarget,
  resolveWorkspaceDir,
  statFile,
  userGlobalDisplayPath,
  userGlobalPath,
} from '../src/chain.ts'

function tmp(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'aie-test-'))
}

test('findProjectRoot walks up to the .git directory', async () => {
  const root = tmp()
  try {
    const nested = path.join(root, 'packages', 'app')
    mkdirSync(path.join(root, '.git'), { recursive: true })
    mkdirSync(nested, { recursive: true })
    assert.equal(await findProjectRoot(nested), path.resolve(root))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findProjectRoot accepts a .git file marker (worktree)', async () => {
  const root = tmp()
  try {
    writeFileSync(path.join(root, '.git'), 'gitdir: somewhere_else')
    assert.equal(await findProjectRoot(root), path.resolve(root))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findProjectRoot falls back to the cwd itself when no marker exists', async () => {
  const dir = tmp()
  try {
    assert.equal(await findProjectRoot(dir), path.resolve(dir))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ancestorChain is inclusive, broadest first', () => {
  const root = path.resolve('/repo')
  const chain = ancestorChain(root, path.join(root, 'a', 'b'))
  assert.deepEqual(chain, [root, path.join(root, 'a'), path.join(root, 'a', 'b')])
  assert.deepEqual(ancestorChain(root, root), [root])
})

test('buildChain probes base then overlay candidates and orders the chain root→cwd', async () => {
  const root = tmp()
  try {
    const nested = path.join(root, 'packages', 'app')
    mkdirSync(path.join(root, '.git'), { recursive: true })
    mkdirSync(nested, { recursive: true })
    writeFileSync(path.join(root, 'AGENTS.md'), '# root')
    writeFileSync(path.join(root, 'CLAUDE.md'), '# root')
    writeFileSync(path.join(nested, 'AGENTS.local.md'), 'local overlay')

    const view = await buildChain(nested)
    assert.equal(view.root, path.resolve(root))
    assert.deepEqual(view.dirs.map((dir) => dir.displayPath), ['.', path.join('packages'), path.join('packages', 'app')])

    const rootDir = view.dirs[0]
    assert.deepEqual(rootDir.slots.map((slot) => slot.name), ['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md'])
    assert.equal(rootDir.slots[0].exists, true)
    // sibling with identical trimmed content is deduped against AGENTS.md
    assert.equal(rootDir.slots[1].exists, true)
    assert.equal(rootDir.slots[1].dedupWith, rootDir.slots[0].displayPath)
    assert.equal(rootDir.slots[2].exists, false)

    const nestedDir = view.dirs[2]
    assert.equal(nestedDir.slots[0].exists, false)
    assert.equal(nestedDir.slots[2].exists, true)
    assert.equal(nestedDir.slots[2].dedupWith, undefined)
    // cross-directory identical content never dedups
    assert.equal(nestedDir.slots[0].dedupWith, undefined)
    // totalBytes counts dedup winners only: root AGENTS.md + nested overlay
    assert.equal(view.totalBytes, '# root'.length + 'local overlay'.length)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolveDshHome precedence: config > non-blank env > ~/.dsh', () => {
  assert.equal(resolveDshHome('/custom', { DSH_HOME: '/from-env' }), path.resolve('/custom'))
  assert.equal(resolveDshHome(undefined, { DSH_HOME: '/from-env' }), path.resolve('/from-env'))
  // blank env is treated as unset
  assert.equal(resolveDshHome(undefined, { DSH_HOME: '   ' }), path.join(os.homedir(), '.dsh'))
  assert.equal(resolveDshHome(undefined, {}), path.join(os.homedir(), '.dsh'))
})

test('display paths match the loader exactly', () => {
  assert.equal(dshHomeDisplay(path.join(os.homedir(), '.dsh')), '~/.dsh')
  assert.equal(dshHomeDisplay('/custom'), '$DSH_HOME')
  assert.equal(userGlobalDisplayPath(undefined, {}), '~/.dsh/AGENTS.md')
  assert.equal(userGlobalDisplayPath(undefined, { DSH_HOME: '/custom' }), '$DSH_HOME/AGENTS.md')
  assert.equal(userGlobalPath(undefined, { DSH_HOME: '/custom' }), path.resolve(path.join('/custom', 'AGENTS.md')))
})

test('statFile tri-state: directories and ENOTDIR paths are absent', async () => {
  const root = tmp()
  try {
    const dir = path.join(root, 'dir')
    mkdirSync(dir)
    const file = path.join(root, 'f.txt')
    writeFileSync(file, 'x')
    assert.equal(await statFile(dir), 'absent') // exists but not a file
    const info = await statFile(file)
    assert.equal(typeof info, 'object')
    assert.equal(await statFile(path.join(file, 'child')), 'absent') // ENOTDIR
    assert.equal(await statFile(path.join(root, 'nope.txt')), 'absent')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('over-cap files load nothing: excluded from dedup and totalBytes', async () => {
  const root = tmp()
  try {
    mkdirSync(path.join(root, '.git'), { recursive: true })
    writeFileSync(path.join(root, 'AGENTS.md'), 'y'.repeat(MAX_SOURCE_BYTES + 1))
    writeFileSync(path.join(root, 'CLAUDE.md'), 'small')
    const view = await buildChain(root)
    const [agents, claude] = view.dirs[0].slots
    assert.equal(agents.overLimit, true)
    assert.equal(agents.dedupWith, undefined)
    assert.equal(claude.overLimit, undefined)
    // only the within-cap file counts toward the budget display
    assert.equal(view.totalBytes, 'small'.length)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('expandHomePath tilde branches and tilde-configured home', () => {
  assert.equal(expandHomePath('~'), os.homedir())
  assert.equal(expandHomePath('~/x'), path.join(os.homedir(), 'x'))
  assert.equal(expandHomePath('~\\x'), path.join(os.homedir(), 'x'))
  assert.equal(expandHomePath('C:/x'), 'C:/x')
  assert.equal(resolveDshHome('~/.custom', {}), path.resolve(path.join(os.homedir(), '.custom')))
})

// ── DSH 0.3 dual user-global roots ─────────────────────────────────────────

test('resolveAgentsHome precedence: config > non-blank DSH_AGENTS_HOME > ~/.agents', () => {
  assert.equal(resolveAgentsHome(undefined, {}), path.resolve(path.join(os.homedir(), '.agents')))
  assert.equal(resolveAgentsHome(undefined, { DSH_AGENTS_HOME: '/from-env' }), path.resolve('/from-env'))
  // blank env is treated as unset
  assert.equal(resolveAgentsHome(undefined, { DSH_AGENTS_HOME: '   ' }), path.resolve(path.join(os.homedir(), '.agents')))
  assert.equal(resolveAgentsHome('/explicit', { DSH_AGENTS_HOME: '/from-env' }), path.resolve('/explicit'))
  // tilde expansion for explicit config and env
  assert.equal(resolveAgentsHome('~/.custom-agents', {}), path.resolve(path.join(os.homedir(), '.custom-agents')))
  assert.equal(resolveAgentsHome(undefined, { DSH_AGENTS_HOME: '~/env-agents' }), path.resolve(path.join(os.homedir(), 'env-agents')))
})

test('agents display and path helpers match the loader rendering', () => {
  assert.equal(agentsHomeDisplay(path.join(os.homedir(), '.agents')), '~/.agents')
  assert.equal(agentsHomeDisplay('/custom-agents'), '$DSH_AGENTS_HOME')
  assert.equal(agentsGlobalDisplayPath(undefined, {}), '~/.agents/AGENTS.md')
  assert.equal(agentsGlobalDisplayPath(undefined, { DSH_AGENTS_HOME: '/custom' }), '$DSH_AGENTS_HOME/AGENTS.md')
  assert.equal(agentsGlobalPath(undefined, { DSH_AGENTS_HOME: '/custom' }), path.resolve(path.join('/custom', 'AGENTS.md')))
  assert.deepEqual([...GLOBAL_ROOT_IDS], ['dsh', 'agents'])
})

test('resolveGlobalTarget selects the right root and display path', () => {
  const dsh = resolveGlobalTarget('dsh', { env: { DSH_HOME: '/custom-dsh' } })
  assert.equal(dsh.root, 'dsh')
  assert.equal(dsh.displayPath, '$DSH_HOME/AGENTS.md')
  assert.equal(dsh.absolutePath, path.resolve(path.join('/custom-dsh', 'AGENTS.md')))

  const agents = resolveGlobalTarget('agents', { env: { DSH_AGENTS_HOME: '/custom-agents' } })
  assert.equal(agents.root, 'agents')
  assert.equal(agents.displayPath, '$DSH_AGENTS_HOME/AGENTS.md')
  assert.equal(agents.absolutePath, path.resolve(path.join('/custom-agents', 'AGENTS.md')))
})

test('readStrictUtf8File accepts valid UTF-8 (CJK/emoji) and rejects NUL / invalid UTF-8', async () => {
  const root = tmp()
  try {
    const valid = path.join(root, 'valid.md')
    const content = '# 标题 🎉\n内容 ✓'
    writeFileSync(valid, content, 'utf8')
    const ok = await readStrictUtf8File(valid)
    assert.deepEqual(ok, { ok: true, content, bytes: Buffer.byteLength(content, 'utf8') })

    const nul = path.join(root, 'nul.md')
    writeFileSync(nul, Buffer.from([0x23, 0x20, 0x00, 0x61]))
    assert.deepEqual(await readStrictUtf8File(nul), { ok: false, error: 'not-text' })

    const invalid = path.join(root, 'invalid.md')
    writeFileSync(invalid, Buffer.from([0xc3, 0x28]))
    assert.deepEqual(await readStrictUtf8File(invalid), { ok: false, error: 'not-text' })

    assert.deepEqual(await readStrictUtf8File(path.join(root, 'missing.md')), { ok: false, error: 'read-failed' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('readStrictUtf8File preserves a leading UTF-8 BOM verbatim', async () => {
  const root = tmp()
  try {
    const bomFile = path.join(root, 'bom.md')
    const content = '\uFEFF# title'
    writeFileSync(bomFile, content, 'utf8')
    const read = await readStrictUtf8File(bomFile)
    assert.deepEqual(read, {
      ok: true,
      content: '\uFEFF# title',
      bytes: Buffer.byteLength('\uFEFF# title', 'utf8'),
    })
    assert.equal(read.ok && read.bytes, 10, 'BOM (3 bytes) + "# title" (7 bytes)')
    // Still rejects NUL and invalid UTF-8 even with a BOM prefix.
    writeFileSync(bomFile, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from([0x00])]))
    assert.deepEqual(await readStrictUtf8File(bomFile), { ok: false, error: 'not-text' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildChain and buildGlobalChain dedup a BOM-prefixed file against an identical sibling', async () => {
  const root = tmp()
  try {
    mkdirSync(path.join(root, '.git'), { recursive: true })
    const bomText = '\uFEFF# same content'
    const plainText = '# same content\n'
    writeFileSync(path.join(root, 'AGENTS.md'), bomText, 'utf8')
    writeFileSync(path.join(root, 'CLAUDE.md'), plainText, 'utf8')

    const view = await buildChain(root)
    const [agents, claude] = view.dirs[0].slots
    assert.equal(agents.dedupWith, undefined)
    assert.equal(agents.bytes, Buffer.byteLength(bomText, 'utf8'))
    assert.equal(claude.dedupWith, agents.displayPath, '.trim() strips \\uFEFF so the sibling dedups')
    assert.equal(view.totalBytes, Buffer.byteLength(bomText, 'utf8'))

    const dshHome = path.join(root, 'dsh-home')
    const agentsHome = path.join(root, 'agents-home')
    mkdirSync(dshHome, { recursive: true })
    mkdirSync(agentsHome, { recursive: true })
    writeFileSync(path.join(dshHome, 'AGENTS.md'), bomText, 'utf8')
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), plainText, 'utf8')
    const globalView = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(globalView.files[0].dedupWith, undefined)
    assert.equal(globalView.files[1].dedupWith, '$DSH_HOME/AGENTS.md')
    assert.equal(globalView.totalBytes, Buffer.byteLength(bomText, 'utf8'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildGlobalChain counts both distinct global roots in precedence order', async () => {
  const root = tmp()
  try {
    const dshHome = path.join(root, 'dsh-home')
    const agentsHome = path.join(root, 'agents-home')
    mkdirSync(dshHome, { recursive: true })
    mkdirSync(agentsHome, { recursive: true })
    const dshText = '# dsh global'
    const agentsText = '# agents global'
    writeFileSync(path.join(dshHome, 'AGENTS.md'), dshText)
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), agentsText)

    const view = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.deepEqual(view.files.map((file) => file.root), ['dsh', 'agents'])
    assert.equal(view.files[0].displayPath, '$DSH_HOME/AGENTS.md')
    assert.equal(view.files[1].displayPath, '$DSH_AGENTS_HOME/AGENTS.md')
    assert.equal(view.files[0].exists, true)
    assert.equal(view.files[1].exists, true)
    assert.equal(view.files[0].dedupWith, undefined)
    assert.equal(view.files[1].dedupWith, undefined)
    assert.equal(view.totalBytes, Buffer.byteLength(dshText) + Buffer.byteLength(agentsText))
    assert.equal(view.budgetBytes, 65536)
    assert.equal(view.overBudget, false)
    assert.equal(view.hasOverLimit, false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildGlobalChain dedups identical trimmed content across roots and counts bytes once', async () => {
  const root = tmp()
  try {
    const dshHome = path.join(root, 'dsh-home')
    const agentsHome = path.join(root, 'agents-home')
    mkdirSync(dshHome, { recursive: true })
    mkdirSync(agentsHome, { recursive: true })
    const dshText = '# same global\n'
    const agentsText = '  # same global  '
    writeFileSync(path.join(dshHome, 'AGENTS.md'), dshText)
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), agentsText)

    const view = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(view.files[0].dedupWith, undefined)
    assert.equal(view.files[1].dedupWith, '$DSH_HOME/AGENTS.md')
    // winner's byte count only
    assert.equal(view.totalBytes, Buffer.byteLength(dshText))
    assert.equal(view.files[1].bytes, Buffer.byteLength(agentsText))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildGlobalChain handles only agents present and neither present', async () => {
  const root = tmp()
  try {
    const dshHome = path.join(root, 'dsh-home')
    const agentsHome = path.join(root, 'agents-home')
    mkdirSync(dshHome, { recursive: true })
    mkdirSync(agentsHome, { recursive: true })
    const agentsText = '# only agents'
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), agentsText)

    const onlyAgents = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(onlyAgents.files[0].root, 'dsh')
    assert.equal(onlyAgents.files[0].exists, false)
    assert.equal(onlyAgents.files[1].root, 'agents')
    assert.equal(onlyAgents.files[1].exists, true)
    assert.equal(onlyAgents.files[1].dedupWith, undefined)
    assert.equal(onlyAgents.totalBytes, Buffer.byteLength(agentsText))

    rmSync(path.join(agentsHome, 'AGENTS.md'))
    const neither = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(neither.files.every((file) => !file.exists), true)
    assert.equal(neither.totalBytes, 0)
    assert.equal(neither.overBudget, false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildGlobalChain counts one shared file once when both homes resolve to the same path', async () => {
  const root = tmp()
  try {
    const shared = path.join(root, 'shared-home')
    mkdirSync(shared, { recursive: true })
    const text = '# shared AGENTS.md'
    writeFileSync(path.join(shared, 'AGENTS.md'), text)

    const view = await buildGlobalChain({ dshHome: shared, agentsHome: shared, env: {} })
    assert.equal(view.files[0].exists, true)
    assert.equal(view.files[1].exists, true)
    assert.equal(view.files[0].dedupWith, undefined)
    assert.equal(view.files[1].dedupWith, view.files[0].displayPath)
    assert.equal(view.totalBytes, Buffer.byteLength(text))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildGlobalChain skips over-1MiB, NUL and invalid-UTF-8 files from dedup and budget', async () => {
  const root = tmp()
  try {
    const dshHome = path.join(root, 'dsh-home')
    const agentsHome = path.join(root, 'agents-home')
    mkdirSync(dshHome, { recursive: true })
    mkdirSync(agentsHome, { recursive: true })
    // over-limit global is skipped entirely
    writeFileSync(path.join(dshHome, 'AGENTS.md'), 'x'.repeat(MAX_SOURCE_BYTES + 1))
    const agentsText = '# agents ok'
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), agentsText)

    const over = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(over.files[0].overLimit, true)
    assert.equal(over.files[0].dedupWith, undefined)
    assert.equal(over.hasOverLimit, true)
    assert.equal(over.totalBytes, Buffer.byteLength(agentsText))
    // agents did not dedup against the over-limit dsh file
    assert.equal(over.files[1].dedupWith, undefined)

    // NUL byte file rejected as not-text and excluded from dedup/budget
    writeFileSync(path.join(dshHome, 'AGENTS.md'), Buffer.from('# nul\0byte'))
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), agentsText)
    const nul = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(nul.files[0].readFailed, true)
    assert.equal(nul.files[0].notText, true)
    assert.equal(nul.files[0].dedupWith, undefined)
    assert.equal(nul.files[1].dedupWith, undefined)
    assert.equal(nul.totalBytes, Buffer.byteLength(agentsText))

    // invalid UTF-8 file rejected as not-text and excluded from budget
    writeFileSync(path.join(agentsHome, 'AGENTS.md'), Buffer.from([0xff, 0xfe, 0x41]))
    writeFileSync(path.join(dshHome, 'AGENTS.md'), agentsText)
    const invalid = await buildGlobalChain({ dshHome, agentsHome, env: {} })
    assert.equal(invalid.files[1].readFailed, true)
    assert.equal(invalid.files[1].notText, true)
    assert.equal(invalid.files[1].dedupWith, undefined)
    assert.equal(invalid.totalBytes, Buffer.byteLength(agentsText))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('buildChain rejects NUL and invalid UTF-8 files as not-text and excludes them from budget', async () => {
  const root = tmp()
  try {
    mkdirSync(path.join(root, '.git'), { recursive: true })
    writeFileSync(path.join(root, 'AGENTS.md'), Buffer.from('# nul\0file'))
    writeFileSync(path.join(root, 'CLAUDE.md'), Buffer.from([0xc3, 0x28]))
    const validText = '# local valid ✓'
    writeFileSync(path.join(root, 'AGENTS.local.md'), validText)

    const view = await buildChain(root)
    const [agents, claude, local] = view.dirs[0].slots
    assert.equal(agents.readFailed, true)
    assert.equal(agents.notText, true)
    assert.equal(agents.dedupWith, undefined)
    assert.equal(claude.readFailed, true)
    assert.equal(claude.notText, true)
    assert.equal(claude.dedupWith, undefined)
    assert.equal(local.exists, true)
    assert.equal(local.notText, undefined)
    assert.equal(local.dedupWith, undefined)
    // only the valid readable file counts toward the budget
    assert.equal(view.totalBytes, Buffer.byteLength(validText))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ── workspace registry resolution (DSH 0.4 environments + 0.2/0.3 path) ────

test('workspace helpers: hasRemoteHost and isUsableLocalDir follow the contract', () => {
  assert.equal(hasRemoteHost(undefined), false)
  assert.equal(hasRemoteHost({}), false)
  assert.equal(hasRemoteHost({ hostId: '' }), false)
  assert.equal(hasRemoteHost({ hostId: '   ' }), false)
  assert.equal(hasRemoteHost({ hostId: 'local' }), false)
  assert.equal(hasRemoteHost({ hostId: ' LOCAL ' }), false)
  assert.equal(hasRemoteHost({ hostId: false }), false)
  assert.equal(hasRemoteHost({ host: null }), false)
  assert.equal(hasRemoteHost({ host: {} }), false)
  assert.equal(hasRemoteHost({ host: { kind: 'local' } }), false)
  assert.equal(hasRemoteHost({ host: { id: 'local' } }), false)
  assert.equal(hasRemoteHost({ hostId: 'ssh-1' }), true)
  assert.equal(hasRemoteHost({ host: 'remote.example' }), true)
  assert.equal(hasRemoteHost({ host: { kind: 'remote', id: 'ssh-1' } }), true)
  const abs = path.join(os.tmpdir(), 'aie-abs')
  assert.equal(isUsableLocalDir(abs), true)
  assert.equal(isUsableLocalDir(`  ${abs}  `), true)
  assert.equal(isUsableLocalDir(''), false)
  assert.equal(isUsableLocalDir('   '), false)
  assert.equal(isUsableLocalDir('relative/dir'), false)
  assert.equal(isUsableLocalDir(undefined), false)
  assert.equal(isUsableLocalDir(42), false)
  assert.equal(resolveWorkspaceDir({ defaultEnvironmentId: 'env-1', path: abs }, null as unknown as undefined), abs)
})

test('resolveWorkspaceDir resolves DSH 0.4 defaultEnvironmentId via environments.get', () => {
  const root = tmp()
  try {
    const workspace = { title: 'Local Project', defaultEnvironmentId: 'env-local' }
    const environments = {
      get: (id: string) => id === 'env-local'
        ? { resources: [{ kind: 'dir', path: root }] }
        : undefined,
    }
    assert.equal(resolveWorkspaceDir(workspace, environments), root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolveWorkspaceDir resolves DSH 0.4 defaultEnvironmentId via environments.mainDirectory', () => {
  const root = tmp()
  try {
    const workspace = { defaultEnvironmentId: 'env-main' }
    const environments = {
      mainDirectory: (id: string) => {
        if (id !== 'env-main') throw new Error('EnvironmentUnknownError')
        return root
      },
    }
    assert.equal(resolveWorkspaceDir(workspace, environments), root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolveWorkspaceDir skips remote environments, resources and workspaces', () => {
  const root = tmp()
  try {
    const workspace = { defaultEnvironmentId: 'env' }
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ hostId: 'ssh-1', resources: [{ kind: 'dir', path: root }] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'dir', path: root, hostId: 'ssh-2' }] }) }), null)
    assert.equal(resolveWorkspaceDir({ ...workspace, hostId: 'ssh-3' }, { get: () => ({ resources: [{ kind: 'dir', path: root }] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'remote', path: root }] }) }), null)
    // environments present but no get/mainDirectory must not fall back to path
    assert.equal(resolveWorkspaceDir({ ...workspace, path: root }, {}), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('resolveWorkspaceDir skips missing/throwing environments and non-absolute paths', () => {
  const root = tmp()
  try {
    const workspace = { defaultEnvironmentId: 'missing' }
    assert.equal(resolveWorkspaceDir(workspace, { get: () => undefined }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => { throw new Error('EnvironmentUnknownError') } }), null)
    assert.equal(resolveWorkspaceDir(workspace, { mainDirectory: () => { throw new Error('EnvironmentUnknownError') } }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'dir', path: 'relative/dir' }] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'dir', path: '' }] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'dir', path: '   ' }] }) }), null)
    assert.equal(resolveWorkspaceDir(workspace, { get: () => ({ resources: [{ kind: 'dir', path: root }] }) }), root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('collectWorkspaceEntries keeps valid DSH 0.4 entries when another workspace throws or is malformed', () => {
  const root = tmp()
  const validA = path.join(root, 'a')
  const validB = path.join(root, 'b')
  mkdirSync(validA, { recursive: true })
  mkdirSync(validB, { recursive: true })
  try {
    const environments = {
      get: (id: string) => {
        if (id === 'env-a') return { resources: [{ kind: 'dir', path: validA }] }
        if (id === 'env-b') return { resources: [{ kind: 'dir', path: validB }] }
        if (id === 'env-throws') throw new Error('EnvironmentUnknownError')
        return undefined
      },
    }
    const throwingWorkspace = {
      title: 'Throws',
      get defaultEnvironmentId(): string {
        throw new Error('property getter exploded')
      },
    }
    const registry = {
      list: () => [
        { title: 'A', defaultEnvironmentId: 'env-a' },
        null,
        throwingWorkspace,
        { title: 'Missing', defaultEnvironmentId: 'env-missing' },
        { title: 'Remote', defaultEnvironmentId: 'env-a', hostId: 'ssh-1' },
        { title: 'ThrowingEnv', defaultEnvironmentId: 'env-throws' },
        { title: 'B', defaultEnvironmentId: 'env-b' },
      ],
      environments,
    }
    assert.deepEqual(collectWorkspaceEntries(registry), [
      { dir: validA, label: 'A' },
      { dir: validB, label: 'B' },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('collectWorkspaceEntries tolerates a missing or throwing registry', () => {
  assert.deepEqual(collectWorkspaceEntries(undefined), [])
  assert.deepEqual(collectWorkspaceEntries(null), [])
  assert.deepEqual(collectWorkspaceEntries({ list: () => { throw new Error('boom') } }), [])
  assert.deepEqual(collectWorkspaceEntries({ list: () => undefined as never }), [])
})

test('collectWorkspaceEntries keeps DSH 0.2/0.3 legacy workspace.path entries', () => {
  const root = tmp()
  try {
    const legacyDir = path.join(root, 'legacy')
    mkdirSync(legacyDir, { recursive: true })
    const registry = {
      list: () => [
        { path: legacyDir, title: 'Legacy Project' },
        { path: 'relative/legacy', title: 'Bad' },
        { path: undefined, title: 'No Path' },
      ],
    }
    assert.deepEqual(collectWorkspaceEntries(registry), [{ dir: legacyDir, label: 'Legacy Project' }])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
