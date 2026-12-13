import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LangToggle } from '../components/ui/LangToggle'
import { MoonLoader } from '../components/ui/MoonLoader'
import { useT, tr } from '../lib/lang'
import { mapOf } from '../lib/maps'
import { FACTIONS, getRole } from '../lib/roles'
import {
  getMatchTimeline,
  mapTimelineError,
  type MatchTimeline,
  type TimelineAction,
  type TimelineCastMember,
  type TimelineDeath,
  type TimelineEvent,
  type TimelineVote,
} from '../lib/timeline'

const AI_BADGE =
  'ml-1.5 rounded border border-moonlight/30 px-1 py-px text-[9px] tracking-[0.15em] text-moonlight/80 uppercase'

const ACTION_VERB: Record<string, [en: string, vi: string]> = {
  kill: ['voted to kill', 'đã bỏ phiếu giết'],
  override: ['overrode the hunt against', 'đã đảo ngược cuộc săn nhắm vào'],
  silent_kill: ['silently marked', 'đã lặng lẽ đánh dấu'],
  inspect: ['read the aura of', 'đã đọc hào quang của'],
  protect: ['raised a ward over', 'đã dựng kết giới lên'],
  heal: ['gave the draught to', 'đã trao liều thuốc cho'],
  poison: ['slipped poison to', 'đã bỏ độc vào'],
  curse: ['laid a curse on', 'đã giáng lời nguyền lên'],
}

const WINNER_META: Record<string, { label: string; labelVi: string; color: string }> = {
  village: {
    label: 'The Village prevailed',
    labelVi: 'Dân làng đã thắng thế',
    color: FACTIONS.village.color,
  },
  werewolf: {
    label: 'The wolves took the village',
    labelVi: 'Bầy sói đã chiếm lấy ngôi làng',
    color: FACTIONS.werewolf.color,
  },
  neutral: {
    label: 'A neutral power claimed the night',
    labelVi: 'Một thế lực trung lập đã đoạt lấy màn đêm',
    color: FACTIONS.neutral.color,
  },
  independent: {
    label: 'A lone will survived the dark',
    labelVi: 'Một ý chí đơn độc đã sống sót qua bóng tối',
    color: FACTIONS.independent.color,
  },
  none: { label: 'No one walked away', labelVi: 'Không một ai rời khỏi được', color: '#a9c3e8' },
}

type DayOutcome =
  | { kind: 'executed'; target: TimelineDeath }
  | { kind: 'tied' }
  | { kind: 'abstained' }

type HunterCall = { night?: number; day?: number; hunter: string; seq: number }
type HunterShot = { seq: number; target: string | null }

export function TimelinePage() {
  const t = useT()
  const { gameId = '' } = useParams()
  const [data, setData] = useState<MatchTimeline | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let alive = true
    setStatus('loading')
    setError(null)
    getMatchTimeline(gameId)
      .then((next) => {
        if (!alive) return
        setData(next)
        setStatus('ready')
      })
      .catch((err) => {
        if (!alive) return
        setError(mapTimelineError(err))
        setStatus('error')
      })
    return () => {
      alive = false
    }
  }, [gameId])

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/menu" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-4">
          <Link to="/history" className="text-sm text-white/60 transition hover:text-white">
            {t('Back to history', 'Về lịch sử')}
          </Link>
          <LangToggle compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        {status === 'loading' && (
          <MoonLoader label={t('Unsealing the chronicle…', 'Đang mở ấn biên niên…')} />
        )}

        {status === 'error' && (
          <section className="mt-8 rounded-2xl border border-crimson/40 bg-crimson/10 p-8 text-center">
            <p className="font-display text-xl text-white">
              {t('The chronicle stayed sealed', 'Biên niên vẫn còn niêm phong')}
            </p>
            <p className="mt-2 text-sm text-crimson">{error}</p>
            <Link to="/history" className="mt-6 inline-block text-sm text-gold hover:underline">
              {t('Back to match history', 'Về lịch sử ván đấu')}
            </Link>
          </section>
        )}

        {status === 'ready' && data && <Chronicle data={data} />}
      </main>
    </div>
  )
}

