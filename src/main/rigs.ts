import { terminate } from './processes'
import { run } from './worktrees'

/**
 * Processes a Claude Code session started: dev servers, port-forwards, test
 * stacks. Claude Code puts CLAUDE_CODE_SESSION_ID in the environment of
 * everything its tools run, and children inherit it, so a server left running
 * after the session ended (its parent now launchd) still names the session.
 *
 * Environments hold secrets: they are read here only to find that one
 * variable, and nothing else from them is kept, logged or returned.
 */

export interface RigProcess {
  pid: number
  /** Executable name, e.g. python3.12. */
  command: string
}

interface Proc {
  pid: number
  ppid: number
  command: string
  /** The session id in its environment; '' when it has none or macOS hides it. */
  session: string
  /** macOS hides system binaries' environments (/bin/bash, /bin/sleep). */
  hidden: boolean
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SESSION_VAR = /(?:^| )CLAUDE_CODE_SESSION_ID=([0-9a-f-]{36})(?= |$)/

const byPid = (text: string): Map<number, string> => {
  const m = new Map<number, string>()
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+) ?(.*)$/.exec(line)
    if (match) m.set(Number(match[1]), match[2])
  }
  return m
}

/**
 * Joins three `ps` listings: pid/ppid/comm, the command lines, and the command
 * lines with environments appended (`ps -E`). The environment is what -E adds
 * past the plain command line, so text in a command's own arguments (a shell
 * running `grep CLAUDE_CODE_SESSION_ID=…`) never counts.
 */
export function parseProcs(names: string, commands: string, withEnv: string): Proc[] {
  const cmd = byPid(commands)
  const env = byPid(withEnv)
  const procs: Proc[] = []
  for (const line of names.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    const pid = Number(m[1])
    const plain = cmd.get(pid)
    const full = env.get(pid)
    // Gone or replaced between the listings: nothing to go on.
    if (plain === undefined || full === undefined || !full.startsWith(plain)) continue
    const extra = full.slice(plain.length).trimStart()
    procs.push({
      pid,
      ppid: Number(m[2]),
      command: m[3].trim().split('/').pop() || m[3].trim(),
      session: SESSION_VAR.exec(extra)?.[1] ?? '',
      hidden: extra === ''
    })
  }
  return procs
}

/**
 * Each session's processes: those whose environment names it, every
 * descendant of those, and the parents above them whose environment macOS
 * hides (a `bash supervise` script that restarts a port-forward), up to
 * launchd. `protect`: never these nor anything under them (this app, and so
 * every session running in it): an app launched from a Claude session's shell
 * carries that session's id too.
 */
export function rigsBySession(procs: Proc[], sessionIds: string[], protect: number[] = []): Map<string, RigProcess[]> {
  const pids = new Map(procs.map((p) => [p.pid, p]))
  const children = new Map<number, Proc[]>()
  for (const p of procs) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p])
  const exclude = new Set<number>()
  const shield = (pid: number) => {
    if (exclude.has(pid)) return
    exclude.add(pid)
    for (const c of children.get(pid) ?? []) shield(c.pid)
  }
  protect.forEach(shield)
  const out = new Map<string, RigProcess[]>()
  for (const id of sessionIds) {
    const found = new Set<number>()
    const add = (p: Proc) => {
      if (found.has(p.pid) || exclude.has(p.pid)) return
      found.add(p.pid)
      for (const c of children.get(p.pid) ?? []) add(c)
    }
    for (const p of procs) {
      if (p.session !== id) continue
      add(p)
      for (let up = pids.get(p.ppid); up && up.pid > 1 && up.hidden; up = pids.get(up.ppid)) add(up)
    }
    out.set(
      id,
      [...found].sort((a, b) => a - b).map((pid) => ({ pid, command: pids.get(pid)!.command }))
    )
  }
  return out
}

async function listProcs(): Promise<Proc[]> {
  const uid = String(process.getuid?.() ?? '')
  const ps = (...args: string[]) => run('ps', ['-ww', ...(uid ? ['-U', uid] : ['-A']), ...args])
  const [names, commands, withEnv] = await Promise.all([
    ps('-o', 'pid=,ppid=,comm='),
    ps('-o', 'pid=,command='),
    ps('-E', '-o', 'pid=,command=')
  ])
  return parseProcs(names.out, commands.out, withEnv.out)
}

/**
 * The processes each session started that are still running. Never this app
 * nor anything under a running `claude`: a live session's tools are its own,
 * not leftovers of whatever is being deleted.
 */
export async function sessionRigs(sessionIds: string[]): Promise<Record<string, RigProcess[]>> {
  const ids = sessionIds.filter((id) => UUID.test(id))
  const procs = await listProcs()
  const live = procs.filter((p) => p.command === 'claude').map((p) => p.pid)
  return Object.fromEntries(rigsBySession(procs, ids, [process.pid, ...live]))
}

/**
 * Stops everything a session started, looking again after each round so a
 * supervisor's restarts are caught too. Throws, naming them, if some still
 * run after three rounds. Resolves to how many were stopped.
 */
export async function stopSessionRigs(
  sessionId: string,
  find: (id: string) => Promise<RigProcess[]> = async (id) => (await sessionRigs([id]))[id] ?? [],
  grace = 5000
): Promise<number> {
  const stopped = new Set<number>()
  for (let round = 0; round < 3; round++) {
    const now = await find(sessionId)
    if (!now.length) return stopped.size
    now.forEach((p) => stopped.add(p.pid))
    await terminate(
      now.map((p) => p.pid),
      undefined,
      grace
    )
  }
  const left = await find(sessionId)
  if (left.length) {
    throw new Error(`${left.length} process${left.length > 1 ? 'es' : ''} it started would not stop (${[...new Set(left.map((p) => p.command))].join(', ')})`)
  }
  return stopped.size
}
