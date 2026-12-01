import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PrPanel, sessionPrs } from '../src/renderer/src/components/SessionHeader'
import type { LinearIssue, PrLink } from '../src/shared/types'

const pr = (number: number, repo = 'acme/api'): PrLink => ({
  repo,
  number,
  url: `https://github.com/${repo}/pull/${number}`
})
const issue = (identifier: string, prs: PrLink[]): LinearIssue =>
  ({ identifier, title: 't', url: 'u', state: { id: 's', name: 'Done', type: 'completed', color: '#000' }, prs }) as unknown as LinearIssue

const text = (prs: PrLink[]) => renderToStaticMarkup(<PrPanel prs={prs} sessionId="s" />).replace(/<[^>]+>/g, ' ')

describe('sessionPrs', () => {
  it("adds the ticket's Linear-attached PRs a fresh session never opened", () => {
    // Opening a Done card starts a new session; its PR lives on the ticket.
    const shown = sessionPrs([], issue('ENG-8814', [pr(9198)]))
    expect(shown.map((p) => [p.number, p.ticketOnly])).toEqual([[9198, 'ENG-8814']])
    expect(text(shown)).toContain('via ticket')
  })

  it("keeps the session's own copy (with its local and deploy state) when both have it", () => {
    const own = { ...pr(9198), local: { worktree: 'w', ahead: 0, behind: 0 } }
    const shown = sessionPrs([own, pr(812, 'acme/web')], issue('ENG-8814', [pr(9198)]))
    expect(shown).toHaveLength(2)
    expect(shown[0]).toBe(own)
    expect(shown.some((p) => p.ticketOnly)).toBe(false)
  })

  it('is just the session PRs without a ticket', () => {
    expect(sessionPrs([pr(1)], null)).toEqual([pr(1)])
    expect(text([])).toContain('No PRs from this session or its ticket')
  })
})

describe('PrPanel focus (opened from a card through another session)', () => {
  const merged = (n: number): PrLink => ({ ...pr(n), info: { title: `PR ${n}`, state: 'MERGED', draft: false, headRef: `b${n}` } })
  const open = (n: number): PrLink => ({ ...pr(n), info: { title: `PR ${n}`, state: 'OPEN', draft: false, headRef: `b${n}` } })
  const html = (prs: PrLink[], urls: string[]) =>
    renderToStaticMarkup(<PrPanel prs={prs} sessionId="s" focus={urls.length ? { ticket: 'ENG-8814', prUrls: urls } : undefined} />)

  it("puts the card's PR first and marks it, even when merged", () => {
    const prs = [open(9201), merged(9144), merged(9198)]
    expect(html(prs, [])).toContain('Show 2 merged and closed')
    const focused = html(prs, [pr(9198).url])
    expect(focused.match(/class="pr-focus"/g)).toHaveLength(1)
    // First row, labelled with the card's ticket; the other merged PR stays folded.
    expect(focused.indexOf('pull/9198')).toBeLessThan(focused.indexOf('pull/9201'))
    expect(focused).toMatch(/class="pr-focus".*pull\/9198.*ENG-8814/s)
    expect(focused).toContain('Show 1 merged and closed')
  })

  it('without a focus, the order is unchanged', () => {
    const plain = html([open(9201), merged(9144)], [])
    expect(plain).not.toContain('pr-focus')
    expect(plain).toContain('Show 1 merged and closed')
})
})

describe('PrPanel refresh', () => {
  it('offers a Refresh while there are PRs to re-read, and none otherwise', () => {
    expect(renderToStaticMarkup(<PrPanel prs={[pr(1)]} sessionId="s" />)).toContain('Refresh</button>')
    expect(renderToStaticMarkup(<PrPanel prs={[]} sessionId="s" />)).not.toContain('pr-refresh')
  })
})

describe('removing a PR from the session view', () => {
  const open = (n: number): PrLink => ({ ...pr(n), info: { title: `PR ${n}`, state: 'OPEN', draft: false, headRef: `b${n}` } })
  const html = (prs: PrLink[], hidden?: string[]) => renderToStaticMarkup(<PrPanel prs={prs} sessionId="s" hidden={hidden} />)

  it('every listed PR has a remove button', () => {
    expect(html([open(1), open(2)]).match(/class="pr-remove"/g)).toHaveLength(2)
  })

  it('a removed PR leaves the list, folded under a count to restore it from', () => {
    const out = html([open(1), open(2)], [pr(2).url])
    expect(out).toContain('pull/1')
    expect(out).not.toContain('pull/2')
    expect(out).toContain('Show 1 removed')
    expect(out.match(/class="pr-remove"/g)).toHaveLength(1)
  })

  it('with every PR removed, the way back is still there (not the empty message)', () => {
    const out = html([open(1)], [pr(1).url])
    expect(out).toContain('Show 1 removed')
    expect(out).not.toContain('No PRs from this session')
    expect(out).not.toContain('pr-refresh')
  })

  it('a removed link the session no longer has is ignored', () => {
    expect(html([open(1)], [pr(99).url])).not.toContain('removed')
  })
})

describe('related PRs in the session view', () => {
  const banner: PrLink = { ...pr(9207), info: { title: 'Remove old banner', state: 'MERGED', draft: false, headRef: 'sam/remove-banner', mentions: [] } }

  it("marks a ticket PR that doesn't name the ticket as related, with no state chip", () => {
    const shown = sessionPrs([], issue('ENG-8825', [banner]))
    expect(shown[0].related).toBe(true)
    const out = text(shown)
    expect(out).toContain('related, merged')
    expect(out).not.toContain('Merged')
    expect(out).not.toContain('via ticket')
  })

  it('a ticket PR that names it stays "via ticket"', () => {
    const fix: PrLink = { ...banner, number: 9300, url: pr(9300).url, info: { ...banner.info!, mentions: ['ENG-8825'] } }
    const shown = sessionPrs([], issue('ENG-8825', [fix]))
    expect(shown[0].related).toBe(false)
    expect(text(shown)).toContain('via ticket')
  })
})

