// YouTube synchronisation helpers for PinMeet Content Studio.
// The presenter's player is the source of truth. Every control message is
// published over LiveKit data messages and applied by viewers via the
// YouTube IFrame Player API.

export type YtAction = 'play' | 'pause' | 'seek' | 'sync' | 'state' | 'state-request'

export type YtSyncMessage = {
  type: 'yt-sync'
  action: YtAction
  videoId: string
  /** Playback position in seconds at the moment the message was created. */
  time: number
  /** Whether the presenter's player is playing at that moment. */
  playing: boolean
  /** Date.now() on the sender; receivers use it to compensate for latency. */
  sentAt: number
  /** LiveKit identity of the sender. */
  from: string
}

export const YT_DRIFT_THRESHOLD_S = 1.5
export const YT_HEARTBEAT_MS = 5000

/** Extracts an 11-character YouTube video ID from a URL or a bare ID. */
export function parseYouTubeId(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  let id: string | null = null
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0]
    else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (url.pathname === '/watch') id = url.searchParams.get('v')
      else {
        const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]+)/)
        id = m ? m[1] : null
      }
    }
  } catch {
    id = value // not a URL: accept a bare video ID
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
}

type YTPlayerInstance = {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getPlayerState(): number
  destroy(): void
}

declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayerInstance; PlayerState: Record<string, number> }
    onYouTubeIframeAPIReady?: () => void
  }
}

export const YT_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 } as const
export type YTPlayer = YTPlayerInstance

let apiPromise: Promise<void> | null = null

/** Loads https://www.youtube.com/iframe_api once and resolves when it is ready. */
export function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve()
  if (apiPromise) return apiPromise
  apiPromise = new Promise<void>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve() }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.async = true
    script.onerror = () => { apiPromise = null; reject(new Error('Could not load the YouTube player. Check your connection or ad blocker.')) }
    document.head.appendChild(script)
  })
  return apiPromise
}
