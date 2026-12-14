export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** How long the displays must stay unchanged first: one Screen Sharing connection changes them several times. */
export const DISPLAYS_SETTLE_MS = 1500

/**
 * Decides when to replace a window that may have stopped drawing. Over Screen
 * Sharing, a window can stay frozen after the displays change while the app
 * behind it works; a new window draws again.
 */
export class WindowRebuilder {
  private timer: NodeJS.Timeout | undefined
  private wanted: 'auto' | 'manual' | null = null

  constructor(
    private opts: {
      /** Rebuild on display changes ("Draw for screen sharing")? Read each time, so the setting applies at once. */
      auto: () => boolean
      /** Something is under way that replacing the window would break, whoever asked. */
      busy: () => boolean
      /** The window isn't on screen, or shows something only it holds: an automatic rebuild waits. */
      deferAuto: () => boolean
      rebuild: () => void
    }
  ) {}

  displaysChanged(): void {
    if (!this.opts.auto()) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.wanted ??= 'auto'
      this.check()
    }, DISPLAYS_SETTLE_MS)
  }

  /** The menu item. */
  request(): void {
    this.wanted = 'manual'
    this.check()
  }

  /** Call when whatever held a rebuild back may have ended. */
  check(): void {
    if (!this.wanted || this.opts.busy()) return
    if (this.wanted === 'auto' && this.opts.deferAuto()) return
    this.cancel()
    this.opts.rebuild()
  }

  /** The window was closed: the next one is new anyway. */
  cancel(): void {
    clearTimeout(this.timer)
    this.wanted = null
  }
}

/** `bounds` as they are if the window's title bar can be reached on a display, else moved and shrunk into `fallback`. */
export function reachableBounds(bounds: Rect, areas: Rect[], fallback: Rect): Rect {
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + 20
  if (areas.some((a) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height)) return bounds
  const width = Math.min(bounds.width, fallback.width)
  const height = Math.min(bounds.height, fallback.height)
  return {
    x: Math.min(Math.max(bounds.x, fallback.x), fallback.x + fallback.width - width),
    y: Math.min(Math.max(bounds.y, fallback.y), fallback.y + fallback.height - height),
    width,
    height
  }
}
