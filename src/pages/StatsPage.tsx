import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LangToggle } from '../components/ui/LangToggle'
import { MoonLoader } from '../components/ui/MoonLoader'
import { useT, tr } from '../lib/lang'
import { FACTIONS, getRole, type Faction } from '../lib/roles'
import { getCareerStats, mapStatsError, type CareerStats } from '../lib/stats'

export function StatsPage() {
  const t = useT()
  const [stats, setStats] = useState<CareerStats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    getCareerStats()
      .then((data) => {
        if (!cancelled) setStats(data)
      })
      .catch((err) => {
        if (cancelled) return
        setError(mapStatsError(err))
        setStats(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const totals = stats?.totals
  const favorite = stats?.roles[0]
  const favoriteRole = favorite ? getRole(favorite.role_key) : null

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-5">
        <Link to="/menu" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-5">
          <Link to="/history" className="text-sm text-white/60 transition hover:text-white">
            {t('Match history', 'Lịch sử ván đấu')}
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
            <h1 className="font-display text-4xl text-white">{t('Career dossier', 'Hồ sơ sự nghiệp')}</h1>
            <p className="mt-2 text-sm text-white/50">
              {t(
                'Every finished hunt in one ledger — form, factions, and the roles you wear.',
                'Mọi cuộc săn đã khép lại trong một cuốn sổ — phong độ, phe phái và những vai trò bạn khoác lên.',
              )}
            </p>
          </div>
          {favoriteRole && totals && (
            <span className="text-xs text-white/35">
              {t('Most played:', 'Chơi nhiều nhất:')}{' '}
              <span style={{ color: FACTIONS[favoriteRole.faction]?.color }}>
                {t(favoriteRole.name, favoriteRole.nameVi)}
              </span>{' '}
              ({favorite?.games})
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

        {!error && stats === null ? (
          <MoonLoader label={t('Reading your ledger…', 'Đang đọc cuốn sổ của bạn…')} />
        ) : totals && totals.games === 0 ? (
          <section className="mt-8 rounded-2xl border border-white/8 bg-charcoal/60 p-10 text-center backdrop-blur">
            <p className="font-display text-xl text-white">
              {t('Your dossier is still blank', 'Hồ sơ của bạn vẫn còn trống')}
            </p>
            <p className="mt-2 text-sm text-white/45">
              {t(
                'Finish a match — practice hunts stay out of it — and your record will be written here.',
                'Hoàn thành một ván đấu — ván luyện tập không được tính — và chiến tích của bạn sẽ được ghi tại đây.',
              )}
            </p>
            <Link
              to="/rooms"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              {t('Browse rooms', 'Xem các phòng')}
            </Link>
          </section>
        ) : totals ? (
          <div className="mt-8 flex flex-col gap-4">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label={t('Hunts', 'Ván săn')}
                value={String(totals.games)}
                hint={t(
                  `${totals.wins} won · ${totals.losses} lost`,
                  `${totals.wins} thắng · ${totals.losses} thua`,
                )}
              />
              <StatCard
                label={t('Win rate', 'Tỉ lệ thắng')}
                value={`${formatRate(totals.win_rate)}%`}
                hint={t(
                  `${totals.wins} of ${totals.games}`,
                  `${totals.wins} trên ${totals.games}`,
                )}
              />
              <StatCard
                label={t('Survival', 'Sống sót')}
                value={`${formatRate(totals.survival_rate)}%`}
                hint={t(
                  `Survived ${totals.survived} of ${totals.games}`,
                  `Sống sót ${totals.survived} trên ${totals.games}`,
                )}
              />
              <StatCard
                label={t('Renown', 'Danh vọng')}
                value={`${totals.xp} XP`}
                hint={t('From finished hunts', 'Từ những ván săn đã khép lại')}
              />
            </dl>

            {stats && stats.streak.count > 0 && (
              <p className="rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3 text-sm text-white/65">
                {stats.streak.kind === 'win'
                  ? t(
                      `Riding a ${stats.streak.count}-hunt winning streak.`,
                      `Đang giữ chuỗi thắng ${stats.streak.count} ván.`,
                    )
                  : t(
                      `Carrying a ${stats.streak.count}-hunt losing streak.`,
                      `Đang gánh chuỗi thua ${stats.streak.count} ván.`,
                    )}
              </p>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                <h2 className="font-display text-lg text-gold">{t('By faction', 'Theo phe phái')}</h2>
                <ul className="mt-4 flex flex-col gap-4">
                  {stats?.factions.map((row) => {
                    const faction = FACTIONS[row.faction as Faction]
                    const rate = row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0
                    return (
                      <li key={row.faction}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span style={{ color: faction?.color }}>
                            {faction ? t(faction.label, faction.labelVi) : row.faction}
                          </span>
                          <span className="text-xs text-white/40">
                            {t(
                              `${row.wins} won · ${row.games} played`,
                              `${row.wins} thắng · ${row.games} ván`,
                            )}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${rate}%`, background: faction?.color ?? '#d8b36a' }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>

              <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                <h2 className="font-display text-lg text-gold">
                  {t('Roles played', 'Vai trò đã chơi')}
                </h2>
                <ul className="mt-4 flex flex-col gap-2">
                  {stats?.roles.map((row) => {
                    const role = getRole(row.role_key)
                    const rate = row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0
                    return (
                      <li
                        key={row.role_key}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2 text-sm"
                      >
                        <span style={{ color: role ? FACTIONS[role.faction]?.color : undefined }}>
                          {role ? t(role.name, role.nameVi) : row.role_key}
                        </span>
                        <span className="text-xs text-white/40">
                          {t(
                            `${row.games} ${row.games === 1 ? 'hunt' : 'hunts'} · ${row.wins} won (${rate}%) · ${row.survived} survived`,
                            `${row.games} ván · ${row.wins} thắng (${rate}%) · ${row.survived} sống sót`,
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </div>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">
                  {t('Latest hunts', 'Ván săn gần đây')}
                </h2>
                <Link to="/history" className="text-xs text-white/45 transition hover:text-white">
                  {t('Full history →', 'Toàn bộ lịch sử →')}
                </Link>
              </div>
              <ul className="mt-4 flex flex-wrap gap-2">
                {stats?.recent.map((match) => {
                  const role = getRole(match.role_key)
                  return (
                    <li key={match.game_id}>
                      <Link
                        to={`/history/${match.game_id}`}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition hover:brightness-110 ${
                          match.won
                            ? 'border-emerald-400/30 bg-emerald-400/5'
                            : 'border-crimson/30 bg-crimson/5'
                        }`}
                      >
                        <span
                          className={`font-medium tracking-[0.15em] uppercase ${
                            match.won ? 'text-emerald-300' : 'text-crimson'
                          }`}
                        >
                          {match.won ? t('Win', 'Thắng') : t('Loss', 'Thua')}
                        </span>
                        <span style={{ color: role ? FACTIONS[role.faction]?.color : undefined }}>
                          {role ? t(role.name, role.nameVi) : match.role_key}
                        </span>
                        <span className="text-white/35">{formatDate(match.ended_at)}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  )
}

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
      <dt className="text-[11px] tracking-[0.2em] text-white/40 uppercase">{label}</dt>
      <dd className="mt-1 font-display text-2xl text-gold">{value}</dd>
      <p className="mt-1 text-[11px] text-white/35">{hint}</p>
    </div>
  )
}

function formatRate(rate: number): string {
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(1)
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return tr('Unknown time', 'Không rõ thời điểm')
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}