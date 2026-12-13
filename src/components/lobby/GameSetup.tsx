import { useEffect, useState } from 'react'
import { Button } from '../ui/Button'
import { defaultRoleDeck } from '../../lib/games'
import { FACTIONS, ROLES, getRole, type Faction } from '../../lib/roles'
import type { DeckMode, Room } from '../../lib/rooms'

export type RoomSetup = {
  deckMode: DeckMode
  customDeck: string[]
  settings: { revealOnDeath: boolean; allowAbstain: boolean }
}

const FACTION_ORDER: Faction[] = ['village', 'werewolf', 'neutral', 'independent']

function toCounts(keys: string[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1
  return counts
}

function fromCounts(counts: Record<string, number>): string[] {
  const deck: string[] = []
  for (const role of ROLES) {
    const n = counts[role.key] ?? 0
    for (let i = 0; i < n; i += 1) deck.push(role.key)
  }
  return deck
}

export function deckStats(deck: string[], playerCount: number) {
  const wolves = deck.filter((key) => getRole(key)?.faction === 'werewolf').length
  return {
    size: deck.length,
    wolves,
    sizeOk: deck.length === playerCount,
    wolvesOk: wolves >= 1 && wolves * 2 < playerCount,
  }
}

function deckGroups(deck: string[]) {
  const counts = toCounts(deck)
  return Object.keys(counts).map((key) => ({
    key,
    name: getRole(key)?.name ?? key,
    color: getRole(key) ? FACTIONS[getRole(key)!.faction].color : '#ffffff',
    n: counts[key],
  }))
}

export function GameSetup({
  room,
  playerCount,
  isHost,
  busy,
  onSave,
  onDirtyChange,
}: {
  room: Room
  playerCount: number
  isHost: boolean
  busy: string | null
  onSave: (setup: RoomSetup) => Promise<boolean>
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [deckMode, setDeckMode] = useState<DeckMode>(room.deck_mode)
  const [counts, setCounts] = useState(() => toCounts(room.custom_deck ?? []))
  const [revealOnDeath, setRevealOnDeath] = useState(room.settings.reveal_on_death ?? true)
  const [allowAbstain, setAllowAbstain] = useState(room.settings.allow_abstain ?? true)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const savedSignature = JSON.stringify([room.deck_mode, room.custom_deck ?? [], room.settings])

  useEffect(() => {
    if (dirty) return
    setDeckMode(room.deck_mode)
    setCounts(toCounts(room.custom_deck ?? []))
    setRevealOnDeath(room.settings.reveal_on_death ?? true)
    setAllowAbstain(room.settings.allow_abstain ?? true)
  }, [savedSignature, dirty, room])

  const autoDeck = defaultRoleDeck(playerCount)
  const customDeck = fromCounts(counts)
  const shownDeck = deckMode === 'custom' ? customDeck : autoDeck
  const stats = deckStats(shownDeck, playerCount)
  const groups = deckGroups(shownDeck)

  function change(key: string, delta: number) {
    const role = getRole(key)
    if (!role) return
    setCounts((prev) => {
      const current = prev[key] ?? 0
      const next = Math.max(0, current + delta)
      if (role.unique && next > 1) return prev
      if (delta > 0 && fromCounts(prev).length + 1 > 24) return prev
      const copy = { ...prev }
      if (next === 0) delete copy[key]
      else copy[key] = next
      return copy
    })
    setDirty(true)
  }

  const readOnly = (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <h2 className="font-display text-lg text-gold">Match setup</h2>
      <p className="mt-2 text-xs text-white/45">
        {room.deck_mode === 'auto'
          ? 'Auto deck — the Game Master balances the roles for this table.'
          : 'Custom deck — composed by the host.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {groups.length === 0 ? (
          <span className="text-xs text-white/30">The deck is still empty.</span>
        ) : (
          groups.map((g) => (
            <span
              key={g.key}
              className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px]"
              style={{ color: g.color }}
            >
              {g.name}
              {g.n > 1 ? ` ×${g.n}` : ''}
            </span>
          ))
        )}
      </div>
      <ul className="mt-4 flex flex-col gap-1 text-[11px] text-white/45">
        <li>Roles of the dead: {room.settings.reveal_on_death === false ? 'kept secret' : 'revealed'}</li>
        <li>Abstaining in votes: {room.settings.allow_abstain === false ? 'forbidden' : 'allowed'}</li>
      </ul>
    </section>
  )

  if (!isHost) return readOnly

  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg text-gold">Match setup</h2>
        {dirty && <span className="text-[10px] tracking-wide text-gold/70 uppercase">unsaved</span>}
      </div>

      <div className="mt-3 flex rounded-lg border border-white/10 bg-white/[0.02] p-0.5">
        {(['auto', 'custom'] as DeckMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              setDeckMode(mode)
              setDirty(true)
            }}
            className={`flex-1 rounded-md px-2 py-1.5 text-[11px] transition ${
              deckMode === mode ? 'bg-gold/15 text-gold' : 'text-white/45 hover:text-white/80'
            }`}
          >
            {mode === 'auto' ? 'Auto deck' : 'Custom deck'}
          </button>
        ))}
      </div>

      {deckMode === 'auto' ? (
        <>
          <p className="mt-3 text-[11px] leading-relaxed text-white/40">
            Balanced automatically: wolves scale with the table, unique roles unlock at set sizes, and
            the rest are Villagers.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {groups.map((g) => (
              <span
                key={g.key}
                className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px]"
                style={{ color: g.color }}
              >
                {g.name}
                {g.n > 1 ? ` ×${g.n}` : ''}
              </span>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between text-[11px]">
            <span className={stats.sizeOk ? 'text-emerald-300/90' : 'text-crimson'}>
              deck {stats.size} / {playerCount} seats
            </span>
            <span className={stats.wolvesOk ? 'text-white/40' : 'text-crimson'}>
              {stats.wolves} {stats.wolves === 1 ? 'wolf' : 'wolves'}
            </span>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCounts(toCounts(autoDeck))
                setDirty(true)
              }}
              className="text-[11px] text-gold/80 transition hover:text-gold"
            >
              Load auto deck
            </button>
            <button
              type="button"
              onClick={() => {
                setCounts({})
                setDirty(true)
              }}
              className="text-[11px] text-white/35 transition hover:text-white/70"
            >
              Clear
            </button>
          </div>

          <div className="mt-3 flex max-h-72 flex-col gap-3 overflow-y-auto pr-1">
            {FACTION_ORDER.map((faction) => (
              <div key={faction}>
                <p
                  className="mb-1.5 text-[10px] font-medium tracking-[0.18em] uppercase"
                  style={{ color: FACTIONS[faction].color }}
                >
                  {FACTIONS[faction].label}
                </p>
                <div className="grid gap-1">
                  {ROLES.filter((r) => r.faction === faction).map((role) => {
                    const n = counts[role.key] ?? 0
                    return (
                      <div
                        key={role.key}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 transition ${
                          n > 0
                            ? 'border-gold/35 bg-gold/[0.06]'
                            : 'border-white/8 bg-white/[0.02]'
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate text-[11px] text-white/75">
                          {role.name}
                        </span>
                        {n > 0 && <span className="text-[10px] text-gold">×{n}</span>}
                        <button
                          type="button"
                          aria-label={`Remove ${role.name}`}
                          onClick={() => change(role.key, -1)}
                          disabled={n === 0}
                          className="h-5 w-5 rounded border border-white/10 text-[11px] text-white/50 transition hover:border-white/30 hover:text-white disabled:opacity-25"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          aria-label={`Add ${role.name}`}
                          onClick={() => change(role.key, 1)}
                          disabled={role.unique ? n >= 1 : stats.size >= 24}
                          className="h-5 w-5 rounded border border-white/10 text-[11px] text-white/50 transition hover:border-white/30 hover:text-white disabled:opacity-25"
                        >
                          +
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {!stats.sizeOk && (
            <p className="mt-2 text-[10px] text-crimson/90">
              The deck must hold exactly {playerCount} roles before the match can start.
            </p>
          )}
          {stats.sizeOk && !stats.wolvesOk && (
            <p className="mt-2 text-[10px] text-crimson/90">
              Wolves must number at least 1 and fewer than half the table.
            </p>
          )}
        </>
      )}

      <div className="mt-4 flex flex-col gap-2 border-t border-white/8 pt-3">
        <label className="flex items-start gap-2 text-[11px] text-white/55">
          <input
            type="checkbox"
            checked={revealOnDeath}
            onChange={(e) => {
              setRevealOnDeath(e.target.checked)
              setDirty(true)
            }}
            className="mt-0.5 accent-gold"
          />
          <span>
            Reveal roles of the dead
            <span className="block text-[10px] text-white/30">
              Off keeps death roles secret until the final cast reveal.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-[11px] text-white/55">
          <input
            type="checkbox"
            checked={allowAbstain}
            onChange={(e) => {
              setAllowAbstain(e.target.checked)
              setDirty(true)
            }}
            className="mt-0.5 accent-gold"
          />
          <span>
            Allow abstaining in day votes
            <span className="block text-[10px] text-white/30">
              Off forces every living player to name a target.
            </span>
          </span>
        </label>
      </div>

      <Button
        variant="ghost"
        className="mt-3 w-full"
        loading={busy === 'setup'}
        onClick={() => {
          void (async () => {
            const ok = await onSave({
              deckMode,
              customDeck: deckMode === 'custom' ? customDeck : [],
              settings: { revealOnDeath, allowAbstain },
            })
            if (ok) setDirty(false)
          })()
        }}
      >
        Save setup
      </Button>
    </section>
  )
}
