import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  afterStop,
  decide,
  listWorktreesCached,
  parseCwdUsers,
  parsePorcelain,
  pruneWorktrees,
  REGENERABLE,
  removeWorktree,
  sessionWorktrees,
  worktreeSessionIds
} from '../src/main/worktrees'
import type { WorktreeInfo } from '../src/shared/types'
import { tmp } from './helpers'

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main', ...args], {
    cwd,
    encoding: 'utf8'
  })

const base = (over: Partial<WorktreeInfo>): Omit<WorktreeInfo, 'verdict' | 'reason'> => ({
  repo: 'r',
  repoPath: '/r',
  path: '/r-wt/eng-1',
  label: 'r-wt/eng-1',
  head: 'h'.repeat(40),
  branch: 'me/eng-1',
  ticket: 'ENG-1',
  missing: false,
  locked: false,
  inUseBy: null,
  processes: [],
  afterStop: null,
  changes: 0,
  notableIgnored: [],
  unpushed: 0,
  pushState: 'pr',
  pr: null,
  lastCommitAt: 0,
  createdAt: 0,
  sessionIds: [],
  ...over
})

describe('decide', () => {
  const merged = { number: 1, state: 'MERGED' as const, draft: false, url: '' }
  it('anything that would lose work, or is in use, blocks removal', () => {
    expect(decide(base({ pr: merged, changes: 2 })).verdict).toBe('blocked')
    expect(decide(base({ pr: merged, unpushed: 1 })).verdict).toBe('blocked')
    expect(decide(base({ pr: merged, unpushed: null })).verdict).toBe('blocked')
    expect(decide(base({ pr: merged, inUseBy: 'python3.12' })).reason).toBe('In use by python3.12')
    expect(decide(base({ pr: merged, locked: true })).verdict).toBe('blocked')
  })
  it('merged or closed and fully pushed is safe', () => {
    expect(decide(base({ pr: merged }))).toEqual({ verdict: 'safe', reason: 'PR merged' })
    expect(decide(base({ pr: { ...merged, state: 'CLOSED' } })).verdict).toBe('safe')
  })
  it('an open PR or a pushed branch is active, not bulk-safe', () => {
    expect(decide(base({ pr: { ...merged, state: 'OPEN' } })).verdict).toBe('active')
    expect(decide(base({ pushState: 'branch' })).verdict).toBe('active')
  })
  it('a worktree with no commits of its own is safe only once it is old', () => {
    expect(decide(base({ pushState: 'never', createdAt: Date.now() })).verdict).toBe('active')
    expect(decide(base({ pushState: 'never', createdAt: Date.now() - 30 * 86400_000 })).verdict).toBe('safe')
  })
})

describe('processes running in a worktree', () => {
  const merged = { number: 1, state: 'MERGED' as const, draft: false, url: 'u' }

  it('can be stopped to remove it only when nothing else would be lost', () => {
    expect(afterStop(base({ pr: merged, inUseBy: 'python3.12' }))).toEqual({ verdict: 'safe', reason: 'PR merged' })
    expect(afterStop(base({ pr: { ...merged, state: 'OPEN' }, inUseBy: 'node' }))).toEqual({ verdict: 'active', reason: 'PR open' })
    expect(afterStop(base({ pr: merged, inUseBy: 'node', changes: 3 }))).toBeNull()
    expect(afterStop(base({ pr: merged, inUseBy: 'node', unpushed: 2 }))).toBeNull()
    expect(afterStop(base({ pr: merged }))).toBeNull()
  })

  it('reads pid, command and cwd from lsof', () => {
    const out = 'p101\nckubectl\nfcwd\nn/r-wt/eng-1\np102\ncpython3.12\nfcwd\nn/r-wt/eng-1/src\n'
    expect(parseCwdUsers(out)).toEqual([
      { pid: 101, command: 'kubectl', path: '/r-wt/eng-1' },
      { pid: 102, command: 'python3.12', path: '/r-wt/eng-1/src' }
    ])
  })
})

