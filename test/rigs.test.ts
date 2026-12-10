import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseProcs, rigsBySession, sessionRigs, stopSessionRigs } from '../src/main/rigs'
import { alive } from '../src/main/processes'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('finding the processes a session started', () => {
  // pid ppid comm / pid command / pid command + environment
  const names = ['  10     1 /usr/bin/python3', '  11    10 node', '  12     1 /bin/bash', '  13    12 kubectl', '  14    13 /bin/sleep', '  20     1 zsh', '  30     1 node', '  40     1 /Applications/X.app/Contents/MacOS/X', '  41    40 node'].join('\n')
  const commands = ['10 python3 -m uvicorn app', '11 node server.js', '12 bash supervise', '13 kubectl port-forward', '14 sleep 5', `20 zsh -c grep CLAUDE_CODE_SESSION_ID=${A}`, '30 node other.js', '40 X', '41 node child.js'].join('\n')
  const withEnv = [
    `10 python3 -m uvicorn app PATH=/bin CLAUDE_CODE_SESSION_ID=${A} SECRET=x`,
    `11 node server.js CLAUDE_CODE_SESSION_ID=${A}`,
    '12 bash supervise',
    `13 kubectl port-forward HOME=/h CLAUDE_CODE_SESSION_ID=${A}`,
    '14 sleep 5',
    `20 zsh -c grep CLAUDE_CODE_SESSION_ID=${A} PATH=/bin`,
    `30 node other.js CLAUDE_CODE_SESSION_ID=${B}`,
    `40 X CLAUDE_CODE_SESSION_ID=${A}`,
    `41 node child.js HOME=/h`
  ].join('\n')

  it('reads the id from the environment only, never the command line', () => {
    const procs = parseProcs(names, commands, withEnv)
    const by = new Map(procs.map((p) => [p.pid, p]))
    expect(by.get(10)).toMatchObject({ command: 'python3', session: A, hidden: false })
    expect(by.get(20)).toMatchObject({ session: '', hidden: false })
    expect(by.get(12)).toMatchObject({ command: 'bash', session: '', hidden: true })
  })

  it('takes descendants and hidden-environment parents, and never a protected tree', () => {
    const procs = parseProcs(names, commands, withEnv)
    const rigs = rigsBySession(procs, [A, B], [40])
    // The supervisor (bash, hidden) above kubectl, and sleep below it, go with it.
    expect(rigs.get(A)!.map((p) => p.pid)).toEqual([10, 11, 12, 13, 14])
    expect(rigs.get(B)!.map((p) => p.command)).toEqual(['node'])
    // Unprotected, the app named by the id (and its child) would be taken.
    expect(rigsBySession(procs, [A]).get(A)!.map((p) => p.pid)).toContain(41)
  })
})

describe('stopping a deleted session’s leftovers', () => {
  it('finds orphaned servers by session id and stops them, supervisor included', async () => {
    const id = randomUUID()
    const env = { ...process.env, CLAUDE_CODE_SESSION_ID: id }
    // Orphans, as a session leaves them: the starting shell exits, launchd adopts them.
    // One plain server, and a loop that restarts its server when it dies.
    const server = `"${process.execPath}" -e "setTimeout(()=>{},60000)"`
    spawn('/bin/sh', ['-c', `${server} & ( while true; do ${server}; done ) & exit 0`], { env, stdio: 'ignore' })
    const other = randomUUID()
    spawn('/bin/sh', ['-c', `${server} & exit 0`], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: other }, stdio: 'ignore' })
    try {
      let found: { pid: number; command: string }[] = []
      for (let i = 0; i < 30 && found.filter((p) => p.command === 'node').length < 2; i++) {
        await new Promise((r) => setTimeout(r, 100))
        found = (await sessionRigs([id]))[id]
      }
      expect(found.filter((p) => p.command === 'node')).toHaveLength(2)
      expect(found.some((p) => p.command === 'sh')).toBe(true)

      expect(await stopSessionRigs(id, undefined, 2000)).toBeGreaterThanOrEqual(3)
      expect((await sessionRigs([id]))[id]).toEqual([])
      expect(found.every((p) => !alive(p.pid))).toBe(true)
      // Another session's server is untouched.
      expect((await sessionRigs([other]))[other]).toHaveLength(1)
    } finally {
      for (const s of [id, other]) for (const p of (await sessionRigs([s]))[s]) process.kill(p.pid, 'SIGKILL')
    }
  }, 30_000)

  it('refuses, naming them, when something will not stop', async () => {
    const stubborn = [{ pid: 999999, command: 'stubborn' }]
    await expect(stopSessionRigs(A, async () => stubborn, 10)).rejects.toThrow('1 process it started would not stop (stubborn)')
  })
})
