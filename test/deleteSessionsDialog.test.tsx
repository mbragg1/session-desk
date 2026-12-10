import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { blockedReason, DeleteSessionsDialog, summarizeRig } from '../src/renderer/src/components/DeleteSessionsDialog'
import { session } from './helpers'

describe('the delete confirmation', () => {
  it('summarizes what is running by name, most first', () => {
    expect(summarizeRig([{ command: 'monty' }, { command: 'python' }, { command: 'python' }])).toBe('python ×2, monty')
  })

  it('skips sessions that are open, naming where', () => {
    const here = session({ id: 'h', title: 'Here' })
    const away = session({ id: 'w', title: 'Away', liveElsewhere: { pid: 1, entrypoint: 'cli' } })
    const idle = session({ id: 'i', title: 'Idle' })
    expect(blockedReason(here, true)).toBe('running here')
    expect(blockedReason(away, false)).toBe('open in cli')
    expect(blockedReason(idle, false)).toBeNull()
    const html = renderToStaticMarkup(
      <DeleteSessionsDialog sessions={[here, away, idle]} running={new Set(['h'])} onCancel={() => {}} onDone={() => {}} notify={() => {}} />
    )
    expect(html).toContain('Delete 1 session?')
    expect(html).toContain('Skipped, still open: Here (running here), Away (open in cli)')
    expect(html).toContain('Looking for processes they started')
  })
})
