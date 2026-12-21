import type { LinearStatus } from '../../shared/types'

const RECHECK_MS = 30_000

interface Target {
  addEventListener(type: string, fn: () => void): void
  removeEventListener(type: string, fn: () => void): void
}

/**
 * Linear is asked once at launch, and a launch at login can come before the
 * network does. While the app shows "not connected", ask again: on a timer,
 * when the network returns and when the window gets focus. Without a saved
 * key the check never leaves the app. Returns the stop function.
 */
export function recheckLinear(
  check: () => Promise<LinearStatus>,
  onConnected: (status: LinearStatus) => void,
  target: Target = window,
  everyMs = RECHECK_MS
): () => void {
  let stopped = false
  let asking = false
  const ask = (): void => {
    if (stopped || asking) return
    asking = true
    check()
      .then((s) => {
        if (!stopped && s.connected) onConnected(s)
      })
      .catch(() => {})
      .finally(() => {
        asking = false
      })
  }
  const timer = setInterval(ask, everyMs)
  target.addEventListener('online', ask)
  target.addEventListener('focus', ask)
  return () => {
    stopped = true
    clearInterval(timer)
    target.removeEventListener('online', ask)
    target.removeEventListener('focus', ask)
  }
}
