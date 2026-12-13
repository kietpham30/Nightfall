import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MoonLoader } from '../components/ui/MoonLoader'
import { FACTIONS, getRole, type Faction } from '../lib/roles'
import { getCareerStats, mapStatsError, type CareerStats } from '../lib/stats'

export function StatsPage() {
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
            Match history
          </Link>
          <Link to="/menu" className="text-sm text-white/60 transition hover:text-white">
            Back to menu
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl text-white">Career dossier</h1>
            <p className="mt-2 text-sm text-white/50">
              Every finished hunt in one ledger — form, factions, and the roles you wear.
            </p>
          </div>
          {favoriteRole && totals && (
            <span className="text-xs text-white/35">
              Most played: <span style={{ color: FACTIONS[favoriteRole.faction]?.color }}>
                {favoriteRole.name}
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
          <MoonLoader label="Reading your ledger…" />
        ) : totals && totals.games === 0 ? (
          <section className="mt-8 rounded-2xl border border-white/8 bg-charcoal/60 p-10 text-center backdrop-blur">
            <p className="font-display text-xl text-white">Your dossier is still blank</p>
            <p className="mt-2 text-sm text-white/45">
              Finish a match — practice hunts stay out of it — and your record will be written here.
            </p>
            <Link
              to="/rooms"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              Browse rooms
            </Link>
          </section>
        ) : totals ? (
          <div className="mt-8 flex flex-col gap-4">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Hunts" value={String(totals.games)} hint={`${totals.wins} won · ${totals.losses} lost`} />
              <StatCard
                label="Win rate"
                value={`${formatRate(totals.win_rate)}%`}
                hint={`${totals.wins} of ${totals.games}`}
              />
              <StatCard
                label="Survival"
                value={`${formatRate(totals.survival_rate)}%`}
                hint={`Survived ${totals.survived} of ${totals.games}`}
              />
              <StatCard label="Renown" value={`${totals.xp} XP`} hint="From finished hunts" />
            </dl>

            {stats && stats.streak.count > 0 && (
              <p className="rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3 text-sm text-white/65">
                {stats.streak.kind === 'win'
                  ? `Riding a ${stats.streak.count}-hunt winning streak.`
                  : `Carrying a ${stats.streak.count}-hunt losing streak.`}
              </p>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                <h2 className="font-display text-lg text-gold">By faction</h2>
                <ul className="mt-4 flex flex-col gap-4">
                  {stats?.factions.map((row) => {
                    const faction = FACTIONS[row.faction as Faction]
                    const rate = row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0
                    return (
                      <li key={row.faction}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span style={{ color: faction?.color }}>{faction?.label ?? row.faction}</span>
                          <span className="text-xs text-white/40">
                            {row.wins} won · {row.games} played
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
                <h2 className="font-display text-lg text-gold">Roles played</h2>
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
                          {role?.name ?? row.role_key}
                        </span>
                        <span className="text-xs text-white/40">
                          {row.games} {row.games === 1 ? 'hunt' : 'hunts'} · {row.wins} won ({rate}%) ·{' '}
                          {row.survived} survived
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </div>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">Latest hunts</h2>
                <Link to="/history" className="text-xs text-white/45 transition hover:text-white">
                  Full history →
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
                          {match.won ? 'Win' : 'Loss'}
                        </span>
                        <span style={{ color: role ? FACTIONS[role.faction]?.color : undefined }}>
                          {role?.name ?? match.role_key}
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
  if (Number.isNaN(date.valueOf())) return 'Unknown time'
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}