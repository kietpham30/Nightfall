import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { tr, useT } from '../../lib/lang'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'

type Signal = {
  kind: 'hello' | 'member' | 'offer' | 'answer' | 'ice' | 'bye'
  from: string
  to?: string
  sdp?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
}

type Peer = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  ice: RTCIceCandidateInit[]
  remoteReady: boolean
  dropTimer?: number
}

function errorLabel(error: unknown): string {
  const name = (error as DOMException | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return tr('Microphone permission denied.', 'Quyền truy cập micro bị từ chối.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return tr('No microphone found.', 'Không tìm thấy micro.')
  if (name === 'NotReadableError')
    return tr('The microphone is busy in another app.', 'Micro đang được ứng dụng khác sử dụng.')
  return tr('Could not open the microphone.', 'Không thể mở micro.')
}

export function VoiceBar({ roomCode, canSpeak }: { roomCode: string; canSpeak: boolean }) {
  const t = useT()
  const meId = useAuthStore((state) => state.user?.id ?? null)
  const [joined, setJoined] = useState(false)
  const [micOn, setMicOn] = useState(true)
  const [speakerOn, setSpeakerOn] = useState(true)
  const [peers, setPeers] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const streamRef = useRef<MediaStream | null>(null)
  const peersRef = useRef(new Map<string, Peer>())
  const micRef = useRef(true)
  const speakerRef = useRef(true)
  const canSpeakRef = useRef(canSpeak)

  const applyMic = useCallback(() => {
    const stream = streamRef.current
    if (!stream) return
    const enabled = micRef.current && canSpeakRef.current
    for (const track of stream.getAudioTracks()) track.enabled = enabled
  }, [])

  useEffect(() => {
    canSpeakRef.current = canSpeak
    applyMic()
  }, [canSpeak, applyMic])

  useEffect(() => {
    if (!joined || !roomCode || !meId) return
    const sb = supabase
    const stream = streamRef.current
    if (!sb || !stream) return

    let channel: RealtimeChannel | null = null
    const send = (payload: Signal) => {
      void channel?.send({ type: 'broadcast', event: 'voice', payload })
    }
    const refreshPeers = () => setPeers(peersRef.current.size)
    const dropPeer = (id: string) => {
      const peer = peersRef.current.get(id)
      if (!peer) return
      if (peer.dropTimer) window.clearTimeout(peer.dropTimer)
      peer.pc.onicecandidate = null
      peer.pc.ontrack = null
      peer.pc.onconnectionstatechange = null
      peer.pc.close()
      peer.audio.srcObject = null
      peersRef.current.delete(id)
      refreshPeers()
    }

    const createPeer = (id: string) => {
      const existing = peersRef.current.get(id)
      if (existing) return existing
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      })
      for (const track of stream.getTracks()) pc.addTrack(track, stream)
      const audio = new Audio()
      audio.autoplay = true
      audio.muted = !speakerRef.current
      const peer: Peer = { pc, audio, ice: [], remoteReady: false }
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          send({ kind: 'ice', from: meId, to: id, candidate: event.candidate.toJSON() })
        }
      }
      pc.ontrack = (event) => {
        audio.srcObject = event.streams[0]
        void audio.play().catch(() => {
          // Autoplay may need a gesture; the next button press retries through muted toggles.
        })
      }
      pc.onconnectionstatechange = () => {
        const status = pc.connectionState
        if (status === 'failed' || status === 'closed') {
          dropPeer(id)
        } else if (status === 'disconnected') {
          peer.dropTimer = window.setTimeout(() => {
            if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
              dropPeer(id)
            }
          }, 6000)
        } else if (status === 'connected' && peer.dropTimer) {
          window.clearTimeout(peer.dropTimer)
          peer.dropTimer = undefined
        }
      }
      peersRef.current.set(id, peer)
      refreshPeers()
      return peer
    }

    const flushIce = async (peer: Peer) => {
      for (const candidate of peer.ice.splice(0)) {
        try {
          await peer.pc.addIceCandidate(candidate)
        } catch {
          // Stale candidates are non-fatal; ICE will converge on the next pair.
        }
      }
    }

    const offer = async (id: string) => {
      const peer = createPeer(id)
      if (peer.pc.signalingState !== 'stable') return
      const local = await peer.pc.createOffer()
      await peer.pc.setLocalDescription(local)
      send({ kind: 'offer', from: meId, to: id, sdp: local })
    }

    const handleSignal = async (signal: Signal) => {
      if (!signal || signal.from === meId) return
      if (signal.to && signal.to !== meId) return
      try {
        if (signal.kind === 'hello') {
          send({ kind: 'member', from: meId, to: signal.from })
          if (meId < signal.from) await offer(signal.from)
          return
        }
        if (signal.kind === 'member') {
          if (meId < signal.from) await offer(signal.from)
          return
        }
        if (signal.kind === 'offer' && signal.sdp) {
          const peer = createPeer(signal.from)
          await peer.pc.setRemoteDescription(signal.sdp)
          peer.remoteReady = true
          await flushIce(peer)
          const answer = await peer.pc.createAnswer()
          await peer.pc.setLocalDescription(answer)
          send({ kind: 'answer', from: meId, to: signal.from, sdp: answer })
          return
        }
        if (signal.kind === 'answer' && signal.sdp) {
          const peer = peersRef.current.get(signal.from)
          if (!peer) return
          await peer.pc.setRemoteDescription(signal.sdp)
          peer.remoteReady = true
          await flushIce(peer)
          return
        }
        if (signal.kind === 'ice' && signal.candidate) {
          const peer = createPeer(signal.from)
          if (peer.remoteReady) {
            try {
              await peer.pc.addIceCandidate(signal.candidate)
            } catch {
              // Ignore candidates that arrive before negotiation settles.
            }
          } else {
            peer.ice.push(signal.candidate)
          }
          return
        }
        if (signal.kind === 'bye') dropPeer(signal.from)
      } catch {
        dropPeer(signal.from)
      }
    }

    channel = sb.channel(`voice:${roomCode}`, { config: { broadcast: { self: false } } })
    channel.on('broadcast', { event: 'voice' }, (message) => {
      void handleSignal(message.payload as Signal)
    })
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') send({ kind: 'hello', from: meId })
    })

    return () => {
      send({ kind: 'bye', from: meId })
      for (const id of Array.from(peersRef.current.keys())) dropPeer(id)
      if (channel) void sb.removeChannel(channel)
    }
  }, [joined, roomCode, meId])

  // StrictMode remounts effects; only the real unmount should release the mic.
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    },
    [],
  )

  async function join() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
      streamRef.current?.getTracks().forEach((track) => track.stop())
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      streamRef.current = stream
      applyMic()
      setJoined(true)
    } catch (err) {
      setError(errorLabel(err))
    } finally {
      setBusy(false)
    }
  }

  function leave() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setJoined(false)
  }

  function toggleMic() {
    const next = !micOn
    setMicOn(next)
    micRef.current = next
    applyMic()
  }

  function toggleSpeaker() {
    const next = !speakerOn
    setSpeakerOn(next)
    speakerRef.current = next
    for (const peer of peersRef.current.values()) {
      peer.audio.muted = !next
      if (next) void peer.audio.play().catch(() => {})
    }
  }

  if (!joined) {
    return (
      <div className="pointer-events-auto flex flex-col items-end gap-1">
        <button
          type="button"
          onClick={() => void join()}
          disabled={busy}
          title={t('Open the microphone and join the village voice channel', 'Mở micro và tham gia kênh thoại của làng')}
          className="rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white disabled:opacity-50"
        >
          {busy ? t('Opening mic…', 'Đang mở mic…') : t('Join voice', 'Tham gia thoại')}
        </button>
        {error && <span className="max-w-[16rem] text-right text-[10px] text-crimson">{error}</span>}
      </div>
    )
  }

  const chip =
    'rounded-md border px-2.5 py-1 text-[10px] transition disabled:opacity-40'
  return (
    <div className="pointer-events-auto flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/50 px-2 py-1.5 backdrop-blur">
        <button
          type="button"
          onClick={toggleMic}
          disabled={!canSpeak}
          title={
            canSpeak
              ? t('Mute or unmute your microphone', 'Tắt hoặc bật micro của bạn')
              : t('The dead cannot speak', 'Người chết không thể nói')
          }
          className={`${chip} ${
            canSpeak && micOn
              ? 'border-emerald-400/40 text-emerald-300/90'
              : 'border-white/15 text-white/45'
          }`}
        >
          {canSpeak
            ? micOn
              ? t('Mic on', 'Mic bật')
              : t('Mic off', 'Mic tắt')
            : t('Mic sealed', 'Mic phong ấn')}
        </button>
        <button
          type="button"
          onClick={toggleSpeaker}
          title={t('Mute or unmute the speakers', 'Tắt hoặc bật loa')}
          className={`${chip} ${
            speakerOn ? 'border-gold/40 text-gold' : 'border-white/15 text-white/45'
          }`}
        >
          {speakerOn ? t('Speaker on', 'Loa bật') : t('Speaker off', 'Loa tắt')}
        </button>
        <span className="px-0.5 text-[10px] text-white/35" title={t('Connected voices', 'Giọng nói đang kết nối')}>
          {peers}
        </span>
        <button
          type="button"
          onClick={leave}
          title={t('Leave voice chat', 'Rời kênh thoại')}
          className={`${chip} border-white/15 text-white/45 hover:text-white`}
        >
          {t('Leave', 'Rời kênh')}
        </button>
      </div>
      {error && <span className="max-w-[16rem] text-right text-[10px] text-crimson">{error}</span>}
    </div>
  )
}
