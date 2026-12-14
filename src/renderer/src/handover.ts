import type { Kickoff, PrBranch, SessionLaunch, SessionSummary, WindowHandover } from '../../shared/types'
import type { Nav } from './components/Sidebar'

export interface OpenTerm {
  id: string
  resume: boolean
  cwd: string
  ticket?: string
  /** Opening turn, sent once: a restart clears it. */
  kickoff?: Kickoff
  prBranch?: PrBranch
  /** Bumped to remount (restart) a terminal after its process exits. */
  gen: number
  exited: boolean
  exitCode?: number
  /** When it was opened or restarted: its terminal stays loaded a while so the process starts and settles. */
  addedAt: number
}

/**
 * What only the window knows. Main keeps the latest copy, and gives it to the
 * window that replaces this one: without it an unused chat (and whatever is
 * typed in it) would keep running with nothing in the app pointing to it.
 */
export interface WindowState {
  nav: Nav
  draft: { id: string; cwd: string } | null
  draftNames: Record<string, string>
  pending: Record<string, SessionSummary>
  terms: OpenTerm[]
  launchChoice: Record<string, SessionLaunch>
}

/**
 * The state to open a replacement window with. Terminals attach to processes
 * still running; one that ended meanwhile is shown as exited, never started
 * again, and no opening turn is ever sent twice.
 */
export function restoreState(handover: WindowHandover | null): WindowState | null {
  if (!handover?.state) return null
  const state = handover.state as WindowState
  const running = new Set(handover.running)
  return {
    ...state,
    terms: state.terms.map((t) => ({ ...t, kickoff: undefined, prBranch: undefined, exited: !running.has(t.id) }))
  }
}
