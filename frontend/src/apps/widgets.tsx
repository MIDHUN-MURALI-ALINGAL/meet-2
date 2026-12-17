import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { timerRemaining, type AppAction, type Stroke, type TimerState } from './model'

const W = 1280
const H = 720

type WhiteboardProps = {
  strokes: Stroke[]
  color: string
  width: number
  isOwner: boolean
  onStroke: (stroke: Stroke) => void
  onClear: () => void
}

/** Shared canvas. Strokes are stored in 0..1 coordinates so every screen size matches. */
export function Whiteboard({ strokes, color, width, isOwner, onStroke, onClear }: WhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const current = useRef<[number, number][] | null>(null)
  const [preview, setPreview] = useState<[number, number][] | null>(null)

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, W, H)
    const paint = (pts: [number, number][], c: string, w: number) => {
      if (pts.length === 0) return
      ctx.strokeStyle = c
      ctx.lineWidth = w
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(pts[0][0] * W, pts[0][1] * H)
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x * W, y * H)
      ctx.stroke()
    }
    for (const s of strokes) paint(s.points, s.color, s.width)
    if (preview) paint(preview, color, width)
  }, [strokes, preview, color, width])

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]
  }

  return (
    <div className="whiteboard">
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        className="wb-canvas"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = pos(e)
          current.current = [p]
          setPreview([p])
        }}
        onPointerMove={e => {
          if (!current.current) return
          current.current.push(pos(e))
          setPreview([...current.current])
        }}
        onPointerUp={() => {
          const pts = current.current
          current.current = null
          setPreview(null)
          if (pts && pts.length > 1) {
            onStroke({ id: Math.random().toString(36).slice(2) + Date.now().toString(36), color, width, points: pts })
          }
        }}
      />
      <div className="app-foot">
        <span>{strokes.length} stroke{strokes.length === 1 ? '' : 's'} · everyone can draw</span>
        {isOwner && <button onClick={onClear}>Clear board</button>}
      </div>
    </div>
  )
}

export function SharedNotes({ text, fontSize, onChange }: { text: string; fontSize: number; onChange: (text: string) => void }) {
  return (
    <textarea
      className="notes-area"
      style={{ fontSize }}
      value={text}
      placeholder="Type here. Everyone in the meeting sees changes live."
      onChange={e => onChange(e.target.value)}
    />
  )
}

type PollProps = {
  question: string
  options: string[]
  votes: Record<string, number>
  localId: string
  isOwner: boolean
  onVote: (index: number) => void
  onReset: () => void
}

export function Poll({ question, options, votes, localId, isOwner, onVote, onReset }: PollProps) {
  const counts = options.map((_, i) => Object.values(votes).filter(v => v === i).length)
  const total = counts.reduce((a, b) => a + b, 0)
  const mine = votes[localId]
  return (
    <div className="poll">
      <h3>{question}</h3>
      {options.map((opt, i) => {
        const pct = total ? Math.round((counts[i] / total) * 100) : 0
        return (
          <button key={i} className={mine === i ? 'poll-option mine' : 'poll-option'} onClick={() => onVote(i)}>
            <span className="poll-bar" style={{ width: `${pct}%` }} />
            <span className="poll-label">{opt}</span>
            <b>{counts[i]} · {pct}%</b>
          </button>
        )
      })}
      <div className="app-foot">
        <span>{total} vote{total === 1 ? '' : 's'}{mine !== undefined ? ' · tap an option to change your vote' : ''}</span>
        {isOwner && <button onClick={onReset}>Reset votes</button>}
      </div>
    </div>
  )
}

export function CountdownTimer({ state, isOwner, onDispatch }: { state: TimerState; isOwner: boolean; onDispatch: (a: AppAction) => void }) {
  const [now, setNow] = useState(Date.now())
  const running = state.runningSince !== null
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [running])

  const remaining = timerRemaining(state, now)
  const total = Math.ceil(remaining / 1000)
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  const done = remaining <= 0

  return (
    <div className="timer">
      <div className={done ? 'timer-display done' : 'timer-display'}>{done ? "Time's up" : `${mm}:${ss}`}</div>
      {isOwner ? (
        <div className="timer-controls">
          <button onClick={() => onDispatch({ t: running ? 'timer-pause' : 'timer-start' })} disabled={!running && done}>
            {running ? 'Pause' : 'Start'}
          </button>
          <button onClick={() => onDispatch({ t: 'timer-reset' })}>Reset</button>
        </div>
      ) : (
        <p className="yt-sync-note">Only the host can start, pause or reset the timer.</p>
      )}
    </div>
  )
}
