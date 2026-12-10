import { useEffect, useState } from 'react'
import type { SessionSummary } from '../../../shared/types'
import { errorMessage } from '../format'

type Rigs = Record<string, { pid: number; command: string }[]>

/** "python ×22, monty": what is running, by name, most first. */
export function summarizeRig(procs: { command: string }[]): string {
  const counts = new Map<string, number>()
  for (const p of procs) counts.set(p.command, (counts.get(p.command) ?? 0) + 1)
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => (n > 1 ? `${c} ×${n}` : c))
    .join(', ')
}

/** Why a session can't be deleted now, or null. */
export function blockedReason(s: SessionSummary, runningHere: boolean): string | null {
  if (runningHere) return 'running here'
  if (s.liveElsewhere) return `open in ${s.liveElsewhere.entrypoint}`
  return null
}

/**
 * Confirms deleting one session or several. Each one's leftover processes
 * (dev servers, test stacks it started) are found first and shown: deleting
 * stops them, so nothing is orphaned. Open sessions are skipped and named.
 */
export function DeleteSessionsDialog({
  sessions,
  running,
  onCancel,
  onDone,
  notify
}: {
  sessions: SessionSummary[]
  running: Set<string>
  onCancel: () => void
  /** Called with the ids actually deleted. */
  onDone: (deleted: string[]) => void
  notify: (text: string, kind?: 'info' | 'error') => void
}) {
  const [rigs, setRigs] = useState<Rigs | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const targets = sessions.filter((s) => !blockedReason(s, running.has(s.id)))
  const skipped = sessions.filter((s) => blockedReason(s, running.has(s.id)))
  const one = sessions.length === 1

  useEffect(() => {
    let live = true
    window.desk
      .sessionRigs(targets.map((s) => s.id))
      .then((r) => live && setRigs(r))
      .catch(() => live && setRigs({}))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets.map((s) => s.id).join()])

  const withRigs = targets.filter((s) => rigs?.[s.id]?.length)
  const processCount = withRigs.reduce((n, s) => n + rigs![s.id].length, 0)

  const run = async () => {
    const deleted: string[] = []
    const failed: string[] = []
    let stopped = 0
    for (const [i, s] of targets.entries()) {
      setBusy(rigs?.[s.id]?.length ? `Stopping what “${s.title}” left running…` : `Deleting ${i + 1} of ${targets.length}…`)
      try {
        stopped += (await window.desk.deleteSession(s.id)).stopped
        deleted.push(s.id)
      } catch (e) {
        failed.push(`${s.title}: ${errorMessage(e)}`)
      }
    }
    setBusy(null)
    onDone(deleted)
    const what = deleted.length === 1 ? `“${targets.find((s) => s.id === deleted[0])!.title}”` : `${deleted.length} sessions`
    const also = stopped ? `; stopped ${stopped} process${stopped === 1 ? '' : 'es'} left running` : ''
    if (failed.length) notify(`Moved ${what} to the Trash${also}. ${failed.length} not deleted: ${failed[0]}`, 'error')
    else notify(`Moved ${what} to the Trash${also}`)
  }

  return (
    <div className="modal-backdrop" onMouseDown={busy ? undefined : onCancel}>
      <div className="modal modal-wide" role="alertdialog" aria-label="Delete sessions" onMouseDown={(e) => e.stopPropagation()}>
        <h1>{one ? `Delete “${sessions[0].title}”?` : `Delete ${targets.length} session${targets.length === 1 ? '' : 's'}?`}</h1>
        <p>
          {one ? 'Its transcript' : 'Their transcripts'} and Claude Code&rsquo;s per-session files (rewind checkpoints, session env)
          move to the Trash. You can still put them back from Finder until the Trash is emptied.
        </p>

        {targets.length > 0 &&
          (rigs === null ? (
            <p className="muted">Looking for processes {one ? 'it' : 'they'} started…</p>
          ) : processCount === 0 ? (
            <p className="muted">Nothing {one ? 'it' : 'they'} started is still running.</p>
          ) : (
            <div className="warn">
              First stops the {processCount} process{processCount === 1 ? '' : 'es'} {one ? 'it' : 'they'} left running (dev
              servers, test stacks), with SIGTERM, then SIGKILL after 5 seconds:
              <ul className="wt-confirm-list">
                {withRigs.map((s) => (
                  <li key={s.id} title={rigs![s.id].map((p) => `${p.command} (pid ${p.pid})`).join('\n')}>
                    {!one && <>{s.title} · </>}
                    <code>{summarizeRig(rigs![s.id])}</code>
                  </li>
                ))}
              </ul>
            </div>
          ))}

        {skipped.length > 0 && (
          <div className="warn">
            {one ? 'It is' : `Skipped, still open:`}{' '}
            {skipped.map((s) => `${one ? '' : `${s.title} `}(${blockedReason(s, running.has(s.id))})`).join(', ')}.{' '}
            {one ? 'Stop it first.' : 'Stop them first to delete them.'}
          </div>
        )}

        {!one && targets.length > 0 && (
          <ul className="wt-confirm-list">
            {targets.map((s) => (
              <li key={s.id}>{s.title}</li>
            ))}
          </ul>
        )}

        <div className="modal-actions">
          {busy && <span className="muted">{busy}</span>}
          <button className="btn" autoFocus onClick={onCancel} disabled={!!busy}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={run} disabled={!!busy || rigs === null || targets.length === 0}>
            {processCount ? 'Stop & delete' : 'Delete'}
            {targets.length > 1 ? ` ${targets.length}` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