describe("a worktree's sessions", () => {
  const s = (id: string, over: { cwds?: string[]; tickets?: string[]; prs?: { url: string }[] } = {}) => ({
    id,
    cwds: over.cwds ?? ['/r'],
    tickets: over.tickets ?? [],
    prs: (over.prs ?? []).map((p) => ({ repo: 'o/r', number: 1, url: p.url }))
  })

  it('worked in it, about its ticket, or opened its PR; keeps the order given', () => {
    const w = { path: '/r-wt/eng-1', ticket: 'ENG-1', pr: { number: 5, state: 'OPEN' as const, draft: false, url: 'pr5' } }
    const sessions = [
      s('cd-in', { cwds: ['/r', '/r-wt/eng-1/src'] }),
      s('ticket', { tickets: ['ENG-1'] }),
      s('opened-pr', { prs: [{ url: 'pr5' }] }),
      s('mentions-only', { tickets: ['ENG-2', 'ENG-1'] }),
      s('prefix', { cwds: ['/r-wt/eng-10'] })
    ]
    expect(worktreeSessionIds(w, sessions)).toEqual(['cd-in', 'ticket', 'opened-pr'])
    expect(worktreeSessionIds({ path: '/r-onb', ticket: null, pr: null }, [s('x', { cwds: ['/r-onb'] }), s('y')])).toEqual(['x'])
  })
})

describe('ignored files', () => {
  it('build output is regenerable; secrets and local settings are not', () => {
    for (const p of ['node_modules/', '.venv/', 'pkg/__pycache__/', '.next/', 'tsconfig.tsbuildinfo', 'x/y.cpython-312-darwin.so', 'models--Snowflake--arctic/'])
      expect(REGENERABLE.test(p), p).toBe(true)
    for (const p of ['.env', '.env.local', '.claude/settings.local.json', '.entire/logs/', 'dump.rdb'])
      expect(REGENERABLE.test(p), p).toBe(false)
  })
})

describe('parsePorcelain', () => {
  it('reads branches, detached heads and stale entries', () => {
    const text = 'worktree /r\nHEAD aaa\nbranch refs/heads/main\n\nworktree /r-wt/x\nHEAD bbb\ndetached\n\nworktree /gone\nHEAD ccc\nbranch refs/heads/old\nprunable gitdir file points to non-existent location\n'
    expect(parsePorcelain(text)).toEqual([
      { path: '/r', head: 'aaa', branch: 'main', locked: false, prunable: false },
      { path: '/r-wt/x', head: 'bbb', branch: null, locked: false, prunable: false },
      { path: '/gone', head: 'ccc', branch: 'old', locked: false, prunable: true }
    ])
  })
})

