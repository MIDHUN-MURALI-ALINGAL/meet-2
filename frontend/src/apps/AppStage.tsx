import { useState, type ReactNode } from 'react'
import { Settings, X } from 'lucide-react'
import { YouTubeSyncPlayer } from '../YouTubeSyncPlayer'
import { Whiteboard, SharedNotes, Poll, CountdownTimer } from './widgets'
import { appLabel, initialState, type AppAction, type AppSession, type Stroke } from './model'

const PEN_COLORS = ['#4da3ff', '#ff6b6b', '#51cf66', '#ffd43b', '#ffffff']

type Props = {
  session: AppSession
  localId: string
  onDispatch: (action: AppAction) => void
  onClose: () => void
}

/** Shows the open app with a header, host-only close, and local display settings. */
export function AppStage({ session, localId, onDispatch, onClose }: Props) {
  const isOwner = localId !== '' && localId === session.owner
  const [showSettings, setShowSettings] = useState(false)
  const [prefs, setPrefs] = useState({ color: PEN_COLORS[0], width: 4, fontSize: 16 })
  const hasSettings = session.kind === 'whiteboard' || session.kind === 'notes'
  const state = session.state ?? initialState(session.kind, session.config)

  let body: ReactNode
  switch (session.kind) {
    case 'youtube':
      body = <YouTubeSyncPlayer key={`${session.owner}:${session.config.videoId}`} videoId={String(session.config.videoId)} presenterId={session.owner} localId={localId} />
      break
    case 'website':
    case 'pdf':
    case 'presentation':
      body = <iframe className="app-iframe" src={String(session.config.url)} title={session.title} allow="fullscreen" />
      break
    case 'whiteboard':
      body = (
        <Whiteboard
          strokes={(state?.strokes ?? []) as Stroke[]}
          color={prefs.color}
          width={prefs.width}
          isOwner={isOwner}
          onStroke={stroke => onDispatch({ t: 'stroke', stroke })}
          onClear={() => onDispatch({ t: 'clear' })}
        />
      )
      break
    case 'notes':
      body = <SharedNotes text={state?.text ?? ''} fontSize={prefs.fontSize} onChange={text => onDispatch({ t: 'notes', text })} />
      break
    case 'poll':
      body = (
        <Poll
          question={String(session.config.question)}
          options={(session.config.options as string[]) ?? []}
          votes={state?.votes ?? {}}
          localId={localId}
          isOwner={isOwner}
          onVote={index => onDispatch({ t: 'vote', index })}
          onReset={() => onDispatch({ t: 'poll-reset' })}
        />
      )
      break
    case 'timer':
      body = <CountdownTimer state={state} isOwner={isOwner} onDispatch={onDispatch} />
      break
  }

  return (
    <section className="app-stage">
      <div className="app-stage-head">
        <div className="app-stage-title">
          <b>{session.title}</b>
          <small>{appLabel(session.kind)} · opened by {session.ownerName}{isOwner ? ' · you are the host' : ''}</small>
        </div>
        <div className="app-stage-actions">
          {hasSettings && <button className="icon-btn" onClick={() => setShowSettings(s => !s)}><Settings size={15} /> Settings</button>}
          {isOwner
            ? <button className="close-app" onClick={onClose}><X size={15} /> Close app</button>
            : <span className="viewer-tag">Only the host can close this app</span>}
        </div>
      </div>
      {showSettings && hasSettings && (
        <div className="app-settings">
          {session.kind === 'whiteboard' && (
            <>
              <label>Pen colour
                {PEN_COLORS.map(c => (
                  <button key={c} className={prefs.color === c ? 'swatch selected' : 'swatch'} style={{ background: c }} onClick={() => setPrefs({ ...prefs, color: c })} aria-label={`Pen ${c}`} />
                ))}
              </label>
              <label>Pen width
                <input type="range" min={2} max={12} value={prefs.width} onChange={e => setPrefs({ ...prefs, width: Number(e.target.value) })} />
              </label>
            </>
          )}
          {session.kind === 'notes' && (
            <label>Font size
              <select value={prefs.fontSize} onChange={e => setPrefs({ ...prefs, fontSize: Number(e.target.value) })}>
                {[14, 16, 20, 24].map(s => <option key={s} value={s}>{s}px</option>)}
              </select>
            </label>
          )}
          <small>These settings only change how the app looks on your screen.</small>
        </div>
      )}
      <div className="app-stage-body">{body}</div>
    </section>
  )
}
