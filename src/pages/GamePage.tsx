import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Ambience } from '../components/Ambience'
import { GameChat } from '../components/game/GameChat'
import { Button } from '../components/ui/Button'
import { MoonLoader } from '../components/ui/MoonLoader'
import {
  confirmRole,
  getGameState,
  submitDayVote,
  submitHunterShot,
  submitNightAction,
  type DaySummary,
  type GameReport,
  type GameState,
  type NightActionKind,
  type PlayerReveal,
} from '../lib/games'
import { mapRoomError, getRoomByCode } from '../lib/rooms'
import { abandonPractice, mapPracticeError, practiceStep } from '../lib/practice'
import { FACTIONS, getRole, type RoleDefinition } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'

const AI_BADGE =
  'ml-1.5 rounded border border-moonlight/30 px-1 py-px text-[9px] tracking-[0.15em] text-moonlight/80 uppercase'

export function GamePage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  const [state, setState] = useState<GameState | null>(null)
  const [mapKey, setMapKey] = useState<string>('moonlit_village')
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const [next, room] = await Promise.all([
        getGameState(code),
        getRoomByCode(code).catch(() => null),
      ])
      if (room) setMapKey(room.map)
      if (!next) {
        setState(null)
        setStatus('missing')
        return
      }
      setState(next)
      setStatus('ready')
    } catch (err) {
      setError(mapRoomError(err))
      setStatus('error')
    }
  }, [code])

  useEffect(() => {
    setStatus('loading')
    void refresh()
  }, [refresh])

  const gameId = state?.game.id

  useEffect(() => {
    const sb = supabase
    if (!sb || !gameId) return
    const channel = sb
      .channel(`game:${gameId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_sessions', filter: `id=eq.${gameId}` },
        () => void refresh(),
      )
      .subscribe()
    return () => {
      void sb.removeChannel(channel)
    }
  }, [gameId, refresh])

  const practice = state?.game.is_practice ?? false
  const phase = state?.game.phase

  useEffect(() => {
    if (!practice || !gameId) return
    if (phase !== 'night' && phase !== 'day' && phase !== 'hunter') return
    let alive = true
    let running = false

    const tick = async () => {
      if (!alive || running) return
      running = true
      try {
        await practiceStep(gameId)
        if (alive) await refresh()
      } catch (err) {
        if (alive) setError(mapPracticeError(err))
      } finally {
        running = false
      }
    }

    const timer = window.setInterval(() => void tick(), 2600)
    void tick()
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [practice, phase, gameId, refresh])

  async function leavePractice() {
    if (!state || leaving) return
    setLeaving(true)
    try {
      await abandonPractice(state.game.id)
    } catch {
      // The table may already be gone.
    }
    navigate('/menu', { replace: true })
  }

  async function act(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await action()
      await refresh()
    } catch (err) {
      setError(mapRoomError(err))
    } finally {
      setBusy(null)
    }
  }

  if (status === 'loading') return <MoonLoader label="Gathering under the moon…" />

  if (status === 'missing') {
    return (
      <CenteredCard title="The stage is empty">
        <p className="text-sm text-white/60">
          No match has begun in this room yet. Return to the lobby while the players gather.
        </p>
        <Link
          to={`/rooms/${code}`}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
        >
          Back to lobby
        </Link>
      </CenteredCard>
    )
  }

  if (status === 'error' || !state) {
    return (
      <CenteredCard title="Something stirred in the dark">
        <p className="text-sm text-crimson">{error ?? 'Could not load this match.'}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-6 text-sm text-gold hover:underline"
        >
          Try again
        </button>
      </CenteredCard>
    )
  }

  const game = state.game
  const role = getRole(state.me?.role_key)
  const phaseLabel =
    game.phase === 'role_reveal'
      ? 'Role reveal'
      : game.phase === 'night'
        ? `Night ${game.night_number}`
        : game.phase === 'day'
          ? `Day ${game.day_number}`
          : game.phase === 'hunter'
            ? 'Hunter’s shot'
            : 'Ended'
  const awaiting = Math.max(0, game.total_players - game.confirmed_count)
  const inReveal = game.phase === 'role_reveal'
  const ended = game.phase === 'ended'
  const showDusk =
    !ended &&
    (game.phase === 'night' || game.phase === 'hunter') &&
    Boolean(
      state.day_summary.executed ||
        state.day_summary.tied ||
        (state.day_summary.extra_deaths?.length ?? 0) > 0,
    )

  return (
    <div className="relative flex min-h-full flex-col">
      <Ambience mapKey={mapKey} className="opacity-60" />
      <header className="relative mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/rooms" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-white/45">
          {game.is_practice && (
            <span className="rounded-full border border-moonlight/40 bg-moonlight/10 px-3 py-0.5 text-moonlight">
              AI practice
            </span>
          )}
          <span className="rounded border border-white/12 px-2 py-0.5 font-mono tracking-[0.25em]">
            {game.room_code}
          </span>
          <span className="rounded-full border border-gold/40 px-3 py-0.5 text-gold">
            {phaseLabel}
          </span>
          {game.phase !== 'role_reveal' && (
            <Link
              to={`/village/${game.room_code}`}
              className="rounded-full border border-gold/30 bg-gold/10 px-3 py-0.5 text-gold/85 transition hover:bg-gold/20 hover:text-gold"
            >
              Enter village
            </Link>
          )}
          {game.is_practice && (
            <button
              type="button"
              onClick={() => void leavePractice()}
              disabled={leaving}
              className="rounded-full border border-white/15 px-3 py-0.5 text-white/60 transition hover:border-white/30 hover:text-white disabled:opacity-50"
            >
              {leaving ? 'Leaving…' : 'Leave practice'}
            </button>
          )}
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl text-white">{game.room_name}</h1>
            <p className="mt-1 text-xs uppercase tracking-[0.2em] text-white/40">
              {game.total_players} souls · {game.confirmed_count} revealed
            </p>
          </div>
          {inReveal && (
            <p className="text-xs text-white/45">
              {awaiting === 0 ? 'All roles revealed' : `${awaiting} still reading their fate`}
            </p>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson"
          >
            {error}
          </p>
        )}

        {game.phase === 'night' && (
          <section className="relative mt-8 overflow-hidden rounded-2xl border border-moonlight/20 bg-gradient-to-b from-moonlight/10 to-transparent p-8 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-moonlight/20 text-4xl shadow-[0_0_60px_-10px_rgba(169,195,232,0.8)]">
              ☾
            </div>
            <h2 className="mt-4 font-display text-4xl tracking-[0.3em] text-moonlight uppercase">
              Night {game.night_number}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-white/50">
              The village sleeps. The Game Master resolves every action in priority order.
            </p>
            <p className="mt-3 text-[11px] tracking-[0.2em] text-white/35 uppercase">
              {state.night.submitted}/{state.night.required} night decisions received
            </p>
          </section>
        )}

        {game.phase === 'hunter' && (
          <section className="mt-8 rounded-2xl border border-crimson/30 bg-crimson/10 p-8 text-center">
            <h2 className="font-display text-3xl tracking-[0.2em] text-crimson uppercase">
              The Hunter’s last breath
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-white/55">
              {state.pending_hunter === user?.id
                ? 'You may take one soul with you.'
                : `${state.players.find((p) => p.user_id === state.pending_hunter)?.username ?? 'The Hunter'} is choosing a final target.`}
            </p>
          </section>
        )}

        {showDusk && <DuskBanner summary={state.day_summary} />}

        {game.phase === 'day' && (
          <DawnBanner summary={state.summary} day={game.day_number} />
        )}

        {ended && (
          <GameOverBanner
            winner={game.winner_faction}
            reveal={state.reveal}
            practice={game.is_practice}
          />
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
          <section className="flex flex-col gap-6">
            {!role ? (
              <div className="rounded-2xl border border-white/8 bg-charcoal/60 p-8 text-center backdrop-blur">
                <p className="text-sm text-white/50">
                  You are watching from the shadows — no secret role was dealt to you.
                </p>
              </div>
            ) : (
              <RoleCard
                role={role}
                confirmed={state.me?.is_confirmed ?? false}
                inReveal={inReveal}
                confirming={busy === 'confirm'}
                onConfirm={() => void act('confirm', () => confirmRole(game.id))}
                pack={state.pack}
              />
            )}

            {game.phase === 'night' && role && state.me && (
              <NightPanel
                state={state}
                role={role}
                userId={user?.id ?? ''}
                busy={busy}
                onSubmit={(action, target) =>
                  void act(action, () => submitNightAction(game.id, action, target))
                }
              />
            )}

            {game.phase === 'hunter' && state.pending_hunter === user?.id && (
              <HunterShotPanel
                targets={state.players.filter(
                  (p) => p.is_alive && p.user_id !== state.pending_hunter,
                )}
                busy={busy === 'hunter'}
                onFire={(target) =>
                  void act('hunter', () => submitHunterShot(game.id, target))
                }
              />
            )}

            {game.phase === 'day' && state.me && (
              <DayPanel
                state={state}
                userId={user?.id ?? ''}
                busy={busy}
                onVote={(target) =>
                  void act('vote', () => submitDayVote(game.id, target))
                }
              />
            )}

            {state.reports.length > 0 && <Reports reports={state.reports} />}

            {state.me && role && (
              <GameChat
                gameId={game.id}
                phase={game.phase}
                userId={user?.id ?? ''}
                meAlive={state.me.is_alive && !ended}
                packVisible={state.pack !== null}
                isWolf={role.faction === 'werewolf'}
                players={state.players}
              />
            )}
          </section>

          <aside className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">The gathered</h2>
              <ul className="mt-4 flex flex-col gap-2">
                {state.players.map((player) => (
                  <li
                    key={player.user_id}
                    className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                      player.is_alive
                        ? 'border-white/8 bg-white/[0.03]'
                        : 'border-white/5 bg-white/[0.01]'
                    }`}
                  >
                    <span className="w-5 shrink-0 text-center font-mono text-[11px] text-white/30">
                      {player.seat}
                    </span>
                    <span
                      aria-hidden
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        player.is_alive ? 'bg-emerald-400/80' : 'bg-crimson/40'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm ${
                          player.is_alive ? 'text-white' : 'text-white/35 line-through'
                        }`}
                      >
                        {player.username}
                        {player.user_id === user?.id && (
                          <span className="ml-1.5 text-[10px] text-white/35">(you)</span>
                        )}
                        {player.is_bot && <span className={AI_BADGE}>AI</span>}
                      </p>
                      {player.is_host && (
                        <p className="text-[10px] tracking-[0.2em] text-gold/80 uppercase">Host</p>
                      )}
                    </div>
                    {inReveal && (
                      <span
                        aria-label={player.is_confirmed ? 'Role confirmed' : 'Reading role'}
                        className={`text-xs ${player.is_confirmed ? 'text-emerald-400/90' : 'text-white/25'}`}
                      >
                        {player.is_confirmed ? '✓' : '…'}
                      </span>
                    )}
                    {!player.is_alive && !inReveal && (
                      <span className="text-[10px] tracking-[0.2em] text-crimson/70 uppercase">
                        Dead
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <p className="text-xs leading-relaxed text-white/30">
              Roles were dealt by the server. Until the final verdict, nobody — not even the host —
              can read another player's secret role. Night actions and ballots resolve
              deterministically inside the database.
            </p>

            {game.is_practice && (
              <p className="rounded-xl border border-moonlight/25 bg-moonlight/[0.06] px-4 py-3 text-xs leading-relaxed text-moonlight/80">
                Seats marked AI are played by the Game Master. They act on their own each phase —
                this hunt awards no renown and stays out of your match history.
              </p>
            )}
          </aside>
        </div>
      </main>
    </div>
  )
}

function RoleCard({
  role,
  confirmed,
  inReveal,
  confirming,
  onConfirm,
  pack,
}: {
  role: RoleDefinition
  confirmed: boolean
  inReveal: boolean
  confirming: boolean
  onConfirm: () => void
  pack: GameState['pack']
}) {
  const faction = FACTIONS[role.faction]

  return (
    <article
      data-testid="role-card"
      className="overflow-hidden rounded-2xl border bg-charcoal/70 backdrop-blur"
      style={{ borderColor: `${faction.color}55`, boxShadow: `0 0 80px -40px ${faction.color}` }}
    >
      <div
        className="h-1 w-full"
        style={{ background: `linear-gradient(90deg, transparent, ${faction.color}, transparent)` }}
      />
      <div className="p-7">
        <p className="text-[11px] tracking-[0.3em] text-white/35 uppercase">Your secret role</p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-display text-3xl text-white">{role.name}</h2>
          <span className="text-sm text-white/40">{role.nameVi}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase"
            style={{ backgroundColor: `${faction.color}22`, color: faction.color }}
          >
            {faction.label}
          </span>
          <span className="rounded-full border border-white/12 px-2.5 py-0.5 text-[11px] text-white/50 capitalize">
            {role.category}
          </span>
          <span className="rounded-full border border-white/12 px-2.5 py-0.5 text-[11px] text-white/50">
            {role.nightPriority > 0
              ? `Acts at night · priority ${role.nightPriority}`
              : 'No night action'}
          </span>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-white/70">{role.description}</p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-[11px] tracking-[0.2em] text-white/35 uppercase">Abilities</h3>
            <ul className="mt-2 flex flex-col gap-1.5">
              {role.abilities.map((ability) => (
                <li key={ability} className="flex gap-2 text-sm text-white/75">
                  <span aria-hidden style={{ color: faction.color }}>
                    ◆
                  </span>
                  {ability}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-[11px] tracking-[0.2em] text-white/35 uppercase">Victory</h3>
            <p className="mt-2 text-sm leading-relaxed text-white/75">{role.winCondition}</p>
          </div>
        </div>

        {pack && pack.length > 0 && (
          <div className="mt-5 rounded-xl border border-crimson/30 bg-crimson/10 p-4">
            <h3 className="text-[11px] tracking-[0.2em] text-crimson uppercase">The pack</h3>
            <ul className="mt-2 flex flex-col gap-1">
              {pack.map((member) => {
                const mateRole = getRole(member.role_key)
                return (
                  <li key={member.user_id} className="flex items-center justify-between gap-2 text-sm">
                    <span className={member.is_alive ? 'text-white/80' : 'text-white/35 line-through'}>
                      {member.username}
                      {member.is_bot && <span className={AI_BADGE}>AI</span>}
                    </span>
                    <span className="text-xs text-crimson/80">{mateRole?.name ?? member.role_key}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-5">
          {inReveal ? (
            <>
              <p className="text-xs text-white/45">
                {confirmed
                  ? 'Your role is sealed. Waiting for the others…'
                  : 'Read carefully. The night begins once everyone confirms.'}
              </p>
              <Button onClick={onConfirm} loading={confirming} disabled={confirmed}>
                {confirmed ? 'Role confirmed' : 'I have seen my role'}
              </Button>
            </>
          ) : (
            <p className="text-xs text-white/45">
              {role.nightPriority > 0
                ? 'Your night call opens when the Game Master reaches your priority.'
                : 'You have no night action. Your moment comes at dawn.'}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

type ActionRow = {
  kind: NightActionKind
  label: string
  hint: string
  targets: GameState['players']
}

function NightPanel({
  state,
  role,
  userId,
  busy,
  onSubmit,
}: {
  state: GameState
  role: RoleDefinition
  userId: string
  busy: string | null
  onSubmit: (action: NightActionKind, target: string | null) => void
}) {
  const me = state.me
  const [selection, setSelection] = useState<Record<string, string>>({})
  if (!me) return null

  if (!me.is_alive) {
    return (
      <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
        <h2 className="font-display text-lg text-gold">Among the dead</h2>
        <p className="mt-2 text-sm text-white/45">
          The night belongs to the living now. Watch, and wait for dawn.
        </p>
      </section>
    )
  }

  const alive = state.players.filter((p) => p.is_alive)
  const others = alive.filter((p) => p.user_id !== userId)
  const packIds = new Set((state.pack ?? []).map((p) => p.user_id))
  const isWolf = role.faction === 'werewolf'
  const wolfTargets = others.filter((p) => !packIds.has(p.user_id))
  const submitted = state.night.my_actions

  const rows: ActionRow[] = []
  if (isWolf) {
    rows.push({
      kind: 'kill',
      label: 'Pack vote',
      hint: 'Your vote joins the pack’s hunt.',
      targets: wolfTargets,
    })
  }
  if (role.key === 'white_wolf' || role.key === 'assassin') {
    rows.push({
      kind: 'kill',
      label: 'Night kill',
      hint: 'One blade, one target.',
      targets: others,
    })
  }
  if (role.key === 'alpha_wolf' && !me.used_override) {
    rows.push({
      kind: 'override',
      label: 'Alpha override',
      hint: 'Once per game, name the pack’s victim yourself.',
      targets: wolfTargets,
    })
  }
  if (role.key === 'wolf_assassin' && !me.used_silent_kill) {
    rows.push({
      kind: 'silent_kill',
      label: 'Silent kill',
      hint: 'Once per game. Bypasses every ward and draught.',
      targets: wolfTargets,
    })
  }
  if (role.key === 'corrupted_wolf') {
    rows.push({
      kind: 'curse',
      label: 'Curse',
      hint: 'The victim’s next ability will fail.',
      targets: others,
    })
  }
  if (role.key === 'seer') {
    rows.push({
      kind: 'inspect',
      label: 'Inspect',
      hint: 'Learn one soul’s faction.',
      targets: others,
    })
  }
  if (role.key === 'guardian') {
    rows.push({
      kind: 'protect',
      label: 'Raise a ward',
      hint: me.guardian_last_target
        ? 'You cannot ward the same player twice in a row.'
        : 'Shield one player from the night’s bite.',
      targets: alive.filter((p) => p.user_id !== me.guardian_last_target),
    })
  }
  if (role.key === 'alchemist') {
    const healingTonight = submitted.some((a) => a.action === 'heal')
    const poisonTonight = submitted.some((a) => a.action === 'poison')

    if (!me.used_heal && !poisonTonight) {
      rows.push({
        kind: 'heal',
        label: 'Healing draught',
        hint: 'Single use. Can turn a bite aside.',
        targets: alive,
      })
    }
    if (!me.used_poison && !healingTonight) {
      rows.push({
        kind: 'poison',
        label: 'Poison vial',
        hint: 'Single use. Bypasses wards and draughts.',
        targets: others,
      })
    }
  }

  const canSkip =
    isWolf || ['seer', 'guardian', 'alchemist', 'white_wolf', 'assassin'].includes(role.key)

  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg text-gold">Your night call</h2>
        <span className="text-[11px] tracking-[0.15em] text-white/35 uppercase">
          {state.night.submitted}/{state.night.required} decisions
        </span>
      </div>

      {me.is_cursed && (
        <p className="mt-3 rounded-lg border border-crimson/30 bg-crimson/10 px-3 py-2 text-xs text-crimson">
          A chill clings to you. Your next ability will fail.
        </p>
      )}

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-white/45">
          You have no action tonight. Let the village sleep — or pretend to.
        </p>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {rows.map((row) => {
            const current = submitted.find((a) => a.action === row.kind)
            const currentName = current?.target_user_id
              ? state.players.find((p) => p.user_id === current.target_user_id)?.username
              : null
            const value = selection[row.kind] ?? current?.target_user_id ?? ''

            return (
              <div
                key={row.kind}
                className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-white/85">{row.label}</p>
                  {currentName && (
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300/90">
                      Chosen: {currentName}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-white/35">{row.hint}</p>
                <div className="mt-2 flex gap-2">
                  <select
                    aria-label={row.label}
                    value={value}
                    onChange={(e) =>
                      setSelection((prev) => ({ ...prev, [row.kind]: e.target.value }))
                    }
                    className="min-w-0 flex-1 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-gold/70 focus:outline-none"
                  >
                    <option value="" className="bg-charcoal">
                      Choose a target…
                    </option>
                    {row.targets.map((target) => (
                      <option key={target.user_id} value={target.user_id} className="bg-charcoal">
                        {target.username}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    disabled={!value}
                    loading={busy === row.kind}
                    onClick={() => onSubmit(row.kind, value || null)}
                  >
                    Confirm
                  </Button>
                </div>
              </div>
            )
          })}

          {canSkip && (
            <button
              type="button"
              onClick={() => onSubmit('skip', null)}
              disabled={busy === 'skip'}
              className="self-start text-xs text-white/40 underline-offset-4 transition hover:text-white hover:underline disabled:opacity-40"
            >
              Abstain tonight
            </button>
          )}
        </div>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-white/30">
        The Game Master resolves the night the moment the last decision arrives.
      </p>
    </section>
  )
}

function HunterShotPanel({
  targets,
  busy,
  onFire,
}: {
  targets: GameState['players']
  busy: boolean
  onFire: (target: string | null) => void
}) {
  const [target, setTarget] = useState('')

  return (
    <section className="rounded-2xl border border-crimson/30 bg-crimson/5 p-6 backdrop-blur">
      <h2 className="font-display text-lg text-crimson">Final shot</h2>
      <p className="mt-2 text-sm text-white/55">
        The grave is already calling. Take one soul with you, or lower the bow.
      </p>
      <div className="mt-4 flex gap-2">
        <select
          aria-label="Hunter target"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-gold/70 focus:outline-none"
        >
          <option value="" className="bg-charcoal">
            Choose a target…
          </option>
          {targets.map((player) => (
            <option key={player.user_id} value={player.user_id} className="bg-charcoal">
              {player.username}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          disabled={!target}
          loading={busy}
          onClick={() => onFire(target || null)}
        >
          Fire
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => onFire(null)}>
          Lower the bow
        </Button>
      </div>
    </section>
  )
}

function DayPanel({
  state,
  userId,
  busy,
  onVote,
}: {
  state: GameState
  userId: string
  busy: string | null
  onVote: (target: string | null) => void
}) {
  const me = state.me
  const [selection, setSelection] = useState('')
  if (!me) return null

  if (!me.is_alive) {
    return (
      <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
        <h2 className="font-display text-lg text-gold">A voice from the grave</h2>
        <p className="mt-2 text-sm text-white/45">
          The dead do not vote. Watch the living turn on one another.
        </p>
      </section>
    )
  }

  const targets = state.players.filter((p) => p.is_alive && p.user_id !== userId)
  const myVoteName = state.day.my_vote
    ? state.players.find((p) => p.user_id === state.day.my_vote)?.username
    : null
  const voted = state.day.my_vote !== null

  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg text-gold">The village votes</h2>
        <span className="text-[11px] tracking-[0.15em] text-white/35 uppercase">
          {state.day.submitted}/{state.day.required} ballots
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-white/45">
        Ballots are secret. Whoever holds the most votes is exiled; an exact tie exiles no one.
      </p>

      {myVoteName && (
        <span className="mt-3 inline-flex rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] text-emerald-300/90">
          Your ballot: {myVoteName}
        </span>
      )}

      <div className="mt-4 flex gap-2">
        <select
          aria-label="Exile vote"
          value={selection}
          onChange={(e) => setSelection(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-gold/70 focus:outline-none"
        >
          <option value="" className="bg-charcoal">
            Choose a target…
          </option>
          {targets.map((target) => (
            <option key={target.user_id} value={target.user_id} className="bg-charcoal">
              {target.username}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          disabled={!selection}
          loading={busy === 'vote'}
          onClick={() => onVote(selection || null)}
        >
          {voted ? 'Change vote' : 'Cast vote'}
        </Button>
      </div>

      {state.settings.allow_abstain ? (
        <button
          type="button"
          onClick={() => onVote(null)}
          disabled={busy === 'vote'}
          className="mt-3 self-start text-xs text-white/40 underline-offset-4 transition hover:text-white hover:underline disabled:opacity-40"
        >
          Abstain from the vote
        </button>
      ) : (
        <p className="mt-3 text-[11px] text-white/30">Abstaining is disabled — every living soul must vote.</p>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-white/30">
        The moment the last ballot lands, the Game Master counts the votes and night falls again.
      </p>
    </section>
  )
}

function DuskBanner({ summary }: { summary: DaySummary }) {
  const executed = summary.executed
  const extra = summary.extra_deaths ?? []
  const executedRole = executed ? getRole(executed.role_key) : null
  const faction = executedRole ? FACTIONS[executedRole.faction] : null

  return (
    <section className="mt-8 rounded-2xl border border-crimson/25 bg-gradient-to-b from-crimson/10 to-transparent p-6">
      <h2 className="font-display text-xl tracking-[0.2em] text-crimson uppercase">
        The village’s verdict
      </h2>
      {executed ? (
        <p className="mt-2 text-sm text-white/65">
          <span className="text-white/90">{executed.username}</span> was exiled
          {executedRole ? (
            <>
              {' — '}
              <span style={{ color: faction?.color }}>{executedRole.name}</span>
            </>
          ) : null}
          .
        </p>
      ) : summary.tied ? (
        <p className="mt-2 text-sm text-white/60">The vote was tied. No one was exiled.</p>
      ) : (
        <p className="mt-2 text-sm text-white/60">No clear verdict was reached.</p>
      )}
      {extra.map((death) => {
        const deathRole = getRole(death.role_key)
        return (
          <p key={death.user_id} className="mt-1 text-sm text-white/55">
            The Hunter’s parting shot found{' '}
            <span className="text-white/85">{death.username}</span>
            {deathRole ? <> — {deathRole.name}</> : null}.
          </p>
        )
      })}
    </section>
  )
}

const WINNER_META: Record<string, { label: string; color: string }> = {
  village: { label: 'The Village prevails', color: FACTIONS.village.color },
  werewolf: { label: 'The wolves take the village', color: FACTIONS.werewolf.color },
  neutral: { label: 'A neutral power claims the night', color: FACTIONS.neutral.color },
  independent: { label: 'A lone will survives the dark', color: FACTIONS.independent.color },
  none: { label: 'No one walks away', color: '#a9c3e8' },
}

function GameOverBanner({
  winner,
  reveal,
  practice,
}: {
  winner: string | null
  reveal: PlayerReveal[] | null
  practice: boolean
}) {
  const meta = WINNER_META[winner ?? 'none'] ?? WINNER_META.none

  return (
    <section className="mt-8 rounded-2xl border border-white/10 bg-charcoal/70 p-8 backdrop-blur">
      <div className="text-center">
        <p className="text-[11px] tracking-[0.3em] text-white/35 uppercase">The match is over</p>
        <h2
          className="mt-3 font-display text-3xl tracking-[0.15em] uppercase"
          style={{ color: meta.color }}
        >
          {meta.label}
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-white/45">
          Every secret role is laid bare. The Game Master closes the book on this village.
        </p>
        {practice && (
          <p className="mx-auto mt-3 max-w-md text-xs text-moonlight/70">
            This was a practice hunt — no renown was awarded and the match stays out of your
            history.
          </p>
        )}
      </div>

      {reveal && reveal.length > 0 && (
        <ul className="mx-auto mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">
          {reveal.map((entry) => {
            const entryRole = getRole(entry.role_key)
            const entryFaction = entryRole ? FACTIONS[entryRole.faction] : null
            return (
              <li
                key={entry.user_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2"
              >
                <span className={`truncate text-sm ${entry.is_alive ? 'text-white' : 'text-white/35'}`}>
                  {entry.username}
                  {entry.is_bot && <span className={AI_BADGE}>AI</span>}
                </span>
                <span
                  className="shrink-0 text-xs"
                  style={{ color: entryFaction?.color ?? '#ffffff99' }}
                >
                  {entryRole?.name ?? entry.role_key}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function DawnBanner({ summary, day }: { summary: GameState['summary']; day: number }) {  const deaths = summary.deaths ?? []
  const saved = summary.saved ?? []

  return (
    <section className="mt-8 rounded-2xl border border-gold/25 bg-gradient-to-b from-gold/10 to-transparent p-8 text-center">
      <h2 className="font-display text-4xl tracking-[0.3em] text-gold uppercase">Day {day}</h2>
      {deaths.length === 0 ? (
        <p className="mx-auto mt-3 max-w-md text-sm text-white/55">
          No one perished in the night. An uneasy dawn settles over the village.
        </p>
      ) : (
        <div className="mx-auto mt-3 flex max-w-md flex-col gap-1 text-sm text-white/65">
          {deaths.map((death) => {
            const deathRole = getRole(death.role_key)
            return (
              <p key={death.user_id}>
                <span className="text-white/85">{death.username}</span> was found dead
                {deathRole ? <> — {deathRole.name}</> : null}.
              </p>
            )
          })}
        </div>
      )}
      {saved.length > 0 && (
        <p className="mt-2 text-[11px] tracking-[0.15em] text-emerald-300/70 uppercase">
          Death was turned aside.
        </p>
      )}
    </section>
  )
}

function Reports({ reports }: { reports: GameReport[] }) {
  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <h2 className="font-display text-lg text-gold">Whispers & visions</h2>
      <ul className="mt-4 flex flex-col gap-3">
        {reports.slice(0, 8).map((report, index) => (
          <li
            key={`${report.night}-${report.kind}-${index}`}
            className="rounded-xl border border-white/8 bg-white/[0.02] px-4 py-3"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-white/85">{report.title}</p>
              <span className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
                Night {report.night}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-white/50">{report.body}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function CenteredCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center px-6">
      <section className="w-full max-w-md rounded-2xl border border-white/8 bg-charcoal/60 p-8 text-center backdrop-blur">
        <h1 className="font-display text-2xl text-white">{title}</h1>
        <div className="mt-3">{children}</div>
      </section>
    </main>
  )
}
