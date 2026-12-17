import { useEffect, useRef, useState } from 'react'
import { useRoomContext } from '@livekit/components-react'
import { RoomEvent, type Participant } from 'livekit-client'
import {
  loadYouTubeApi, YT_STATE, YT_DRIFT_THRESHOLD_S, YT_HEARTBEAT_MS,
  type YtAction, type YtSyncMessage, type YTPlayer,
} from './youtubeSync'

type Props = {
  videoId: string
  /** LiveKit identity of the participant who opened this content (the only controller). */
  presenterId: string
  /** LiveKit identity of the local participant. */
  localId: string
}

const STATE_RETRY_MS = 2500
const STATE_MAX_RETRIES = 4
const POLL_MS = 500

/**
 * YouTube player kept in sync across participants.
 *
 * - Only the presenter's playback actions (play, pause, seek) are broadcast.
 * - Viewers apply control messages from the presenter only; their own
 *   player is pointer-disabled so they follow the presenter.
 * - Drift is corrected with a heartbeat and latency compensation (sentAt).
 * - A late joiner asks for the current state and the presenter replies to them.
 */
export function YouTubeSyncPlayer({ videoId, presenterId, localId }: Props) {
  const room = useRoomContext()
  const wrapRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const readyRef = useRef(false)
  const isPresenter = localId !== '' && localId === presenterId
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')

  // Latest values for listeners that outlive a render.
  const latest = useRef({ videoId, presenterId, isPresenter })
  latest.current = { videoId, presenterId, isPresenter }

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let cancelled = false
    let receivedState = false
    let retryTimer: number | undefined
    let retries = 0
    const target = document.createElement('div')
    target.style.width = '100%'
    target.style.height = '100%'
    wrap.appendChild(target)
    readyRef.current = false
    setStatus('loading')
    setError('')

    const publish = (msg: YtSyncMessage, to?: string) => {
      const dest = to ? { destinationIdentities: [to] } : {}
      void room.localParticipant
        .publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable: true, ...dest })
        .catch(() => { /* best effort; next heartbeat corrects drift */ })
    }

    const build = (action: YtAction, time: number, playing: boolean): YtSyncMessage => ({
      type: 'yt-sync',
      action,
      videoId: latest.current.videoId,
      time,
      playing,
      sentAt: Date.now(),
      from: room.localParticipant.identity,
    })

    const currentTime = () => playerRef.current?.getCurrentTime() ?? 0
    const isPlaying = () => playerRef.current?.getPlayerState() === YT_STATE.PLAYING

    // ---- presenter side -------------------------------------------------
    const onPresenterState = (data: number) => {
      if (!latest.current.isPresenter) return
      if (data === YT_STATE.PLAYING) publish(build('play', currentTime(), true))
      else if (data === YT_STATE.PAUSED || data === YT_STATE.ENDED) publish(build('pause', currentTime(), false))
    }

    // Polls the presenter's player to catch seeks (YouTube does not emit a seek event)
    // and to send a periodic heartbeat so viewers can correct drift.
    let last = { time: 0, playing: false, at: Date.now(), beat: 0 }
    const poll = window.setInterval(() => {
      if (!latest.current.isPresenter || !readyRef.current || !playerRef.current) return
      const now = Date.now()
      const t = currentTime()
      const playing = isPlaying()
      const expected = last.time + (last.playing ? (now - last.at) / 1000 : 0)
      if (Math.abs(t - expected) > YT_DRIFT_THRESHOLD_S) {
        publish(build('seek', t, playing))
      } else if (playing && now - last.beat >= YT_HEARTBEAT_MS) {
        publish(build('sync', t, true))
        last.beat = now
      }
      last = { time: t, playing, at: now, beat: last.beat }
    }, POLL_MS)

    // ---- viewer side ----------------------------------------------------
    const applyRemote = (msg: YtSyncMessage) => {
      const p = playerRef.current
      if (!p || !readyRef.current) return
      // Compensate for network latency while playing.
      const latency = msg.playing ? Math.max(0, (Date.now() - msg.sentAt) / 1000) : 0
      const targetTime = msg.time + latency
      const drift = Math.abs(p.getCurrentTime() - targetTime)
      const forceSeek = msg.action === 'seek' || msg.action === 'state'
      if (forceSeek || drift > YT_DRIFT_THRESHOLD_S) p.seekTo(targetTime, true)
      if (msg.playing) p.playVideo()
      else p.pauseVideo()
    }

    const onData = (payload: Uint8Array, participant?: Participant) => {
      let msg: YtSyncMessage
      try { msg = JSON.parse(new TextDecoder().decode(payload)) as YtSyncMessage } catch { return }
      if (msg?.type !== 'yt-sync' || msg.videoId !== latest.current.videoId) return
      const from = participant?.identity ?? msg.from

      if (msg.action === 'state-request') {
        // Presenter answers a late joiner directly.
        if (latest.current.isPresenter && playerRef.current && readyRef.current) {
          publish(build('state', currentTime(), isPlaying()), from)
        }
        return
      }
      if (latest.current.isPresenter) return
      if (from !== latest.current.presenterId) return // only the presenter controls playback
      if (msg.action === 'state') receivedState = true
      applyRemote(msg)
    }

    room.on(RoomEvent.DataReceived, onData)

    // ---- player ---------------------------------------------------------
    loadYouTubeApi()
      .then(() => {
        const YT = window.YT
        if (cancelled || !YT) return
        playerRef.current = new YT.Player(target, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: { rel: 0, playsinline: 1, enablejsapi: 1, modestbranding: 1, origin: window.location.origin },
          events: {
            onReady: () => {
              if (cancelled) return
              readyRef.current = true
              setStatus('ready')
              if (!latest.current.isPresenter) requestState()
            },
            onStateChange: (e: { data: number }) => onPresenterState(e.data),
            onError: () => {
              setStatus('error')
              setError('This video cannot be played here. Check that the video allows embedding.')
            },
          },
        })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setStatus('error')
        setError(e instanceof Error ? e.message : 'Could not load the YouTube player.')
      })

    // Late joiners ask the presenter for the current position, retrying if no reply.
    function requestState() {
      if (cancelled || receivedState || retries >= STATE_MAX_RETRIES) return
      retries += 1
      publish(build('state-request', 0, false), latest.current.presenterId || undefined)
      retryTimer = window.setTimeout(requestState, STATE_RETRY_MS)
    }

    return () => {
      cancelled = true
      window.clearInterval(poll)
      window.clearTimeout(retryTimer)
      room.off(RoomEvent.DataReceived, onData)
      readyRef.current = false
      playerRef.current?.destroy()
      playerRef.current = null
      wrap.replaceChildren()
    }
  }, [room, videoId])

  return (
    <div className={isPresenter ? 'yt-sync-stage presenter' : 'yt-sync-stage viewer'}>
      <div ref={wrapRef} className="yt-sync-frame" />
      {status === 'loading' && <p className="yt-sync-note">Loading video…</p>}
      {status === 'error' && <p className="yt-sync-error">{error}</p>}
      <p className="yt-sync-note">
        {isPresenter ? 'You control playback for everyone in this meeting.' : 'Playback follows the presenter.'}
      </p>
    </div>
  )
}
