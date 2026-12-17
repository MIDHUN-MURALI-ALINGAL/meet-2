import { useEffect, useRef, useState } from 'react'
import {
  LiveKitRoom, VideoConference, RoomAudioRenderer, useRoomContext,
} from '@livekit/components-react'
import { ConnectionState, RoomEvent, type Participant, type RemoteParticipant, type Room, type LocalTrack } from 'livekit-client'
import { BackgroundProcessor, supportsBackgroundProcessors } from '@livekit/track-processors'
import { Video, ShieldCheck, Users, ArrowRight, Copy, LogOut, Hand, Sparkles, FileText, Mic, MicOff, Smile, Image as ImageIcon, Download, X } from 'lucide-react'
import { AppLauncher } from './apps/AppLauncher'
import { AppStage } from './apps/AppStage'
import { initialState, needsSnapshot, rebaseSnapshot, reduceApp, type AppAction, type AppConfig, type AppKind, type AppSession } from './apps/model'

const API = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '')

type Session = {
  pin: string; title: string; server_url: string; token: string
  role: 'host' | 'guest'; display_name: string
}

/** Every LiveKit data message. YouTube sync messages (type 'yt-sync') are handled by YouTubeSyncPlayer. */
type MeetingEvent = {
  type: string
  name?: string
  emoji?: string
  appId?: string
  kind?: AppKind
  title?: string
  config?: AppConfig
  action?: AppAction
  state?: unknown
  sentAt?: number
}

type Float = { id: string; emoji: string; name: string }

type SpeechRecognitionResultLike = { [index: number]: { transcript: string }; isFinal: boolean }
type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechRecognitionResultLike> }
type SpeechRecognitionLike = {
  continuous: boolean; interimResults: boolean; lang: string
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void; stop: () => void
}
type SpeechWindow = Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

/** Sends a data message to everyone, or only to one participant when `to` is given. */
function sendData(room: Room, event: MeetingEvent, to?: string) {
  const dest = to ? { destinationIdentities: [to] } : {}
  void room.localParticipant
    .publishData(new TextEncoder().encode(JSON.stringify(event)), { reliable: true, ...dest })
    .catch(() => { /* best effort */ })
}

