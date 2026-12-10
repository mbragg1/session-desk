/** Stopping processes: shared by worktree removal and session deletion. */

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM: it exists but isn't ours to signal.
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export async function waitGone(pids: number[], ms: number): Promise<number[]> {
  const until = Date.now() + ms
  let left = pids.filter(alive)
  while (left.length && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100))
    left = left.filter(alive)
  }
  return left
}

/**
 * SIGTERM, then SIGKILL for any still running after `grace` ms. Resolves to
 * the pids still alive after that (normally none).
 */
export async function terminate(
  pids: number[],
  signal: (pid: number, sig: NodeJS.Signals) => void = (pid, sig) => process.kill(pid, sig),
  grace = 5000
): Promise<number[]> {
  const send = (pid: number, sig: NodeJS.Signals) => {
    try {
      signal(pid, sig)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw new Error(`Couldn't stop process ${pid}: ${(e as Error).message}`)
    }
  }
  pids.forEach((pid) => send(pid, 'SIGTERM'))
  const left = await waitGone(pids, grace)
  left.forEach((pid) => send(pid, 'SIGKILL'))
  return waitGone(left, 2000)
}
