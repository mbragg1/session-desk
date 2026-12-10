import { describe, expect, it } from 'vitest'
import { draftSummary } from '../src/renderer/src/draft'

describe('draftSummary', () => {
  it('lists an unprompted chat as a New session in its folder', () => {
    const s = draftSummary({ id: 'd1', cwd: '/work/app' })
    expect(s).toMatchObject({ id: 'd1', title: 'New session', titleSource: 'id', startCwd: '/work/app', transcriptPath: '' })
  })

  it('shows the name the user gave it', () => {
    expect(draftSummary({ id: 'd1', cwd: '/work/app' }, 'Refresh bug')).toMatchObject({ title: 'Refresh bug', titleSource: 'custom' })
  })
})
