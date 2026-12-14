import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DISPLAYS_SETTLE_MS, reachableBounds, WindowRebuilder } from '../src/main/windowRebuild'
import { restoreState, type OpenTerm, type WindowState } from '../src/renderer/src/handover'

describe('WindowRebuilder', () => {
  let auto = true
  let busy = false
  let defer = false
  const rebuild = vi.fn()
  const make = () => new WindowRebuilder({ auto: () => auto, busy: () => busy, deferAuto: () => defer, rebuild })
  beforeEach(() => {
    vi.useFakeTimers()
    auto = true
    busy = defer = false
    rebuild.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it('rebuilds once, after the displays settle', () => {
    const r = make()
    r.displaysChanged()
    vi.advanceTimersByTime(DISPLAYS_SETTLE_MS - 1)
    r.displaysChanged()
    vi.advanceTimersByTime(DISPLAYS_SETTLE_MS - 1)
    expect(rebuild).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    r.check()
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('leaves the window alone when the setting is off, but the menu item still works', () => {
    auto = false
    const r = make()
    r.displaysChanged()
    vi.advanceTimersByTime(60_000)
    expect(rebuild).not.toHaveBeenCalled()
    r.request()
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('waits while the window is off screen, then rebuilds when it is back', () => {
    defer = true
    const r = make()
    r.displaysChanged()
    vi.advanceTimersByTime(60_000)
    expect(rebuild).not.toHaveBeenCalled()
    defer = false
    r.check()
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('never interrupts a session that is starting, even from the menu', () => {
    busy = defer = true
    const r = make()
    r.request()
    expect(rebuild).not.toHaveBeenCalled()
    busy = false
    r.check()
    expect(rebuild).toHaveBeenCalledTimes(1)
  })

  it('forgets a pending rebuild when the window is closed', () => {
    const r = make()
    r.displaysChanged()
    r.cancel()
    vi.advanceTimersByTime(60_000)
    r.check()
    expect(rebuild).not.toHaveBeenCalled()
  })
})

describe('reachableBounds', () => {
  const main = { x: 0, y: 25, width: 1512, height: 900 }
  it('keeps a window that is on any display', () => {
    const b = { x: -1800, y: 100, width: 1440, height: 900 }
    expect(reachableBounds(b, [main, { x: -1920, y: 0, width: 1920, height: 1080 }], main)).toBe(b)
  })
  it('brings a window from a display that is gone onto the fallback', () => {
    expect(reachableBounds({ x: -1800, y: 100, width: 1600, height: 1000 }, [main], main)).toEqual(main)
  })
})

describe('restoreState', () => {
  const term = (over: Partial<OpenTerm>): OpenTerm => ({ id: 'a', resume: false, cwd: '/work', gen: 0, exited: false, addedAt: 1, ...over })
  const state = (terms: OpenTerm[]): WindowState => ({ nav: { kind: 'new' }, draft: { id: 'a', cwd: '/work' }, draftNames: { a: 'idea' }, pending: {}, terms, launchChoice: {} })

  it('is null for an ordinary window', () => {
    expect(restoreState(null)).toBeNull()
    expect(restoreState({ state: null, running: [] })).toBeNull()
  })
  it('keeps the unused chat, and never sends an opening turn again', () => {
    const r = restoreState({ state: state([term({ ticket: 'ENG-1', kickoff: 'plan' })]), running: ['a'] })!
    expect(r.draft).toEqual({ id: 'a', cwd: '/work' })
    expect(r.draftNames).toEqual({ a: 'idea' })
    expect(r.terms[0]).toMatchObject({ id: 'a', exited: false, kickoff: undefined })
  })
  it('shows a session that ended meanwhile as exited instead of starting it', () => {
    expect(restoreState({ state: state([term({})]), running: [] })!.terms[0].exited).toBe(true)
  })
})