function Chronicle({ data }: { data: MatchTimeline }) {
  const t = useT()
  const { match, me } = data
  const byId = new Map(data.cast.map((member) => [member.user_id, member]))
  const meta = WINNER_META[match.winner_faction ?? 'none'] ?? WINNER_META.none
  const myRole = me ? getRole(me.role_key) : null
  const myFaction = myRole ? FACTIONS[myRole.faction] : null

  const opening = data.events.find((event) => event.type === 'game_started') ?? null
  const deathsByNight = new Map<number, TimelineDeath[]>()
  const outcomeByDay = new Map<number, DayOutcome>()
  let hunterCall: HunterCall | null = null
  let hunterShot: HunterShot | null = null

  for (const event of data.events) {
    const payload = event.payload
    switch (event.type) {
      case 'night_resolved':
        if (payload.night) deathsByNight.set(payload.night, payload.deaths ?? [])
        break
      case 'player_executed':
        if (payload.day && payload.target && typeof payload.target === 'object') {
          outcomeByDay.set(payload.day, { kind: 'executed', target: payload.target })
        }
        break
      case 'vote_tied':
        if (payload.day) outcomeByDay.set(payload.day, { kind: 'tied' })
        break
      case 'vote_abstained':
        if (payload.day) outcomeByDay.set(payload.day, { kind: 'abstained' })
        break
      case 'hunter_called':
        hunterCall = {
          night: payload.night,
          day: payload.day,
          hunter: payload.hunter ?? '',
          seq: event.seq,
        }
        break
      case 'hunter_shot':
        hunterShot = {
          seq: event.seq,
          target: typeof payload.target === 'string' ? payload.target : null,
        }
        break
    }
  }

  const maxNight = Math.max(
    match.night_number,
    ...Array.from(deathsByNight.keys()),
    ...data.actions.map((action) => action.night),
    hunterCall?.night ?? 0,
    0,
  )
  const maxDay = Math.max(
    match.day_number,
    ...Array.from(outcomeByDay.keys()),
    ...data.votes.map((vote) => vote.day),
    hunterCall?.day ?? 0,
    0,
  )

  const chapters: ReactNode[] = []
  if (opening) {
    chapters.push(<OpeningCard key="opening" event={opening} />)
  }

  for (let night = 1; night <= maxNight; night += 1) {
    const deaths = deathsByNight.has(night)
      ? (deathsByNight.get(night) ?? [])
      : deathsFromCast(data.cast, night)
    const call = hunterCall && hunterCall.night === night ? hunterCall : null
    const shot = call && hunterShot && hunterShot.seq > call.seq ? hunterShot : null
    chapters.push(
      <NightBlock
        key={`night-${night}`}
        night={night}
        actions={data.actions.filter((action) => action.night === night)}
        deaths={deaths}
        call={call}
        shot={shot}
        byId={byId}
      />,
    )

    const dayHasContent =
      outcomeByDay.has(night) ||
      data.votes.some((vote) => vote.day === night) ||
      hunterCall?.day === night
    if (night <= maxDay && dayHasContent) {
      const dayCall = hunterCall && hunterCall.day === night ? hunterCall : null
      const dayShot = dayCall && hunterShot && hunterShot.seq > dayCall.seq ? hunterShot : null
      chapters.push(
        <DayBlock
          key={`day-${night}`}
          day={night}
          votes={data.votes.filter((vote) => vote.day === night)}
          outcome={outcomeByDay.get(night) ?? null}
          call={dayCall}
          shot={dayShot}
          byId={byId}
        />,
      )
    }
  }

  for (let day = maxNight + 1; day <= maxDay; day += 1) {
    if (!outcomeByDay.has(day) && !data.votes.some((vote) => vote.day === day)) continue
    const call = hunterCall && hunterCall.day === day ? hunterCall : null
    const shot = call && hunterShot && hunterShot.seq > call.seq ? hunterShot : null
    chapters.push(
      <DayBlock
        key={`day-${day}`}
        day={day}
        votes={data.votes.filter((vote) => vote.day === day)}
        outcome={outcomeByDay.get(day) ?? null}
        call={call}
        shot={shot}
        byId={byId}
      />,
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] tracking-[0.3em] text-white/35 uppercase">
            {t('The full chronicle', 'Toàn bộ biên niên')}
          </p>
          <h1 className="mt-1 font-display text-4xl text-white">{match.room_name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/45">
            <span className="rounded border border-white/12 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.2em]">
              {match.room_code}
            </span>
            <span>{mapOf(match.map).label}</span>
            <span className="text-white/20">·</span>
            <span>{t(`${match.total_players} souls`, `${match.total_players} linh hồn`)}</span>
            <span className="text-white/20">·</span>
            <span>{formatDate(match.ended_at)}</span>
            {match.is_practice && (
              <>
                <span className="text-white/20">·</span>
                <span className="text-moonlight/80">{t('Practice hunt', 'Ván luyện tập')}</span>
              </>
            )}
          </p>
        </div>
        <div className="text-right">
          <p
            className={`text-[11px] font-medium tracking-[0.2em] uppercase ${
              me?.won ? 'text-emerald-300' : 'text-crimson/80'
            }`}
          >
            {me?.won ? t('Victory', 'Chiến thắng') : t('Defeat', 'Thất bại')}
          </p>
          <p className="mt-1 text-sm text-white/55">
            {t('as', 'trong vai')}{' '}
            <span style={{ color: myFaction?.color }}>
              {myRole ? t(myRole.name, myRole.nameVi) : t('a wanderer', 'kẻ lang bạc')}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_330px]">
        <section className="flex flex-col gap-4">
          {chapters.length === 0 ? (
            <p className="rounded-2xl border border-white/8 bg-charcoal/60 px-5 py-8 text-center text-sm text-white/40">
              {t('No steps of this hunt were recorded.', 'Không có diễn biến nào của ván săn này được ghi lại.')}
            </p>
          ) : (
            chapters
          )}
          <VerdictCard match={match} meta={meta} />
        </section>

        <aside className="flex flex-col gap-6">
          <CastCard cast={data.cast} meId={me?.user_id ?? null} />
          <p className="rounded-xl border border-white/8 bg-white/[0.02] px-4 py-3 text-xs leading-relaxed text-white/35">
            {t(
              'Night calls and secret ballots are sealed while a hunt runs. Only a participant may read them here, and only after a winner has been declared.',
              'Lời triệu trong đêm và những lá phiếu kín đều được niêm phong khi ván săn đang diễn ra. Chỉ người tham gia mới đọc được tại đây, và chỉ sau khi đã tuyên bố người thắng.',
            )}
          </p>
        </aside>
      </div>
    </>
  )
}

