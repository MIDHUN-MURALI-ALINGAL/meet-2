import { useState } from 'react'
import {
  LiveKitRoom, VideoConference, RoomAudioRenderer,
} from '@livekit/components-react'
import { Video, ShieldCheck, Users, ArrowRight, Copy, LogOut } from 'lucide-react'

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

type Session = {
  pin: string
  title: string
  server_url: string
  token: string
  role: 'host' | 'guest'
  display_name: string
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
    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.detail || 'Something went wrong.')
    return data as Session
  }

  async function createMeeting() {
    if (!name.trim()) return setError('Enter your display name.')
    setLoading(true); setError('')
    try {
      const data = await request('/api/meetings', { title, host_name: name })
      setSession(data)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create meeting.') }
    finally { setLoading(false) }
  }

  async function joinMeeting() {
    if (!name.trim()) return setError('Enter your display name.')
    if (!/^\d{6}$/.test(pin)) return setError('Enter a valid six-digit PIN.')
    setLoading(true); setError('')
    try {
      const data = await request('/api/meetings/join', { pin, display_name: name })
      setSession(data)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not join meeting.') }
    finally { setLoading(false) }
  }

  async function leaveMeeting() {
    if (session?.role === 'host') {
      try { await fetch(`${API}/api/meetings/${session.pin}/end`, { method: 'POST' }) } catch { /* best effort */ }
    }
    setSession(null)
    setMode('home')
  }

  async function copyPin() {
    if (!session) return
    await navigator.clipboard.writeText(session.pin)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  if (session) {
    return (
      <div className="meeting-shell">
        <header className="meeting-topbar">
          <div className="brand"><span className="brand-icon"><Video size={18}/></span> PinMeet</div>
          <div className="meeting-meta"><span>{session.title}</span><span className="pin-pill">PIN {session.pin}</span></div>
          <button className="leave-button" onClick={leaveMeeting}><LogOut size={16}/> Leave</button>
        </header>
        <div className="meeting-content">
          <div className="meeting-notice">
            <ShieldCheck size={16}/> Connected through LiveKit. Share the six-digit PIN with your guests.
            <button className="copy-inline" onClick={copyPin}><Copy size={14}/>{copied ? 'Copied' : 'Copy PIN'}</button>
          </div>
          <LiveKitRoom
            video
            audio
            token={session.token}
            serverUrl={session.server_url}
            connect={true}
            onDisconnected={() => setSession(null)}
            data-lk-theme="default"
            style={{ height: 'calc(100vh - 142px)' }}
          >
            <VideoConference />
            <RoomAudioRenderer />
          </LiveKitRoom>
        </div>
      </div>
    )
  }

  return (
    <main className="page">
      <nav className="nav">
        <div className="brand"><span className="brand-icon"><Video size={18}/></span> PinMeet<span className="version">2.0</span></div>
        <span className="local-tag"><span/> Local development</span>
      </nav>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><ShieldCheck size={14}/> SIMPLE. SECURE. CONNECTED.</div>
          <h1>Meet anyone.<br/><span>Anywhere.</span></h1>
          <p>Clear conversations start with one simple PIN. Create a meeting or join one in seconds.</p>
          <div className="hero-points">
            <span><Video size={16}/> HD video meetings</span>
            <span><Users size={16}/> Easy guest access</span>
            <span><ShieldCheck size={16}/> Host-controlled rooms</span>
          </div>
        </div>
        <section className="action-card">
          {mode === 'home' ? <>
            <div className="card-heading"><h2>Welcome to PinMeet</h2><p>How would you like to connect?</p></div>
            <button className="primary-action" onClick={() => {setMode('create');setError('')}}><span className="action-icon"><Video/></span><span><b>Create a meeting</b><small>Start a new video meeting</small></span><ArrowRight className="action-arrow"/></button>
            <button className="secondary-action" onClick={() => {setMode('join');setError('')}}><span className="action-icon"><Users/></span><span><b>Join a meeting</b><small>Enter a six-digit meeting PIN</small></span><ArrowRight className="action-arrow"/></button>
          </> : <>
            <button className="back-link" onClick={() => {setMode('home');setError('')}}>← Back</button>
            <div className="card-heading"><h2>{mode === 'create' ? 'Create your meeting' : 'Join a meeting'}</h2><p>{mode === 'create' ? 'Set up your meeting room.' : 'Enter the PIN shared by your host.'}</p></div>
            <label>Your display name</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Alex" maxLength={40}/>
            {mode === 'create' ? <>
              <label>Meeting title</label>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Meeting title" maxLength={100}/>
            </> : <>
              <label>Meeting PIN</label>
              <input className="pin-input" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0,6))} placeholder="000000" inputMode="numeric" maxLength={6}/>
            </>}
            {error && <div className="error">{error}</div>}
            <button className="submit-button" disabled={loading} onClick={mode === 'create' ? createMeeting : joinMeeting}>{loading ? 'Connecting…' : mode === 'create' ? 'Create meeting' : 'Join meeting'} <ArrowRight size={17}/></button>
          </>}
          {mode === 'home' && <div className="card-footer">No account required to join a meeting</div>}
        </section>
      </section>
      <footer className="footer"><span>© 2026 PinMeet</span><span>Built for conversations that matter</span></footer>
    </main>
  )
}
