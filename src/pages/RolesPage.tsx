import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Languages, ScrollText, X } from 'lucide-react'
import { EMBLEMS } from '../components/game/RoleCard'
import {
  CATEGORY_LABELS,
  FACTIONS,
  ROLES,
  type Faction,
  type RoleDefinition,
} from '../lib/roles'
import { CATEGORY_LABELS_VI, ROLES_VI } from '../lib/rolesVi'
import { setLang, useLang } from '../lib/lang'

const FACTION_ORDER: Faction[] = ['village', 'werewolf', 'neutral', 'independent']

const CARD_LEGEND = {
  en: [
    {
      term: 'Allegiance',
      text: 'The faction you win with — Village, Werewolf, Neutral or Independent.',
    },
    {
      term: 'Calling',
      text: "The role's craft: investigation, protection, killing, support and more.",
    },
    {
      term: 'Night call',
      text: 'When the Game Master wakes you. Lower order numbers act first.',
    },
    {
      term: 'In the deck',
      text: 'Whether the card is dealt at the start. The Mayor is elected, not dealt.',
    },
  ],
  vi: [
    {
      term: 'Phe',
      text: 'Phe bạn giành chiến thắng cùng — Làng, Ma sói, Trung lập hoặc Độc lập.',
    },
    {
      term: 'Sở trường',
      text: 'Sở trường của vai trò: điều tra, bảo vệ, sát thương, hỗ trợ và hơn thế.',
    },
    {
      term: 'Gọi đêm',
      text: 'Thời điểm Quản trò gọi bạn. Số thứ tự nhỏ hơn hành động trước.',
    },
    {
      term: 'Trong bộ bài',
      text: 'Lá bài có được chia khi bắt đầu không. Thị trưởng do bầu, không chia.',
    },
  ],
}

function RoleArt({ role, className }: { role: RoleDefinition; className?: string }) {
  const [failed, setFailed] = useState(false)
  const faction = FACTIONS[role.faction]
  const Emblem = EMBLEMS[role.key] ?? ScrollText

  if (failed) {
    return (
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{
          background: `radial-gradient(120% 90% at 50% 18%, ${faction.color}33 0%, #0a0e17 62%)`,
        }}
      >
        <Emblem
          aria-hidden
          strokeWidth={0.9}
          className="h-24 w-24"
          style={{ color: faction.color }}
        />
      </div>
    )
  }

  return (
    <img
      src={`/roles/${role.key}.jpg`}
      alt={`${role.name} card art`}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={`absolute inset-0 h-full w-full object-cover ${className ?? ''}`}
    />
  )
}