function OpeningCard({ event }: { event: TimelineEvent }) {
  const t = useT()
  const count = event.payload.players ?? null
  return (
    <article className="rounded-2xl border border-white/8 bg-charcoal/60 px-5 py-4 backdrop-blur">
      <h2 className="font-display text-sm tracking-[0.25em] text-white/60 uppercase">
        {t('The gathering', 'Buổi tụ họp')}
      </h2>
      <p className="mt-2 text-sm text-white/55">
        {count
          ? t(`${count} souls took their seats`, `${count} linh hồn đã ngồi vào chỗ`)
          : t('The players took their seats', 'Những người chơi đã ngồi vào chỗ')}{' '}
        {t(
          'under the moon. Roles were dealt by the Game Master.',
          'dưới ánh trăng. Vai trò do Quản trò chia.',
        )}
      </p>
    </article>
  )
}

function NightBlock({
  night,
  actions,
  deaths,
  call,
  shot,
  byId,
}: {
  night: number
  actions: TimelineAction[]
  deaths: TimelineDeath[]
  call: HunterCall | null
  shot: HunterShot | null
  byId: Map<string, TimelineCastMember>
}) {
  const t = useT()
  const named = actions.filter((action) => action.action !== 'skip')
  const attemptedKill = named.some(
    (action) =>
      action.target_id && ['kill', 'override', 'silent_kill', 'poison'].includes(action.action),
  )

  return (
    <article className="overflow-hidden rounded-2xl border border-moonlight/20 bg-gradient-to-b from-moonlight/10 to-transparent backdrop-blur">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="font-display text-xl tracking-[0.2em] text-moonlight uppercase">
          {t(`Night ${night}`, `Đêm ${night}`)}
        </h2>
        <span className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
          {t('The village sleeps', 'Ngôi làng chìm vào giấc ngủ')}
        </span>
      </div>

      <div className="px-5 pb-5">
        {named.length === 0 ? (
          <p className="mt-3 text-sm text-white/35">
            {t('No night calls were made.', 'Không có lời triệu nào được đưa ra.')}
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-1.5">
            {named.map((action, index) => {
              const actor = byId.get(action.actor_id)
              const actorRole = actor ? getRole(actor.role_key) : null
              const target = action.target_id ? byId.get(action.target_id) : null
              const verb = ACTION_VERB[action.action]
              return (
                <li
                  key={`${action.actor_id}-${action.action}-${index}`}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm"
                >
                  <span className="text-white/85">
                    {actor?.username ?? t('Someone', 'Một ai đó')}
                  </span>
                  {actorRole && (
                    <span
                      className="text-[10px] tracking-[0.15em] uppercase"
                      style={{ color: FACTIONS[actorRole.faction].color }}
                    >
                      {t(actorRole.name, actorRole.nameVi)}
                    </span>
                  )}
                  <span className="text-white/35">
                    {verb ? t(verb[0], verb[1]) : action.action}
                  </span>
                  <span className={target ? 'text-white/85' : 'text-white/30'}>
                    {target ? target.username : t('no one', 'không ai')}
                  </span>
                  {actor?.is_bot && <span className={AI_BADGE}>AI</span>}
                </li>
              )
            })}
          </ul>
        )}

        <div className="mt-4 border-t border-white/8 pt-3">
          <p className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
            {t('At dawn', 'Khi bình minh')}
          </p>
          {deaths.length === 0 ? (
            <p className="mt-1.5 text-sm text-white/55">
              {t('No one perished.', 'Không ai thiệt mạng.')}{' '}
              {attemptedKill && (
                <span className="text-emerald-300/70">
                  {t('Death was turned aside.', 'Cái chết đã bị đẩy lùi.')}
                </span>
              )}
            </p>
          ) : (
            <div className="mt-1.5 flex flex-col gap-1">
              {deaths.map((death) => (
                <DeathLine key={death.user_id} death={death} />
              ))}
            </div>
          )}
          {call && <HunterMoment call={call} shot={shot} byId={byId} />}
        </div>
      </div>
    </article>
  )
}

