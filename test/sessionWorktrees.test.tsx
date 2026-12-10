import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { WorktreesLine } from '../src/renderer/src/components/SessionHeader'

describe('the Worktrees line on a session', () => {
  const worktrees = [
    { path: '/w/api-1234', label: 'api-1234', removed: false },
    { path: '/w/web-1234', label: 'web-1234', removed: true }
  ]

  it('links the live ones and marks the removed ones', () => {
    const html = renderToStaticMarkup(<WorktreesLine worktrees={worktrees} onOpen={() => {}} />)
    expect(html).toContain('Worktrees:')
    expect(html).toMatch(/<button[^>]*>api-1234<\/button>/)
    expect(html).toMatch(/<code class="muted">web-1234<\/code><span class="muted"> \(removed\)<\/span>/)
  })

  it('lists the live ones first', () => {
    const html = renderToStaticMarkup(<WorktreesLine worktrees={[worktrees[1], worktrees[0]]} />)
    expect(html.indexOf('api-1234')).toBeLessThan(html.indexOf('web-1234'))
  })

  it('says Worktree for one', () => {
    expect(renderToStaticMarkup(<WorktreesLine worktrees={worktrees.slice(0, 1)} />)).toContain('Worktree:')
  })
})
