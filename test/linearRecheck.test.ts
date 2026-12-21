import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recheckLinear } from '../src/renderer/src/linearRecheck'
import type { LinearStatus } from '../src/shared/types'

const UP: LinearStatus = { connected: true, viewer: 'Ada', workspace: { urlKey: 'acme', teamKeys: ['ENG'] } }
const DOWN: LinearStatus = { connected: false, error: 'fetch failed' }

function fakeTarget() {
  const fns = new Map<string, Set<() => void>>()
  return {
    addEventListener: (t: string, fn: () => void) => void (fns.get(t) ?? fns.set(t, new Set()).get(t)!).add(fn),
    removeEventListener: (t: string, fn: () => void) => void fns.get(t)?.delete(fn),
    fire: (t: string) => [...(fns.get(t) ?? [])].forEach((fn) => fn()),
    count: () => [...fns.values()].reduce((n, s) => n + s.size, 0)
  }
}

describe('recheckLinear', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('keeps asking until Linear answers, then reports it', async () => {
    const check = vi.fn<() => Promise<LinearStatus>>().mockResolvedValueOnce(DOWN).mockResolvedValue(UP)
    const onConnected = vi.fn()
    recheckLinear(check, onConnected, fakeTarget(), 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onConnected).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(onConnected).toHaveBeenCalledWith(UP)
  })

  it('asks again when the network returns or the window gets focus', async () => {
    const check = vi.fn<() => Promise<LinearStatus>>().mockResolvedValue(DOWN)
    const target = fakeTarget()
    recheckLinear(check, vi.fn(), target, 60_000)
    target.fire('online')
    await vi.advanceTimersByTimeAsync(0)
    target.fire('focus')
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('does not stack checks while one is in flight', async () => {
    let answer: (s: LinearStatus) => void = () => {}
    const check = vi.fn(() => new Promise<LinearStatus>((r) => (answer = r)))
    const target = fakeTarget()
    recheckLinear(check, vi.fn(), target, 60_000)
    target.fire('focus')
    target.fire('online')
    expect(check).toHaveBeenCalledTimes(1)
    answer(DOWN)
    await vi.advanceTimersByTimeAsync(0)
    target.fire('focus')
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('stops: no more checks, and a late answer is dropped', async () => {
    let answer: (s: LinearStatus) => void = () => {}
    const check = vi.fn(() => new Promise<LinearStatus>((r) => (answer = r)))
    const onConnected = vi.fn()
    const target = fakeTarget()
    const stop = recheckLinear(check, onConnected, target, 1000)
    target.fire('focus')
    stop()
    answer(UP)
    await vi.advanceTimersByTimeAsync(5000)
    expect(onConnected).not.toHaveBeenCalled()
    expect(check).toHaveBeenCalledTimes(1)
    expect(target.count()).toBe(0)
  })
})
