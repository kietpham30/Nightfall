import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LangToggle } from '../components/ui/LangToggle'
import { MoonLoader } from '../components/ui/MoonLoader'
import { getMatchHistory, mapHistoryError, type MatchHistoryRow } from '../lib/history'
import { useT, tr } from '../lib/lang'
import { mapOf } from '../lib/maps'
import { FACTIONS, getRole, type Faction } from '../lib/roles'

export function HistoryPage() {
  const t = useT()
  const [matches, setMatches] = useState<MatchHistoryRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setError(null)
    try {
      setMatches(await getMatchHistory(20))
    } catch (err) {
      setError(mapHistoryError(err))
      setMatches([])
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/menu" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-5">
          <Link to="/stats" className="text-sm text-white/60 transition hover:text-white">
            {t('Career dossier', 'Hồ sơ sự nghiệp')}
          </Link>
          <Link to="/menu" className="text-sm text-white/60 transition hover:text-white">
            {t('Back to menu', 'Về menu chính')}
          </Link>
          <LangToggle compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl text-white">{t('Match history', 'Lịch sử ván đấu')}</h1>
            <p className="mt-2 text-sm text-white/50">
              {t(
                'Every ended hunt, newest first — open one for its night-by-night chronicle.',
                'Mọi cuộc săn đã khép lại, mới nhất trước — mở một ván để xem biên niên từng đêm.',
              )}
            </p>
          </div>
          {matches && matches.length > 0 && (
            <span className="text-xs text-white/35">
              {matches.length === 1
                ? t('1 match', '1 ván đấu')
                : t(`${matches.length} matches`, `${matches.length} ván đấu`)}
            </span>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="mt-6 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson"
          >
            {error}
          </p>
        )}

        {matches === null ? (
          <MoonLoader label={t('Remembering the hunts…', 'Đang hồi tưởng những cuộc săn…')} />
        ) : matches.length === 0 ? (
          <section className="mt-8 rounded-2xl border border-white/8 bg-charcoal/60 p-10 text-center backdrop-blur">
            <p className="font-display text-xl text-white">
              {t('No hunts recorded yet', 'Chưa ghi lại cuộc săn nào')}
            </p>
            <p className="mt-2 text-sm text-white/45">
              {t(
                'Finish a match and it will be carved into this ledger.',
                'Hoàn thành một ván đấu, nó sẽ được khắc vào cuốn sổ này.',
              )}
            </p>
            <Link
              to="/rooms"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              {t('Browse rooms', 'Xem các phòng')}
            </Link>
          </section>
        ) : (
          <ul className="mt-8 flex flex-col gap-3">
            {matches.map((match) => {
              const role = getRole(match.role_key)
              const faction = role ? FACTIONS[role.faction] : null
              const winnerFaction = match.winner_faction
                ? FACTIONS[match.winner_faction as Faction]
                : null
              const winnerLabel = winnerFaction
                ? t(winnerFaction.label, winnerFaction.labelVi)
                : match.winner_faction
              return (
                <li key={match.game_id}>
                  <Link
                    to={`/history/${match.game_id}`}
                    className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/8 bg-charcoal/60 px-5 py-4 backdrop-blur transition hover:border-gold/30 hover:bg-charcoal/80"
                  >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border font-display text-lg ${
                      match.won
                        ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300'
                        : 'border-crimson/40 bg-crimson/10 text-crimson'
                    }`}
                  >
                    {match.won ? '✦' : '☾'}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-display text-base text-white">
                        {match.room_name}
                      </span>
                      <span className="rounded border border-white/12 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.2em] text-white/45">
                        {match.room_code}
                      </span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-white/45">
                      <span style={{ color: faction?.color }}>
                        {role ? t(role.name, role.nameVi) : match.role_key}
                      </span>
                      <span className="text-white/20">·</span>
                      <span>{mapOf(match.map).label}</span>
                      <span className="text-white/20">·</span>
                      <span>
                        {match.was_alive
                          ? t(
                              `Survived on day ${match.day_number}`,
                              `Sống sót đến ngày ${match.day_number}`,
                            )
                          : t(
                              `Fell on day ${match.day_number}`,
                              `Gục ngã trong ngày ${match.day_number}`,
                            )}
                      </span>
                      <span className="text-white/20">·</span>
                      <span>
                        {t(`${match.total_players} souls`, `${match.total_players} linh hồn`)} ·{' '}
                        {winnerLabel} {t('won', 'thắng')}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-white/30">
                      {formatDate(match.ended_at)}
                    </p>
                  </div>

                  <div className="text-right">
                    <p
                      className={`text-[11px] font-medium tracking-[0.15em] uppercase ${
                        match.won ? 'text-emerald-300' : 'text-crimson/80'
                      }`}
                    >
                      {match.won ? t('Victory', 'Chiến thắng') : t('Defeat', 'Thất bại')}
                    </p>
                    <p className="mt-1 text-sm text-gold">+{match.xp_earned} XP</p>
                    <p className="mt-1 text-[10px] tracking-[0.15em] text-gold/70 uppercase">
                      {t('Timeline →', 'Diễn biến →')}
                    </p>
                  </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </main>
    </div>
  )
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return tr('Unknown time', 'Không rõ thời điểm')
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}