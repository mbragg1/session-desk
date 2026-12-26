import { describe, expect, it } from 'vitest'
import { claudeArgs } from '../src/main/pty'

const id = '55555555-5555-4555-8555-555555555555'

describe('the arguments a session’s claude starts with', () => {
  it('resumes or starts under the session id, with nothing else by default', () => {
    expect(claudeArgs({ sessionId: id, resume: true })).toEqual(['--resume', id])
    expect(claudeArgs({ sessionId: id, resume: false })).toEqual(['--session-id', id])
  })

  it('adds --chrome only for a session that chose it', () => {
    expect(claudeArgs({ sessionId: id, resume: true, launch: { chrome: true, at: 1 } })).toEqual(['--resume', id, '--chrome'])
    expect(claudeArgs({ sessionId: id, resume: true, launch: { chrome: false, at: 1 } })).toEqual(['--resume', id])
    expect(claudeArgs({ sessionId: id, resume: true, launch: { model: 'sonnet', at: 1 } })).not.toContain('--chrome')
  })

  it('keeps the model, effort and Bypass alongside it, and the opening turn last', () => {
    const launch = { model: 'claude-opus-5-5', effort: 'high', permissionMode: 'bypassPermissions' as const, chrome: true, at: 1 }
    expect(claudeArgs({ sessionId: id, resume: true, launch })).toEqual([
      '--resume', id, '--model', 'claude-opus-5-5', '--effort', 'high', '--chrome', '--permission-mode', 'bypassPermissions'
    ])
    const args = claudeArgs({ sessionId: id, resume: false, kickoff: 'plan', launch }, 'brief', 'go')
    expect(args.slice(-2)).toEqual(['--', 'go'])
    expect(args).toContain('--chrome')
  })

  it('a plan kickoff starts in plan mode, not Bypass', () => {
    const launch = { permissionMode: 'bypassPermissions' as const, at: 1 }
    const args = claudeArgs({ sessionId: id, resume: false, kickoff: 'plan', launch }, 'brief', 'go')
    expect(args).toContain('plan')
    expect(args).not.toContain('bypassPermissions')
    expect(args).toEqual(expect.arrayContaining(['--append-system-prompt', 'brief']))
  })
})