function MeetingTools({ session }: { session: Session }) {
  const room = useRoomContext()
  const [handRaised, setHandRaised] = useState(false)
  const [raisedHands, setRaisedHands] = useState<string[]>([])
  const [floats, setFloats] = useState<Float[]>([])
  const [transcribing, setTranscribing] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [notes, setNotes] = useState('')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState<'notes' | null>(null)
  const [bgMode, setBgMode] = useState<'off' | 'blur' | 'virtual'>('off')
  const [message, setMessage] = useState('')
  const [app, setApp] = useState<AppSession | null>(null)
  const [launcherOpen, setLauncherOpen] = useState(false)
  const [customBackground, setCustomBackground] = useState<string | null>(null)

  // Refs give the long-lived data listener the latest app session.
  const appRef = useRef<AppSession | null>(null)
  const updateApp = (next: AppSession | null) => { appRef.current = next; setApp(next) }

  function addFloat(emoji: string, name: string) {
    const id = newId()
    setFloats(f => [...f.slice(-20), { id, emoji, name }])
    window.setTimeout(() => setFloats(f => f.filter(x => x.id !== id)), 2600)
  }

  // Incoming meeting data: hands, reactions and shared apps.
  useEffect(() => {
    const onData = (payload: Uint8Array, participant?: Participant) => {
      let event: MeetingEvent
      try { event = JSON.parse(new TextDecoder().decode(payload)) as MeetingEvent } catch { return }
      if (!event || typeof event.type !== 'string' || event.type === 'yt-sync') return
      const sender = participant?.identity || ''
      const person = participant?.name || event.name || 'Participant'
      const current = appRef.current
      const me = room.localParticipant.identity

      switch (event.type) {
        case 'raise-hand':
          setRaisedHands(old => old.includes(person) ? old : [...old, person])
          break
        case 'lower-hand':
          setRaisedHands(old => old.filter(x => x !== person))
          break
        case 'reaction':
          if (event.emoji) addFloat(event.emoji, person)
          break
        case 'app-query':
          // A newcomer asks whether an app is open; only the host of that app answers.
          if (current && current.owner === me && sender) {
            sendData(room, { type: 'app-open', appId: current.appId, kind: current.kind, title: current.title, config: current.config }, sender)
          }
          break
        case 'app-open':
          if (!current && event.appId && event.kind && sender) {
            const kind = event.kind
            const config = event.config ?? {}
            updateApp({ appId: event.appId, kind, title: event.title || kind, owner: sender, ownerName: person, config, state: initialState(kind, config) })
            if (needsSnapshot(kind)) sendData(room, { type: 'app-snapshot-request', appId: event.appId }, sender)
          }
          break
        case 'app-close':
          if (current && current.appId === event.appId && current.owner === sender) updateApp(null)
          break
        case 'app-action':
          if (current && current.appId === event.appId && event.action) {
            updateApp({ ...current, state: reduceApp(current, event.action, sender) })
          }
          break
        case 'app-snapshot-request':
          if (current && current.appId === event.appId && current.owner === me && sender) {
            sendData(room, { type: 'app-snapshot', appId: current.appId, state: current.state, sentAt: Date.now() }, sender)
          }
          break
        case 'app-snapshot':
          if (current && current.appId === event.appId && current.owner === sender) {
            updateApp({ ...current, state: rebaseSnapshot(current.kind, event.state, event.sentAt ?? Date.now()) })
          }
          break
      }
    }

    // If the host of an open app leaves, the app closes for everyone.
    const onLeft = (p: RemoteParticipant) => {
      if (appRef.current && appRef.current.owner === p.identity) updateApp(null)
    }

    room.on(RoomEvent.DataReceived, onData)
    room.on(RoomEvent.ParticipantDisconnected, onLeft)
    return () => {
      room.off(RoomEvent.DataReceived, onData)
      room.off(RoomEvent.ParticipantDisconnected, onLeft)
    }
  }, [room])

  // On joining, ask whether an app is already open.
  useEffect(() => {
    const ask = () => sendData(room, { type: 'app-query' })
    if (room.state === ConnectionState.Connected) ask()
    else room.on(RoomEvent.Connected, ask)
    return () => { room.off(RoomEvent.Connected, ask) }
  }, [room])

  async function toggleHand() {
    const next = !handRaised
    setHandRaised(next)
    sendData(room, { type: next ? 'raise-hand' : 'lower-hand', name: session.display_name })
    setRaisedHands(old => next ? [...new Set([...old, session.display_name])] : old.filter(x => x !== session.display_name))
  }

  function sendReaction(emoji: string) {
    // LiveKit does not echo a participant's own data back, so show it locally too.
    addFloat(emoji, session.display_name)
    sendData(room, { type: 'reaction', name: session.display_name, emoji })
  }

  async function applyBackground(mode: 'off' | 'blur' | 'virtual', imagePath?: string) {
    try {
      if (!supportsBackgroundProcessors()) {
        setMessage('Virtual background is not supported by this browser. Try the latest Chrome or Edge.')
        return
      }
      const publication = [...room.localParticipant.videoTrackPublications.values()].find(p => p.track)
      const track = publication?.track as LocalTrack | undefined
      if (!track) { setMessage('Turn your camera on first.'); return }
      if (mode === 'off') await track.stopProcessor()
      else {
        const processor = BackgroundProcessor(mode === 'blur'
          ? { mode: 'background-blur', blurRadius: 10 }
          : { mode: 'virtual-background', imagePath: imagePath || customBackground || '/virtual-background.svg' })
        await track.setProcessor(processor)
      }
      setBgMode(mode)
      setMessage(mode === 'virtual' ? 'Virtual background applied (default image).' : mode === 'blur' ? 'Background blur enabled.' : 'Background effect turned off.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not apply background effect.')
    }
  }

  function openApp(kind: AppKind, config: AppConfig, title: string) {
    if (appRef.current) { setMessage('Another app is already open. Close it first.'); return }
    const localId = room.localParticipant.identity
    if (!localId) { setMessage('Still connecting. Try again in a moment.'); return }
    const appId = newId()
    updateApp({ appId, kind, title, owner: localId, ownerName: session.display_name, config, state: initialState(kind, config) })
    sendData(room, { type: 'app-open', appId, kind, title, config })
  }

  function dispatchApp(action: AppAction) {
    const current = appRef.current
    if (!current) return
    updateApp({ ...current, state: reduceApp(current, action, room.localParticipant.identity) })
    sendData(room, { type: 'app-action', appId: current.appId, action })
  }

  function closeApp() {
    const current = appRef.current
    if (!current || current.owner !== room.localParticipant.identity) return
    updateApp(null)
    sendData(room, { type: 'app-close', appId: current.appId })
  }

  function startTranscription() {
    const speechWindow = window as SpeechWindow
    const Speech = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
    if (!Speech) {
      setMessage('Speech-to-text is not supported in this browser. Use the latest Google Chrome.')
      return
    }
    const recognizer = new Speech()
    recognizer.continuous = true
    recognizer.interimResults = true
    recognizer.lang = 'en-IN'
    recognizer.onresult = event => {
      let finalText = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) finalText += event.results[i][0].transcript + ' '
      }
      if (finalText) setTranscript(old => (old + ' ' + finalText).trim())
    }
    recognizer.onerror = () => { setMessage('Speech recognition stopped. Check microphone permission.'); setTranscribing(false) }
    recognizer.onend = () => setTranscribing(false)
    try { recognizer.start(); setTranscribing(true); setMessage('Transcription is listening on this device.') }
    catch { setMessage('Could not start speech recognition.'); }
    ;(window as Window & { __pinmeetRecognizer?: SpeechRecognitionLike }).__pinmeetRecognizer = recognizer
  }

  function stopTranscription() {
    ;(window as Window & { __pinmeetRecognizer?: SpeechRecognitionLike }).__pinmeetRecognizer?.stop()
    setTranscribing(false)
  }

  async function generateAi() {
    if (!transcript.trim()) { setMessage('Start transcription and capture some speech first.'); return }
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${API}/api/ai/meeting-notes`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, meeting_title: session.title }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'AI generation failed.')
      setNotes(data.notes || '')
      setSummary(data.summary || '')
      setPanel('notes')
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not generate AI notes.') }
    finally { setBusy(false) }
  }

  function downloadNotes() {
    const content = `PINMEET AI MEETING NOTES\n${session.title}\nPIN: ${session.pin}\n\nSUMMARY\n${summary}\n\nNOTES AND ACTION ITEMS\n${notes}\n\nTRANSCRIPT\n${transcript}`
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }))
    const a = document.createElement('a'); a.href = url; a.download = `PinMeet-${session.pin}-notes.txt`; a.click()
    URL.revokeObjectURL(url)
  }

  return <div className="tools-area">
    <div className="tools-toolbar">
      <button className={handRaised ? 'tool-btn active' : 'tool-btn'} onClick={toggleHand}><Hand size={16}/>{handRaised ? 'Lower hand' : 'Raise hand'}</button>
      <div className="reaction-wrap"><span><Smile size={16}/> React</span>{['👍','👏','❤️','😂','🎉','🤔'].map(emoji => <button key={emoji} className="emoji-btn" onClick={() => sendReaction(emoji)}>{emoji}</button>)}</div>
      <button className={transcribing ? 'tool-btn active' : 'tool-btn'} onClick={transcribing ? stopTranscription : startTranscription}>{transcribing ? <MicOff size={16}/> : <Mic size={16}/ >}{transcribing ? 'Stop transcript' : 'Speech-to-text'}</button>
      <button className="tool-btn" onClick={() => setPanel(panel ? null : 'notes')}><FileText size={16}/> AI notes</button>
      <button className="tool-btn" onClick={() => void generateAi()} disabled={busy}><Sparkles size={16}/>{busy ? 'Generating…' : 'AI summary & actions'}</button>
      <div className="background-wrap"><span><ImageIcon size={16}/> Background</span>
        <button className={bgMode === 'off' ? 'mini-btn selected' : 'mini-btn'} onClick={() => void applyBackground('off')}>Off</button>
        <button className={bgMode === 'blur' ? 'mini-btn selected' : 'mini-btn'} onClick={() => void applyBackground('blur')}>Blur</button>
        <button className={bgMode === 'virtual' ? 'mini-btn selected' : 'mini-btn'} onClick={() => void applyBackground('virtual')}>Image</button>
        <label className="mini-btn upload-bg">Custom<input type="file" accept="image/*" hidden onChange={e => { const file=e.target.files?.[0]; if(file){ const url=URL.createObjectURL(file); setCustomBackground(url); void applyBackground('virtual', url) } }}/></label>
      </div>
      <div className="app-hub"><button className="tool-btn app-hub-trigger" onClick={() => setLauncherOpen(true)}>＋ Apps</button><span>Open shared apps for everyone</span></div>
    </div>
    {launcherOpen && <AppLauncher
      activeApp={app ? app.title : null}
      onClose={() => setLauncherOpen(false)}
      onLaunch={(kind, config, title) => { openApp(kind, config, title); setLauncherOpen(false) }}
    />}
    {app && <AppStage session={app} localId={room.localParticipant.identity} onDispatch={dispatchApp} onClose={closeApp} />}
    <div className="reaction-layer">
      {floats.map(f => <div key={f.id} className="reaction-float"><span>{f.emoji}</span><small>{f.name}</small></div>)}
    </div>
    {(raisedHands.length > 0 || message) && <div className="tool-status">
      {raisedHands.length > 0 && <span>✋ Hands raised: {raisedHands.join(', ')}</span>}
      {message && <span>{message}<button onClick={() => setMessage('')}><X size={12}/></button></span>}
    </div>}
    {transcript && <div className="transcript-preview"><b>Live transcript</b><p>{transcript.slice(-500)}</p></div>}
    {panel === 'notes' && <section className="ai-panel">
      <div className="ai-panel-head"><h3><Sparkles size={17}/> AI Meeting Notes</h3><button onClick={() => setPanel(null)}><X size={17}/></button></div>
      {summary ? <><h4>Meeting summary</h4><p>{summary}</p><h4>Notes, decisions & action items</h4><pre>{notes}</pre><button className="download-btn" onClick={downloadNotes}><Download size={15}/> Download notes</button></> : <p>Start Speech-to-Text during the meeting, then select “AI summary & actions”. AI notes will appear here.</p>}
    </section>}
  </div>
}

export default function App() {
  const [mode, setMode] = useState<'home' | 'create' | 'join'>('home')
  const [name, setName] = useState('')
  const [title, setTitle] = useState('Quick meeting')
  const [pin, setPin] = useState('')
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function request(path: string, body: object) {
    const response = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await response.json()
    if (!response.ok) throw new Error(data.detail || 'Something went wrong.')
    return data as Session
  }
  async function createMeeting() {
    if (!name.trim()) return setError('Enter your display name.')
    setLoading(true); setError('')
    try { setSession(await request('/api/meetings', { title, host_name: name })) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not create meeting.') }
    finally { setLoading(false) }
  }
  async function joinMeeting() {
    if (!name.trim()) return setError('Enter your display name.')
    if (!/^\d{6}$/.test(pin)) return setError('Enter a valid six-digit PIN.')
    setLoading(true); setError('')
    try { setSession(await request('/api/meetings/join', { pin, display_name: name })) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not join meeting.') }
    finally { setLoading(false) }
  }
  async function leaveMeeting() {
    if (session?.role === 'host') { try { await fetch(`${API}/api/meetings/${session.pin}/end`, { method: 'POST' }) } catch { /* best effort */ } }
    setSession(null); setMode('home')
  }
  async function copyPin() {
    if (!session) return
    await navigator.clipboard.writeText(session.pin); setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  if (session) return <div className="meeting-shell">
    <header className="meeting-topbar">
      <div className="brand"><span className="brand-icon"><Video size={18}/></span> PinMeet</div>
      <div className="meeting-meta"><span>{session.title}</span>{session.role === 'host' && <span className="pin-pill">PIN {session.pin}</span>}</div>
      <button className="leave-button" onClick={leaveMeeting}><LogOut size={16}/> Leave</button>
    </header>
    <div className="meeting-content">
      <div className="meeting-notice"><ShieldCheck size={16}/> {session.role === 'host' ? 'Connected through LiveKit. Share the six-digit PIN with your guests.' : 'Connected through LiveKit.'}
        {session.role === 'host' && <button className="copy-inline" onClick={copyPin}><Copy size={14}/>{copied ? 'Copied' : 'Copy PIN'}</button>}
      </div>
      <LiveKitRoom video audio token={session.token} serverUrl={session.server_url} connect={true}
        onDisconnected={() => setSession(null)} data-lk-theme="default" style={{ minHeight: 'calc(100vh - 142px)' }}>
        <VideoConference />
        <RoomAudioRenderer />
        <MeetingTools session={session}/>
      </LiveKitRoom>
    </div>
  </div>

  return <main className="page">
    <nav className="nav"><div className="brand"><span className="brand-icon"><Video size={18}/></span> PinMeet<span className="version">2.0</span></div><span className="local-tag"><span/> AI-powered meetings</span></nav>
    <section className="hero">
      <div className="hero-copy"><div className="eyebrow"><ShieldCheck size={14}/> SIMPLE. SECURE. CONNECTED.</div>
        <h1>Meet anyone.<br/><span>Anywhere.</span></h1>
        <p>Clear conversations start with one simple PIN. Create a meeting or join one in seconds.</p>
        <div className="hero-points"><span><Video size={16}/> HD video meetings</span><span><Users size={16}/> Easy guest access</span><span><Sparkles size={16}/> AI meeting notes</span></div>
      </div>
      <section className="action-card">
        {mode === 'home' ? <>
          <div className="card-heading"><h2>Welcome to PinMeet</h2><p>How would you like to connect?</p></div>
          <button className="primary-action" onClick={() => {setMode('create');setError('')}}><span className="action-icon"><Video/></span><span><b>Create a meeting</b><small>Start a new video meeting</small></span><ArrowRight className="action-arrow"/></button>
          <button className="secondary-action" onClick={() => {setMode('join');setError('')}}><span className="action-icon"><Users/></span><span><b>Join a meeting</b><small>Enter a six-digit meeting PIN</small></span><ArrowRight className="action-arrow"/></button>
        </> : <>
          <button className="back-link" onClick={() => {setMode('home');setError('')}}>← Back</button>
          <div className="card-heading"><h2>{mode === 'create' ? 'Create your meeting' : 'Join a meeting'}</h2><p>{mode === 'create' ? 'Set up your meeting room.' : 'Enter the PIN shared by your host.'}</p></div>
          <label>Your display name</label><input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Alex" maxLength={40}/>
          {mode === 'create' ? <><label>Meeting title</label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Meeting title" maxLength={100}/></> :
            <><label>Meeting PIN</label><input className="pin-input" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0,6))} placeholder="000000" inputMode="numeric" maxLength={6}/></>}
          {error && <div className="error">{error}</div>}
          <button className="submit-button" disabled={loading} onClick={mode === 'create' ? createMeeting : joinMeeting}>{loading ? 'Connecting…' : mode === 'create' ? 'Create meeting' : 'Join meeting'} <ArrowRight size={17}/></button>
        </>}
        {mode === 'home' && <div className="card-footer">No account required to join a meeting</div>}
      </section>
    </section>
    <footer className="footer"><span>© 2026 PinMeet</span><span>Built for conversations that matter</span></footer>
  </main>
}