function DayBlock({
  day,
  votes,
  outcome,
  call,
  shot,
  byId,
}: {
  day: number
  votes: TimelineVote[]
  outcome: DayOutcome | null
  call: HunterCall | null
  shot: HunterShot | null
  byId: Map<string, TimelineCastMember>
}) {
  const t = useT()
  const tally = new Map<string, number>()
  let abstains = 0
  for (const vote of votes) {
    if (vote.target_id) tally.set(vote.target_id, (tally.get(vote.target_id) ?? 0) + 1)
    else abstains += 1
  }
  const tallyRows = Array.from(tally.entries()).sort((a, b) => b[1] - a[1])

  return (
    <article className="rounded-2xl border border-gold/25 bg-gradient-to-b from-gold/10 to-transparent px-5 py-4 backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl tracking-[0.2em] text-gold uppercase">
          {t(`Day ${day}`, `Ngày ${day}`)}
        </h2>
        <span className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
          {t('The village votes', 'Ngôi làng bỏ phiếu')}
        </span>
      </div>

      {votes.length === 0 ? (
        <p className="mt-3 text-sm text-white/35">
          {t('No ballots were recorded.', 'Không có lá phiếu nào được ghi lại.')}
        </p>
      ) : (
        <>
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {votes.map((vote) => (
              <li
                key={`${vote.day}-${vote.voter_id}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1.5 text-xs"
              >
                <span className="truncate text-white/70">
                  {byId.get(vote.voter_id)?.username ?? t('Unknown', 'Không rõ')}
                  {byId.get(vote.voter_id)?.is_bot && <span className={AI_BADGE}>AI</span>}
                </span>
                <span className="shrink-0 text-white/25">→</span>
                <span className={vote.target_id ? 'text-white/85' : 'text-white/35'}>
                  {vote.target_id
                    ? (byId.get(vote.target_id)?.username ?? t('Unknown', 'Không rõ'))
                    : t('abstained', 'không bỏ phiếu')}
                </span>
              </li>
            ))}
          </ul>

          {tallyRows.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {tallyRows.map(([targetId, count]) => (
                <span
                  key={targetId}
                  className="rounded-full border border-gold/25 bg-gold/[0.07] px-2.5 py-0.5 text-[11px] text-gold"
                >
                  {byId.get(targetId)?.username ?? t('Unknown', 'Không rõ')} ×{count}
                </span>
              ))}
              {abstains > 0 && (
                <span className="rounded-full border border-white/12 px-2.5 py-0.5 text-[11px] text-white/40">
                  {t(`Abstained ×${abstains}`, `Không bỏ phiếu ×${abstains}`)}
                </span>
              )}
            </div>
          )}
        </>
      )}

      <div className="mt-4 border-t border-white/8 pt-3">
        <p className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
          {t('The verdict', 'Phán quyết')}
        </p>
        {outcome?.kind === 'executed' ? (
          <p className="mt-1.5 text-sm text-white/70">
            <span className="text-white/90">{outcome.target.username}</span>{' '}
            {t('was exiled', 'đã bị trục xuất')}
            {renderRole(outcome.target.role_key)}.
          </p>
        ) : outcome?.kind === 'tied' ? (
          <p className="mt-1.5 text-sm text-white/55">
            {t('The vote split. No one was exiled.', 'Phiếu chia đôi. Không ai bị trục xuất.')}
          </p>
        ) : outcome?.kind === 'abstained' ? (
          <p className="mt-1.5 text-sm text-white/55">
            {t(
              'No one gathered enough votes to be exiled.',
              'Không ai gom đủ phiếu để bị trục xuất.',
            )}
          </p>
        ) : (
          <p className="mt-1.5 text-sm text-white/40">
            {t('The day ended without a verdict.', 'Ngày khép lại mà không có phán quyết.')}
          </p>
        )}
        {call && <HunterMoment call={call} shot={shot} byId={byId} />}
      </div>
    </article>
  )
}

function HunterMoment({
  call,
  shot,
  byId,
}: {
  call: HunterCall
  shot: HunterShot | null
  byId: Map<string, TimelineCastMember>
}) {
  const t = useT()
  const hunter = byId.get(call.hunter)
  const victim = shot?.target ? byId.get(shot.target) : null
  return (
    <div className="mt-3 rounded-xl border border-crimson/25 bg-crimson/[0.07] px-3 py-2 text-sm text-white/60">
      <span className="text-crimson/90">{hunter?.username ?? t('The Hunter', 'Thợ săn')}</span>
      {t(', the Hunter, fell', ', Thợ săn, đã gục ngã')}
      {victim ? (
        <>
          {t(' and took ', ' và mang theo ')}
          <span className="text-white/90">{victim.username}</span>
          {renderRole(victim.role_key)}
          {t(' with them.', ' cùng xuống mồ.')}
        </>
      ) : (
        <>{t(' and lowered the bow.', ' và buông cây cung xuống.')}</>
      )}
    </div>
  )
}

function DeathLine({ death }: { death: TimelineDeath }) {
  const t = useT()
  return (
    <p className="text-sm text-white/60">
      <span className="text-white/90">{death.username}</span>{' '}
      {t('was found dead', 'đã được tìm thấy chết')}
      {renderRole(death.role_key)}.
    </p>
  )
}

function renderRole(roleKey?: string) {
  const role = getRole(roleKey)
  if (!role) return null
  return (
    <>
      {' — '}
      <span style={{ color: FACTIONS[role.faction].color }}>
        {tr(role.name, role.nameVi)}
      </span>
    </>
  )
}

function CastCard({ cast, meId }: { cast: TimelineCastMember[]; meId: string | null }) {
  const t = useT()
  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <h2 className="font-display text-lg text-gold">{t('Cast & fates', 'Danh sách & số phận')}</h2>
      <ul className="mt-4 flex flex-col gap-2">
        {cast.map((member) => {
          const role = getRole(member.role_key)
          const faction = role ? FACTIONS[role.faction] : null
          const mine = member.user_id === meId
          return (
            <li
              key={member.user_id}
              className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
                mine ? 'border-gold/30 bg-gold/[0.06]' : 'border-white/8 bg-white/[0.02]'
              }`}
            >
              <span className="w-4 shrink-0 text-right font-mono text-[11px] text-white/30">
                {member.seat}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-white/85">
                  {member.username}
                  {mine && <span className="ml-1 text-[10px] text-gold/70">{t('(you)', '(bạn)')}</span>}
                  {member.is_bot && <span className={AI_BADGE}>AI</span>}
                </p>
                <p className="truncate text-[10px] tracking-[0.12em] uppercase">
                  <span style={{ color: faction?.color }}>
                    {role ? t(role.name, role.nameVi) : member.role_key}
                  </span>
                  <span className="text-white/25"> · </span>
                  <span className={member.is_alive ? 'text-emerald-300/70' : 'text-crimson/70'}>
                    {fateOf(member, t)}
                  </span>
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function VerdictCard({
  match,
  meta,
}: {
  match: MatchTimeline['match']
  meta: { label: string; labelVi: string; color: string }
}) {
  const t = useT()
  return (
    <section className="rounded-2xl border border-white/10 bg-charcoal/70 px-6 py-6 text-center backdrop-blur">
      <p className="text-[10px] tracking-[0.3em] text-white/35 uppercase">
        {t('The verdict', 'Phán quyết')}
      </p>
      <h2
        className="mt-2 font-display text-2xl tracking-[0.12em] uppercase"
        style={{ color: meta.color }}
      >
        {t(meta.label, meta.labelVi)}
      </h2>
      <p className="mt-2 text-xs text-white/35">
        {t(
          `Closed after ${match.day_number} day${match.day_number === 1 ? '' : 's'} and ${match.night_number} night${match.night_number === 1 ? '' : 's'}.`,
          `Khép lại sau ${match.day_number} ngày và ${match.night_number} đêm.`,
        )}
      </p>
      {match.is_practice && (
        <p className="mt-2 text-xs text-moonlight/70">
          {t(
            'A practice hunt — no renown was awarded and it stays out of match history.',
            'Một ván luyện tập — không được trao danh vọng và không nằm trong lịch sử ván đấu.',
          )}
        </p>
      )}
    </section>
  )
}

function deathsFromCast(cast: TimelineCastMember[], night: number): TimelineDeath[] {
  return cast
    .filter((member) => member.died_at_phase === 'night' && member.died_at_round === night)
    .map((member) => ({
      user_id: member.user_id,
      username: member.username,
      role_key: member.role_key,
    }))
}

function fateOf(member: TimelineCastMember, t: (en: string, vi: string) => string): string {
  if (member.is_alive) return t('Survived', 'Sống sót')
  switch (member.died_at_phase) {
    case 'night':
      return t(
        `Fell on night ${member.died_at_round ?? '?'}`,
        `Gục ngã trong đêm ${member.died_at_round ?? '?'}`,
      )
    case 'vote':
      return t(
        `Exiled on day ${member.died_at_round ?? '?'}`,
        `Bị trục xuất vào ngày ${member.died_at_round ?? '?'}`,
      )
    case 'hunter_shot':
      return t('Taken by the Hunter', 'Bị Thợ săn hạ')
    default:
      return t('Fell', 'Gục ngã')
  }
}

function formatDate(value: string | null): string {
  if (!value) return tr('Unknown time', 'Không rõ thời điểm')
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return tr('Unknown time', 'Không rõ thời điểm')
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}