describe('listing and removing real worktrees', () => {
  // workspace/api (repo with a local bare remote) and its worktrees in api-wt/.
  const setup = () => {
    // git reports real paths; macOS temp dirs sit behind a /var -> /private/var symlink.
    const root = realpathSync(tmp())
    const ws = join(root, 'ws')
    mkdirSync(ws)
    git(root, 'init', '-q', '--bare', 'remote.git')
    git(ws, 'init', '-q', 'api')
    const repo = join(ws, 'api')
    writeFileSync(join(repo, 'README.md'), 'hi\n')
    writeFileSync(join(repo, '.gitignore'), '.env\nnode_modules/\n')
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'init')
    git(repo, 'remote', 'add', 'origin', join(root, 'remote.git'))
    git(repo, 'push', '-q', '-u', 'origin', 'main')
    git(repo, 'remote', 'set-head', 'origin', 'main')
    const add = (name: string) => {
      git(repo, 'worktree', 'add', '-q', '-b', `me/${name}`, join(ws, 'api-wt', name), 'origin/main')
      return join(ws, 'api-wt', name)
    }
    return { ws, repo, add }
  }

  it('classifies each case, and removal keeps branches and refuses work', async () => {
    const { ws, repo, add } = setup()
    const pushed = add('eng-9001')
    git(pushed, 'push', '-q', '-u', 'origin', 'me/eng-9001')
    const fresh = add('eng-9002')
    writeFileSync(join(fresh, '.env'), 'SECRET=1\n')
    mkdirSync(join(fresh, 'node_modules'))
    writeFileSync(join(fresh, 'node_modules', 'x.js'), '')
    const unpushed = add('eng-9003')
    writeFileSync(join(unpushed, 'new.txt'), 'x')
    git(unpushed, 'add', 'new.txt')
    git(unpushed, 'commit', '-qm', 'wip')
    const dirty = add('eng-9004')
    writeFileSync(join(dirty, 'README.md'), 'changed\n')
    const gone = add('eng-9005')
    rmSync(gone, { recursive: true })

    const list = await listWorktreesCached(ws)
    const by = (name: string) => list.find((w) => w.path.endsWith(name))!
    expect(list).toHaveLength(5)
    expect(by('eng-9001')).toMatchObject({ verdict: 'active', reason: 'Pushed, no PR', ticket: 'ENG-9001' })
    expect(by('eng-9002')).toMatchObject({ verdict: 'active', reason: 'New, nothing committed yet', notableIgnored: ['.env'] })
    expect(by('eng-9003')).toMatchObject({ verdict: 'blocked', reason: '1 commit never pushed' })
    expect(by('eng-9004')).toMatchObject({ verdict: 'blocked', reason: '1 uncommitted change' })
    expect(by('eng-9005')).toMatchObject({ verdict: 'missing' })

    // Guards: only listed worktrees, never blocked ones, re-checked at removal time.
    await expect(removeWorktree('/somewhere/else')).rejects.toThrow('Refresh the list first')
    await expect(removeWorktree(unpushed)).rejects.toThrow('1 commit never pushed')
    writeFileSync(join(fresh, 'later.txt'), 'x')
    await expect(removeWorktree(fresh)).rejects.toThrow('It has uncommitted changes now')
    rmSync(join(fresh, 'later.txt'))

    // Asked to delete its branch too, but there's no merged or closed PR: the branch is kept.
    expect(await removeWorktree(pushed, true)).toEqual({ branchDeleted: false })
    expect(git(repo, 'branch', '--list', 'me/eng-9001').trim()).toContain('me/eng-9001')
    expect(existsSync(pushed)).toBe(false)
    await removeWorktree(fresh)
    expect(existsSync(fresh)).toBe(false)
    await pruneWorktrees(repo)

    const branches = git(repo, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean)
    expect(branches).toEqual(expect.arrayContaining(['me/eng-9001', 'me/eng-9002', 'me/eng-9003', 'me/eng-9004', 'me/eng-9005']))
    const left = (await listWorktreesCached(ws)).map((w) => w.path)
    expect(left.sort()).toEqual([unpushed, dirty].sort())
  })

  it("finds a session's worktrees from its folders, live or removed", async () => {
    const { ws, repo, add } = setup()
    const live = add('eng-9101')
    const gone = add('eng-9102')
    rmSync(gone, { recursive: true })
    mkdirSync(join(ws, 'evidence', 'ENG-9101'), { recursive: true })
    git(repo, 'worktree', 'add', '-q', '-b', 'me/side', join(ws, 'api-side'), 'origin/main')
    const cwds = [
      ws,
      join(repo, 'src'),
      join(live, 'pkg'),
      join(ws, 'evidence', 'ENG-9101'),
      gone,
      join(ws, 'api-wt', 'eng-9102', 'deep'),
      join(ws, 'api-side'),
      join(ws, 'scratch-gone'),
      '/elsewhere/api-1234'
    ]
    expect(await sessionWorktrees(ws, cwds)).toEqual([
      { path: live, label: 'api-wt/eng-9101', removed: false },
      { path: gone, label: 'api-wt/eng-9102', removed: true },
      { path: join(ws, 'api-side'), label: 'api-side', removed: false }
    ])
  })

  it('stops exactly the processes it was listed with, then removes it', async () => {
    const { ws, add } = setup()
    const wt = add('eng-9006')
    git(wt, 'push', '-q', '-u', 'origin', 'me/eng-9006')
    // One at its root, one in a folder inside it.
    mkdirSync(join(wt, 'src'))
    const procs = [spawn('sleep', ['300'], { cwd: wt }), spawn('sleep', ['301'], { cwd: join(wt, 'src') })]
    try {
      const [w] = await listWorktreesCached(ws)
      expect(w).toMatchObject({ verdict: 'blocked', reason: 'In use by sleep', afterStop: { verdict: 'active', reason: 'Pushed, no PR' } })
      expect(w.processes.map((p) => p.pid).sort()).toEqual(procs.map((p) => p.pid).sort())

      // Not asked to stop them: refused, nothing stopped.
      await expect(removeWorktree(wt)).rejects.toThrow('In use by sleep')
      expect(procs.every((p) => p.exitCode === null && p.signalCode === null)).toBe(true)

      // One the user wasn't shown: refused, nothing stopped.
      const late = spawn('sleep', ['302'], { cwd: wt })
      procs.push(late)
      await expect(removeWorktree(wt, false, true)).rejects.toThrow('Something else started in it since (sleep)')
      expect(procs.every((p) => p.exitCode === null && p.signalCode === null)).toBe(true)
      late.kill()
      await new Promise((r) => late.once('exit', r))

      await removeWorktree(wt, false, true)
      expect(existsSync(wt)).toBe(false)
      expect(procs.slice(0, 2).map((p) => p.signalCode)).toEqual(['SIGTERM', 'SIGTERM'])
    } finally {
      procs.forEach((p) => p.kill('SIGKILL'))
    }
  }, 30_000)
})
