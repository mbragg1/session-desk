import type { SessionSummary } from '../../shared/types'

/**
 * The sidebar entry for an unused new-session chat. Claude Code writes no
 * transcript until something is sent, so the app supplies the row; `name` is
 * what the user renamed it to (the transcript takes over once it exists).
 */
export function draftSummary(draft: { id: string; cwd: string }, name?: string): SessionSummary {
  return {
    id: draft.id,
    transcriptPath: '',
    startCwd: draft.cwd,
    title: name || 'New session',
    titleSource: name ? 'custom' : 'id',
    tickets: [],
    ticketSource: null,
    prs: [],
    entrypoint: 'cli',
    lastActivity: Date.now(),
    liveElsewhere: null,
    archived: false,
    groupId: null,
    pinned: false,
    activity: null,
    plan: 'none',
    worked: false,
    turnEndedAt: 0,
    model: null,
    effort: null,
    contextTokens: null,
    cwds: [draft.cwd],
    launch: null
  }
}