export function RolesPage() {
  const lang = useLang()
  const vi = lang === 'vi'
  const [faction, setFaction] = useState<Faction | 'all'>('all')
  const [openKey, setOpenKey] = useState<string | null>(null)

  const open = openKey ? (ROLES.find((role) => role.key === openKey) ?? null) : null
  const openVi = open ? ROLES_VI[open.key] : null
  const visible = useMemo(
    () => (faction === 'all' ? ROLES : ROLES.filter((role) => role.faction === faction)),
    [faction],
  )
  const counts = useMemo(() => {
    const map = new Map<Faction, number>()
    for (const role of ROLES) map.set(role.faction, (map.get(role.faction) ?? 0) + 1)
    return map
  }, [])

  useEffect(() => {
    if (!openKey) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenKey(null)
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [openKey])

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link to="/" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(vi ? 'en' : 'vi')}
            aria-label={vi ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            aria-pressed={vi}
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 text-sm text-white/80 transition hover:border-white/30 hover:bg-white/[0.06]"
          >
            <Languages aria-hidden className="h-4 w-4" />
            {vi ? 'English' : 'Tiếng Việt'}
          </button>
          <Link
            to="/"
            className="rounded-lg border border-white/15 bg-white/[0.03] px-4 py-2 text-sm text-white/80 transition hover:border-white/30 hover:bg-white/[0.06]"
          >
            {vi ? 'Quay lại' : 'Back'}
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-20">
        <div className="pb-8 pt-4 text-center">
          <p className="text-[11px] tracking-[0.3em] text-gold/70 uppercase">
            {vi ? 'Sách lược của làng' : 'The almanac of the village'}
          </p>
          <h1 className="mt-2 font-display text-3xl text-white sm:text-4xl">
            {vi ? 'Tổng quan vai trò' : 'Role compendium'}
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-white/50">
            {vi
              ? 'Mọi lá bài Quản trò có thể chia — và chức vụ mà làng bầu ra. Chạm vào một lá để đọc bí mật của nó.'
              : 'Every card the Game Master may deal — and the office the village elects. Tap a card to read its secrets.'}
          </p>
          <p className="mt-2 text-[11px] tracking-[0.2em] text-white/30 uppercase">
            {vi ? `${ROLES.length} lá bài · 4 phe` : `${ROLES.length} cards · 4 allegiances`}
          </p>
        </div>

        <dl className="mx-auto mb-8 grid w-full max-w-4xl grid-cols-1 gap-2 text-left sm:grid-cols-2 lg:grid-cols-4">
          {(vi ? CARD_LEGEND.vi : CARD_LEGEND.en).map((entry) => (
            <div
              key={entry.term}
              className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2"
            >
              <dt className="text-[9px] tracking-[0.2em] text-gold/70 uppercase">{entry.term}</dt>
              <dd className="mt-1 text-[11px] leading-snug text-white/55">{entry.text}</dd>
            </div>
          ))}
        </dl>

        <div
          role="group"
          aria-label={vi ? 'Lọc theo phe' : 'Filter by faction'}
          className="flex flex-wrap justify-center gap-2"
        >
          <button
            type="button"
            onClick={() => setFaction('all')}
            aria-pressed={faction === 'all'}
            className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
              faction === 'all'
                ? 'border-gold/60 bg-gold/10 text-gold'
                : 'border-white/12 text-white/55 hover:border-white/30 hover:text-white/85'
            }`}
          >
            {vi ? 'Tất cả vai trò' : 'All roles'}{' '}
            <span className="text-white/35">· {ROLES.length}</span>
          </button>
          {FACTION_ORDER.map((key) => {
            const meta = FACTIONS[key]
            const active = faction === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFaction(key)}
                aria-pressed={active}
                className="rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-white/55 transition hover:border-white/30 hover:text-white/85"
                style={{
                  borderColor: active ? `${meta.color}99` : undefined,
                  background: active ? `${meta.color}1a` : undefined,
                  color: active ? meta.color : undefined,
                }}
              >
                {vi ? meta.labelVi : meta.label}{' '}
                <span className="opacity-60">· {counts.get(key) ?? 0}</span>
              </button>
            )
          })}
        </div>

        <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visible.map((role) => {
            const meta = FACTIONS[role.faction]
            return (
              <li key={role.key}>
                <button
                  type="button"
                  onClick={() => setOpenKey(role.key)}
                  aria-haspopup="dialog"
                  className="group relative block w-full overflow-hidden rounded-2xl border bg-[#0a0e17] text-left transition duration-300 hover:-translate-y-1"
                  style={{ borderColor: `${meta.color}40` }}
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden">
                    <RoleArt
                      role={role}
                      className="transition duration-500 group-hover:scale-[1.04]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0a0e17] via-[#0a0e17]/20 to-transparent" />
                    <span
                      className="absolute top-2.5 left-2.5 rounded-full border bg-black/45 px-2 py-0.5 text-[8px] tracking-[0.2em] uppercase backdrop-blur"
                      style={{ borderColor: `${meta.color}66`, color: meta.color }}
                    >
                      {vi ? meta.labelVi : meta.label}
                    </span>
                  </div>
                  <div className="px-3 py-2.5">
                    <h2 className="font-display text-sm leading-tight text-white">
                      {vi ? role.nameVi : role.name}
                    </h2>
                    <p className="mt-0.5 text-[11px]" style={{ color: meta.color }}>
                      {vi ? role.name : role.nameVi}
                    </p>
                  </div>
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-2xl opacity-0 transition group-hover:opacity-100"
                    style={{ boxShadow: `0 0 44px -14px ${meta.color}` }}
                  />
                </button>
              </li>
            )
          })}
        </ul>
      </main>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setOpenKey(null)}
        >
          <article
            role="dialog"
            aria-modal="true"
            aria-label={`${vi ? open.nameVi : open.name} ${vi ? 'chi tiết' : 'details'}`}
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[calc(100dvh-2rem)] w-[min(26rem,100%)] flex-col overflow-hidden rounded-3xl border bg-[#0a0e17]"
            style={{
              borderColor: `${FACTIONS[open.faction].color}66`,
              boxShadow: `0 0 120px -40px ${FACTIONS[open.faction].color}, 0 30px 80px -30px rgba(0,0,0,0.9)`,
            }}
          >
            <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden">
              <RoleArt role={open} />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0a0e17] via-[#0a0e17]/25 to-transparent" />
              <div
                className="absolute inset-x-0 top-0 h-px"
                style={{
                  background: `linear-gradient(90deg, transparent, ${FACTIONS[open.faction].color}, transparent)`,
                }}
              />
              <span
                className="absolute top-3 left-3 rounded-full border bg-black/45 px-2.5 py-0.5 text-[9px] tracking-[0.22em] uppercase backdrop-blur"
                style={{
                  borderColor: `${FACTIONS[open.faction].color}66`,
                  color: FACTIONS[open.faction].color,
                }}
              >
                {vi ? FACTIONS[open.faction].labelVi : FACTIONS[open.faction].label}
              </span>
              <button
                type="button"
                onClick={() => setOpenKey(null)}
                aria-label={vi ? 'Đóng' : 'Close'}
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/70 backdrop-blur transition hover:border-white/35 hover:text-white"
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
              <div className="absolute inset-x-0 bottom-0 p-4 pt-16">
                <h2 className="font-display text-[1.7rem] leading-tight text-white">
                  {vi ? open.nameVi : open.name}
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: FACTIONS[open.faction].color }}>
                  {vi ? open.name : open.nameVi}
                </p>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <p className="text-xs leading-relaxed text-white/70">
                {vi ? (openVi?.description ?? open.description) : open.description}
              </p>

              <dl className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                  <dt className="text-[9px] tracking-[0.2em] text-white/35 uppercase">
                    {vi ? 'Sở trường' : 'Calling'}
                  </dt>
                  <dd className="mt-0.5 text-[11px] text-white/80">
                    {(vi ? CATEGORY_LABELS_VI : CATEGORY_LABELS)[open.category]}
                  </dd>
                  <p className="mt-1 text-[9px] leading-snug text-white/40">
                    {vi ? 'Sở trường và thế mạnh của vai trò.' : 'The role’s craft and strengths.'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                  <dt className="text-[9px] tracking-[0.2em] text-white/35 uppercase">
                    {vi ? 'Gọi đêm' : 'Night call'}
                  </dt>
                  <dd className="mt-0.5 text-[11px] text-white/80">
                    {open.nightPriority > 0
                      ? vi
                        ? `Thứ tự #${open.nightPriority}`
                        : `Order #${open.nightPriority}`
                      : vi
                        ? 'Chỉ ban ngày'
                        : 'Daylight only'}
                  </dd>
                  <p className="mt-1 text-[9px] leading-snug text-white/40">
                    {open.nightPriority > 0
                      ? vi
                        ? 'Quản trò gọi bạn trước các vai trò có số cao hơn.'
                        : 'The GM wakes you before higher-numbered roles.'
                      : vi
                        ? 'Chỉ hành động ban ngày, không ban đêm.'
                        : 'Acts during the day, not at night.'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                  <dt className="text-[9px] tracking-[0.2em] text-white/35 uppercase">
                    {vi ? 'Trong bộ bài' : 'In the deck'}
                  </dt>
                  <dd className="mt-0.5 text-[11px] text-white/80">
                    {open.deckEligible
                      ? open.unique
                        ? vi
                          ? 'Lá duy nhất'
                          : 'A unique card'
                        : vi
                          ? 'Nhiều bản sao'
                          : 'Multiple copies'
                      : vi
                        ? 'Không chia — bầu cử'
                        : 'Not dealt — elected'}
                  </dd>
                  <p className="mt-1 text-[9px] leading-snug text-white/40">
                    {open.deckEligible
                      ? open.unique
                        ? vi
                          ? 'Chỉ có một bản duy nhất trong bộ.'
                          : 'Only one copy exists in the deck.'
                        : vi
                          ? 'Được xáo nhiều bản vào bộ.'
                          : 'Shuffled into the deck in multiple copies.'
                      : vi
                        ? 'Thắng bằng bỏ phiếu của làng, không được chia.'
                        : 'Won by a village vote, never dealt.'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                  <dt className="text-[9px] tracking-[0.2em] text-white/35 uppercase">
                    {vi ? 'Phe' : 'Allegiance'}
                  </dt>
                  <dd className="mt-0.5 text-[11px]" style={{ color: FACTIONS[open.faction].color }}>
                    {vi ? FACTIONS[open.faction].labelVi : FACTIONS[open.faction].label}
                  </dd>
                  <p className="mt-1 text-[9px] leading-snug text-white/40">
                    {vi ? 'Phe bạn chiến thắng cùng.' : 'The side you win with.'}
                  </p>
                </div>
              </dl>

              <h3 className="mt-3 text-[9px] tracking-[0.22em] text-white/35 uppercase">
                {vi ? 'Kỹ năng' : 'Abilities'}
              </h3>
              <ul className="mt-1.5 flex flex-col gap-1">
                {(vi && openVi ? openVi.abilities : open.abilities).map((ability) => (
                  <li key={ability} className="flex gap-1.5 text-[11px] leading-snug text-white/75">
                    <span aria-hidden style={{ color: FACTIONS[open.faction].color }}>
                      ◆
                    </span>
                    {ability}
                  </li>
                ))}
              </ul>

              <h3 className="mt-3 text-[9px] tracking-[0.22em] text-white/35 uppercase">
                {vi ? 'Điều kiện thắng' : 'Victory'}
              </h3>
              <p className="mt-1 text-[11px] leading-snug text-white/70">
                {vi ? (openVi?.winCondition ?? open.winCondition) : open.winCondition}
              </p>

              {open.seesPack && (
                <div className="mt-3 rounded-xl border border-crimson/30 bg-crimson/10 px-3 py-2">
                  <h3 className="text-[9px] tracking-[0.22em] text-crimson uppercase">
                    {vi ? 'Thấy bầy sói' : 'Pack sight'}
                  </h3>
                  <p className="mt-1 text-[11px] text-white/70">
                    {vi
                      ? 'Nhìn thấy danh sách ma sói vào ban đêm.'
                      : 'Sees the werewolf roster at night.'}
                  </p>
                </div>
              )}
            </div>

            <footer className="border-t border-white/10 bg-black/30 px-3 py-2.5">
              <button
                type="button"
                onClick={() => setOpenKey(null)}
                className="w-full rounded-lg border border-white/15 px-3.5 py-2 text-[11px] text-white/70 transition hover:border-white/35 hover:text-white"
              >
                {vi ? 'Đóng tổng quan' : 'Close the compendium'}
              </button>
            </footer>
          </article>
        </div>
      )}
    </div>
  )
}
