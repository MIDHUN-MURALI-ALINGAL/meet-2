import { parseYouTubeId } from '../youtubeSync'

export type AppKind = 'youtube' | 'website' | 'pdf' | 'presentation' | 'whiteboard' | 'notes' | 'poll' | 'timer'
export type AppGroup = 'Media' | 'Collaborate' | 'Productivity'
export type AppConfig = Record<string, string | number | string[]>

export type Stroke = { id: string; color: string; width: number; points: [number, number][] }

export type AppAction =
  | { t: 'stroke'; stroke: Stroke }
  | { t: 'clear' }
  | { t: 'notes'; text: string }
  | { t: 'vote'; index: number }
  | { t: 'poll-reset' }
  | { t: 'timer-start' }
  | { t: 'timer-pause' }
  | { t: 'timer-reset' }

export type AppSession = {
  appId: string
  kind: AppKind
  title: string
  /** LiveKit identity of the participant who opened the app (the host of that app). */
  owner: string
  ownerName: string
  config: AppConfig
  /** App-specific shared state; shape depends on kind. */
  state: any
}

type Field = { key: string; label: string; placeholder?: string; multiline?: boolean; numeric?: boolean; initial?: string }
export type CatalogEntry = { kind: AppKind; label: string; group: AppGroup; emoji: string; description: string; fields: Field[] }

export const APP_CATALOG: CatalogEntry[] = [
  { kind: 'youtube', label: 'YouTube', group: 'Media', emoji: '▶️', description: 'Watch a video together. The host controls playback for everyone.',
    fields: [{ key: 'video', label: 'YouTube video link or video ID', placeholder: 'https://www.youtube.com/watch?v=…' }] },
  { kind: 'website', label: 'Website', group: 'Media', emoji: '🌐', description: 'Show an embeddable web page to everyone.',
    fields: [{ key: 'url', label: 'Page address (https://)', placeholder: 'https://example.com' }] },
  { kind: 'pdf', label: 'PDF', group: 'Media', emoji: '📄', description: 'Show a PDF hosted at a public address.',
    fields: [{ key: 'url', label: 'PDF address (https://)', placeholder: 'https://example.com/file.pdf' }] },
  { kind: 'presentation', label: 'Slides', group: 'Media', emoji: '📊', description: 'Show a hosted presentation to everyone.',
    fields: [{ key: 'url', label: 'Presentation address (https://)', placeholder: 'https://example.com/deck' }] },
  { kind: 'whiteboard', label: 'Whiteboard', group: 'Collaborate', emoji: '🎨', description: 'Everyone draws on one shared canvas.', fields: [] },
  { kind: 'notes', label: 'Shared notes', group: 'Collaborate', emoji: '📝', description: 'A live notepad everyone can type in.', fields: [] },
  { kind: 'poll', label: 'Poll', group: 'Collaborate', emoji: '🗳️', description: 'Ask a question and see the results live.',
    fields: [
      { key: 'question', label: 'Question', placeholder: 'What should we do next?' },
      { key: 'options', label: 'Options (one per line, 2 to 6)', multiline: true, placeholder: 'Option A\nOption B' },
    ] },
  { kind: 'timer', label: 'Timer', group: 'Productivity', emoji: '⏱️', description: 'A countdown everyone can see. The host starts and stops it.',
    fields: [{ key: 'minutes', label: 'Minutes (1 to 180)', numeric: true, initial: '5' }] },
]

export const appLabel = (kind: AppKind) => APP_CATALOG.find(e => e.kind === kind)?.label ?? kind

/** Validates the launcher form and returns the app config. */
export function buildConfig(kind: AppKind, raw: Record<string, string>): { config: AppConfig; title: string } | { error: string } {
  const value = (key: string) => (raw[key] ?? '').trim()
  switch (kind) {
    case 'youtube': {
      const id = parseYouTubeId(value('video'))
      if (!id) return { error: 'Enter a valid YouTube video link or video ID.' }
      return { config: { videoId: id }, title: 'YouTube video' }
    }
    case 'website':
    case 'pdf':
    case 'presentation': {
      const url = value('url')
      if (!/^https:\/\/\S+$/i.test(url)) return { error: 'Enter a complete https:// address.' }
      return { config: { url }, title: appLabel(kind) }
    }
    case 'poll': {
      const question = value('question')
      const options = value('options').split('\n').map(s => s.trim()).filter(Boolean)
      if (!question) return { error: 'Enter a poll question.' }
      if (options.length < 2 || options.length > 6) return { error: 'Add between 2 and 6 options.' }
      return { config: { question, options }, title: question.slice(0, 60) }
    }
    case 'timer': {
      const minutes = Math.round(Number(value('minutes') || 5))
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) return { error: 'Enter between 1 and 180 minutes.' }
      return { config: { minutes }, title: 'Timer' }
    }
    default:
      return { config: {}, title: appLabel(kind) }
  }
}

/** Apps whose state is replicated and needs a snapshot for late joiners. */
export const needsSnapshot = (kind: AppKind) => kind === 'whiteboard' || kind === 'notes' || kind === 'poll' || kind === 'timer'

export type TimerState = { durationMs: number; runningSince: number | null; elapsedMs: number }

export function initialState(kind: AppKind, config: AppConfig): any {
  if (kind === 'whiteboard') return { strokes: [] }
  if (kind === 'notes') return { text: '' }
  if (kind === 'poll') return { votes: {} }
  if (kind === 'timer') return { durationMs: Number(config.minutes ?? 5) * 60000, runningSince: null, elapsedMs: 0 } satisfies TimerState
  return null
}

export function timerRemaining(s: TimerState, now = Date.now()): number {
  const running = s.runningSince === null ? 0 : now - s.runningSince
  return Math.max(0, s.durationMs - s.elapsedMs - running)
}

const OWNER_ONLY = new Set<AppAction['t']>(['clear', 'poll-reset', 'timer-start', 'timer-pause', 'timer-reset'])

/** Applies one action. Host-only actions from anyone else are ignored. */
export function reduceApp(session: AppSession, action: AppAction, sender: string, now = Date.now()): any {
  const s = session.state
  if (OWNER_ONLY.has(action.t) && sender !== session.owner) return s
  switch (action.t) {
    case 'stroke': return { strokes: [...(s?.strokes ?? []), action.stroke] }
    case 'clear': return { strokes: [] }
    case 'notes': return { text: action.text }
    case 'vote': return { votes: { ...(s?.votes ?? {}), [sender]: action.index } }
    case 'poll-reset': return { votes: {} }
    case 'timer-start': {
      if (!s || s.runningSince !== null || timerRemaining(s, now) <= 0) return s
      return { ...s, runningSince: now }
    }
    case 'timer-pause': {
      if (!s || s.runningSince === null) return s
      return { ...s, elapsedMs: s.elapsedMs + (now - s.runningSince), runningSince: null }
    }
    case 'timer-reset': return s ? { ...s, elapsedMs: 0, runningSince: null } : s
  }
}

/**
 * A snapshot from the host carries the host's clock. Shift a running timer's start
 * time onto this device's clock so late joiners see the same countdown.
 */
export function rebaseSnapshot(kind: AppKind, state: any, sentAt: number): any {
  if (kind === 'timer' && state && state.runningSince != null) {
    return { ...state, runningSince: state.runningSince + (Date.now() - sentAt) }
  }
  return state
}
