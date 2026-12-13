import { useState } from 'react'
import {
  Axe,
  Binoculars,
  Biohazard,
  Crosshair,
  Crown,
  Drama,
  Eye,
  EyeOff,
  FlaskConical,
  Footprints,
  Gavel,
  Ghost,
  Heart,
  HeartPulse,
  KeyRound,
  Leaf,
  Moon,
  MoonStar,
  PawPrint,
  Scale,
  ScrollText,
  Search,
  Shield,
  ShieldCheck,
  Skull,
  Sparkles,
  Telescope,
  UserRound,
  Users,
  Wand2,
  Webhook,
  type LucideIcon,
} from 'lucide-react'
import { FACTIONS, type RoleDefinition } from '../../lib/roles'
import type { GameState } from '../../lib/games'

export const EMBLEMS: Record<string, LucideIcon> = {
  villager: UserRound,
  seer: Eye,
  guardian: Shield,
  alchemist: FlaskConical,
  hunter: Crosshair,
  medium: Ghost,
  investigator: Search,
  mayor: Crown,
  bodyguard: ShieldCheck,
  tracker: Footprints,
  oracle: Sparkles,
  detective: Binoculars,
  herbalist: Leaf,
  trapper: Webhook,
  watcher: Telescope,
  judge: Scale,
  werewolf: PawPrint,
  alpha_wolf: MoonStar,
  shadow_wolf: EyeOff,
  corrupted_wolf: Skull,
  black_wolf: Moon,
  wolf_shaman: Wand2,
  wolf_assassin: Axe,
  jester: Drama,
  survivor: HeartPulse,
  cupid: Heart,
  thief: KeyRound,
  plague_bringer: Biohazard,
  doppelganger: Users,
  white_wolf: Moon,
  assassin: Axe,
  dictator: Gavel,
  cult_leader: Users,
  executioner: Skull,
}

export function RoleCard({
  role,
  confirmed,
  inReveal,
  confirming,
  onConfirm,
  onClose,
  pack,
  practice = false,
}: {
  role: RoleDefinition
  confirmed: boolean
  inReveal: boolean
  confirming: boolean
  onConfirm: () => void
  onClose: () => void
  pack: GameState['pack']
  practice?: boolean
}) {
  const faction = FACTIONS[role.faction]
  const Emblem = EMBLEMS[role.key] ?? ScrollText
  const [artFailed, setArtFailed] = useState(false)
  const mates = pack ?? []

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={inReveal ? undefined : onClose}
    >
      <article
        data-testid="role-card"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[calc(100dvh-2rem)] w-[min(23rem,100%)] flex-col overflow-hidden rounded-3xl border bg-[#0a0e17]"
        style={{
          borderColor: `${faction.color}66`,
          boxShadow: `0 0 120px -40px ${faction.color}, 0 30px 80px -30px rgba(0,0,0,0.9)`,
        }}
      >
        <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden">
          {artFailed ? (
            <div
              className="absolute inset-0 flex items-center justify-center"
              style={{
                background: `radial-gradient(120% 90% at 50% 18%, ${faction.color}33 0%, #0a0e17 62%)`,
              }}
            >
              <span
                aria-hidden
                className="absolute h-64 w-64 rounded-full border opacity-25"
                style={{ borderColor: faction.color }}
              />
              <span
                aria-hidden
                className="absolute h-44 w-44 rotate-45 border opacity-20"
                style={{ borderColor: faction.color }}
              />
              <Emblem
                aria-hidden
                strokeWidth={0.9}
                className="relative h-28 w-28 drop-shadow-[0_0_25px_rgba(255,255,255,0.15)]"
                style={{ color: faction.color }}
              />
            </div>
          ) : (
            <img
              src={`/roles/${role.key}.jpg`}
              alt={`${role.name} card art`}
              loading="lazy"
              draggable={false}
              onError={() => setArtFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a0e17] via-[#0a0e17]/25 to-transparent" />
          <div
            className="absolute inset-x-0 top-0 h-px"
            style={{ background: `linear-gradient(90deg, transparent, ${faction.color}, transparent)` }}
          />
          <span
            className="absolute top-3 left-3 rounded-full border bg-black/45 px-2.5 py-0.5 text-[9px] tracking-[0.22em] uppercase backdrop-blur"
            style={{ borderColor: `${faction.color}66`, color: faction.color }}
          >
            {faction.label}
          </span>
          <div className="absolute inset-x-0 bottom-0 p-4 pt-16">
            <h2 className="font-display text-[1.7rem] leading-tight text-white">{role.name}</h2>
            <p className="mt-0.5 text-xs" style={{ color: faction.color }}>
              {role.nameVi}
              {practice && <span className="text-moonlight/70"> · practice</span>}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <p className="text-xs leading-relaxed text-white/70">{role.description}</p>

          <h3 className="mt-3 text-[9px] tracking-[0.22em] text-white/35 uppercase">Abilities</h3>
          <ul className="mt-1.5 flex flex-col gap-1">
            {role.abilities.map((ability) => (
              <li key={ability} className="flex gap-1.5 text-[11px] leading-snug text-white/75">
                <span aria-hidden style={{ color: faction.color }}>
                  ◆
                </span>
                {ability}
              </li>
            ))}
          </ul>

          <h3 className="mt-3 text-[9px] tracking-[0.22em] text-white/35 uppercase">Victory</h3>
          <p className="mt-1 text-[11px] leading-snug text-white/70">{role.winCondition}</p>

          {mates.length > 0 && (
            <div className="mt-3 rounded-xl border border-crimson/30 bg-crimson/10 px-3 py-2">
              <h3 className="text-[9px] tracking-[0.22em] text-crimson uppercase">The pack</h3>
              <p className="mt-1 text-[11px] text-white/70">
                {mates.map((member) => (member.is_bot ? `${member.username} (AI)` : member.username)).join(', ')}
              </p>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-white/10 bg-black/30 px-3 py-2.5">
          {inReveal ? (
            <>
              <p className="text-[10px] leading-tight text-white/40">
                {confirmed ? 'Sealed. Waiting for the others…' : 'Read carefully. The night begins once all confirm.'}
              </p>
              <button
                type="button"
                onClick={onConfirm}
                disabled={confirming || confirmed}
                className="shrink-0 rounded-lg bg-gold px-3.5 py-2 text-[11px] font-medium text-midnight transition hover:brightness-110 disabled:opacity-50"
              >
                {confirmed ? 'Confirmed' : confirming ? 'Sealing…' : 'I have seen my role'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg border border-white/15 px-3.5 py-2 text-[11px] text-white/70 transition hover:border-white/35 hover:text-white"
            >
              Back to the village
            </button>
          )}
        </footer>
      </article>
    </div>
  )
}
