import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'
import {
  listGameMessages,
  mapChatError,
  sendGameMessage,
  type ChatScope,
  type GameMessage,
  type GamePhase,
} from '../../lib/games'
import { useT } from '../../lib/lang'
import { supabase } from '../../lib/supabase'

type PlayerLite = { user_id: string; username: string }

export function GameChat({
  gameId,
  phase,
  userId,
  meAlive,
  packVisible,
  isWolf,
  players,
}: {
  gameId: string
  phase: GamePhase
  userId: string
  meAlive: boolean
  packVisible: boolean
  isWolf: boolean
  players: PlayerLite[]
}) {
  const t = useT()
  const [scope, setScope] = useState<ChatScope>('table')
  const [messages, setMessages] = useState<GameMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const names = new Map(players.map((p) => [p.user_id, p.username]))

  const canWrite =
    meAlive && (scope === 'table' ? phase === 'day' : phase === 'night' && isWolf)

  const hint = !canWrite
    ? scope === 'table'
      ? !meAlive
        ? t('The dead may read, but they cannot speak.', 'Người đã khuất đọc được, nhưng không thể lên tiếng.')
        : t('The village speaks only at dawn.', 'Ngôi làng chỉ lên tiếng khi bình minh.')
      : !isWolf
        ? t(
            'You can read the pack’s whispers, but not answer.',
            'Bạn đọc được lời thì thầm của bầy, nhưng không thể đáp lời.',
          )
        : t('The pack whispers only at night.', 'Bầy chỉ thì thầm vào ban đêm.')
    : null

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setMessages(await listGameMessages(gameId, scope))
    } catch (err) {
      setError(mapChatError(err))
    } finally {
      setLoading(false)
    }
  }, [gameId, scope])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (scope === 'pack' && !packVisible) setScope('table')
  }, [scope, packVisible])

  useEffect(() => {
    const sb = supabase
    if (!sb) return
    const channel = sb
      .channel(`game-chat:${gameId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'game_messages', filter: `game_id=eq.${gameId}` },
        (payload) => {
          const message = payload.new as unknown as GameMessage
          if (message.scope !== scope) return
          setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
        },
      )
      .subscribe()
    return () => {
      void sb.removeChannel(channel)
    }
  }, [gameId, scope])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  async function send(event: FormEvent) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || sending || !canWrite) return
    setSending(true)
    setError(null)
    try {
      await sendGameMessage(gameId, scope, body)
      setDraft('')
      await load()
    } catch (err) {
      setError(mapChatError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg text-gold">
          {scope === 'pack'
            ? t('Night whispers', 'Thì thầm trong đêm')
            : t('Table talk', 'Chuyện chung')}
        </h2>
        {packVisible && (
          <div className="flex rounded-lg border border-white/10 bg-white/[0.02] p-0.5 text-[10px]">
            {(['table', 'pack'] as ChatScope[]).map((channel) => (
              <button
                key={channel}
                type="button"
                onClick={() => setScope(channel)}
                className={`rounded-md px-2 py-1 uppercase tracking-[0.15em] transition ${
                  scope === channel
                    ? channel === 'pack'
                      ? 'bg-crimson/20 text-crimson'
                      : 'bg-gold/15 text-gold'
                    : 'text-white/40 hover:text-white/75'
                }`}
              >
                {channel === 'pack' ? t('Pack', 'Bầy') : t('Table', 'Chung')}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        ref={listRef}
        className="mt-4 flex max-h-64 min-h-24 flex-col gap-2 overflow-y-auto pr-1"
      >
        {loading ? (
          <p className="text-xs text-white/30">
            {t('Listening for voices…', 'Đang lắng nghe những tiếng nói…')}
          </p>
        ) : messages.length === 0 ? (
          <p className="text-xs text-white/30">
            {scope === 'pack'
              ? t('No pack messages yet. The hunt has not begun.', 'Bầy chưa có tin nhắn nào. Cuộc săn chưa bắt đầu.')
              : t('No one has spoken yet.', 'Chưa ai lên tiếng.')}
          </p>
        ) : (
          messages.map((message) => {
            const mine = message.sender_id === userId
            return (
              <div
                key={message.id}
                className={`max-w-[85%] rounded-xl px-3 py-2 ${
                  mine
                    ? 'self-end border border-gold/25 bg-gold/[0.08]'
                    : 'self-start border border-white/8 bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2 text-[10px] text-white/35">
                  <span className="truncate">
                    {mine ? t('You', 'Bạn') : (names.get(message.sender_id) ?? t('A soul', 'Một linh hồn'))}
                  </span>
                  <span>
                    {new Date(message.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed break-words whitespace-pre-wrap text-white/80">
                  {message.body}
                </p>
              </div>
            )
          })
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-1.5 text-[11px] text-crimson">
          {error}
        </p>
      )}

      {canWrite ? (
        <form onSubmit={send} className="mt-3 flex gap-2">
          <input
            aria-label={
              scope === 'pack' ? t('Pack message', 'Tin nhắn cho bầy') : t('Table message', 'Tin nhắn chung')
            }
            value={draft}
            maxLength={500}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              scope === 'pack'
                ? t('Whisper to the pack…', 'Thì thầm với bầy…')
                : t('Speak to the village…', 'Nói với ngôi làng…')
            }
            className="min-w-0 flex-1 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder:text-white/25 focus:border-gold/70 focus:outline-none"
          />
          <Button type="submit" variant="ghost" loading={sending} disabled={!draft.trim()}>
            {t('Send', 'Gửi')}
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-[11px] text-white/30">{hint}</p>
      )}
    </section>
  )
}