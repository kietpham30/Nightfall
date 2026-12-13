# NIGHTFALL

Multiplayer social deduction game (Werewolf-style) with an automated game master.

## Stack

- React 19 + TypeScript + Vite 8
- Tailwind CSS v4 (`@tailwindcss/vite`)
- Zustand, Framer Motion, React Router
- Three.js + React Three Fiber + drei + `@react-three/postprocessing` (3D village, lazy-loaded)
- Supabase (PostgreSQL, Auth, Realtime) — project ref `utafzpoesipnafscuvne` (Seoul)

## Local setup

```bash
npm install
cp .env.example .env   # then fill in values from Supabase Dashboard → Project Settings → API
npm run dev
```

`npm run build` type-checks and produces a production bundle.

## Environment variables

| Variable | Where to find it |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Publishable key (safe for the browser, enforced by RLS) |

`.env` is gitignored. Never put the service/secret key in `VITE_*` variables.

## Database

Migrations live in `supabase/migrations/` and are applied in filename order:

1. `20261213000000_init_profiles.sql` — `profiles` table, auto-create profile on signup, `updated_at` trigger, RLS policies.
2. `20261213000100_username_available.sql` — `is_username_available(text)` RPC for the signup form.
3. `20261213000200_rooms.sql` — rooms, membership, lobby RPCs, realtime.
4. `20261213000300_games.sql` — role registry mirror, game sessions/players/events, deterministic Game Master RPCs.
5. `20261213000400_night.sql` — night actions, deterministic resolver, private reports, hunter phase, day transition.
6. `20261213000500_day.sql` — secret day ballots, executions, hunter-after-vote, win conditions, end-of-match role reveal.
7. `20261213000600_setup.sql` — host-configurable role decks, table rules, start-time deck validation.
8. `20261213000700_social.sql` — friendships, player search, and game chat (`table` + `pack`) with realtime.
9. `20261213000800_progress.sql` — server-awarded XP/levels, match records, cosmetic sigils, leaderboard; profile writes locked down.
10. `20261213000900_ambience_history.sql` — room ambience maps, match end timestamps, per-player match history.
11. `20261213001000_practice.sql` — AI practice tables: bot seats and practice sessions, `start_practice` / `practice_step` / `abandon_practice`, bot-aware Game Master resolvers; practice is excluded from renown and history.
12. `20261213001100_timeline.sql` — `get_match_timeline(game)` post-match chronicle RPC for participants of ended matches: match header, caller fate, full cast with death metadata, ordered events, every night action, every secret ballot.
13. `20261213001200_career_stats.sql` — `get_career_stats()` career dossier RPC: totals, win/survival rates, renown, current streak, per-role and per-faction breakdowns, ten most recent hunts.

Applied to the remote project on 2026-12-13. To re-apply locally with the Supabase CLI, run `supabase migration up` (requires Docker); without Docker, run the SQL files in the Dashboard SQL Editor.

## Rooms & lobby (Phase 2)

- Tables: `rooms`, `room_secrets` (password hashes, unreachable by clients), `room_members`.
- All writes go through `SECURITY DEFINER` RPCs: `create_room`, `join_room`, `set_ready`, `leave_room`, `kick_member`, `set_room_lock`, `close_room`. Direct INSERT/UPDATE/DELETE on rooms is revoked.
- Reads: `list_public_rooms()` (public lobby browser), `get_room_by_code()` (invite links), plus RLS-scoped selects for rooms/members.
- Realtime: `rooms` and `room_members` are in the `supabase_realtime` publication; lobby pages subscribe to filtered Postgres changes and refetch through RLS.
- Host duties: lock/unlock, kick members, close room. If the host leaves, ownership transfers to the earliest remaining member (or the room closes).
- UI: `/rooms` (browse, join by code, create) and `/rooms/:code` (live lobby).

## Match engine (Phase 3)

- **Role registry:** all 34 roles live in `src/lib/roles.ts` (faction, category, night priority, abilities, win condition, pack visibility). The server keeps the metadata it needs in `public.roles`; long-form text stays in one place.
- **Secret assignment:** `start_game(room_id)` is host-only, requires ≥4 joined players all marked ready, and deals roles server-side. Seats and roles are shuffled with the database RNG, so the client never sees another player's role. `game_players` RLS grants each player their own row only — not even the host can read the deck.
- **Default deck:** wolves = clamp(round(players/4), 1, 5); Seer at 5+, Guardian 6+, Hunter 7+, Alchemist 8+, Mayor 10+, Jester 10+, Medium 12+; remaining seats are Villagers. Hosts can override this with a custom deck (Phase 6).
- **State machine:** `game_sessions` tracks `status` (`role_reveal → active → ended`) and `phase` (`role_reveal`, `night`, `day`, `ended`). `confirm_role(game_id)` seals each player's role; when every living player confirms, the engine moves to Night 1 and logs a `night_fell` event.
- **Player-scoped state:** `get_game_state(room_code)` returns the public roster plus the caller's own role, and the pack roster only for roles that see it (`werewolf` faction or `sees_pack`). Realtime subscribes to `game_sessions` (participant RLS) so reveal counters and phase changes propagate without reloading.
- **UI:** the lobby's **Start match** button calls the engine; every player is routed to `/game/:code` where they see their secret role card, confirm it, and watch the phase flip to night.

## Night phase (Phase 4)

- **Actions:** `submit_night_action(game, action, target)` accepts `kill`, `override`, `silent_kill`, `inspect`, `protect`, `heal`, `poison`, `curse`, `skip`. The server validates phase, caller, role, target liveness/faction, self-targeting, guardian repeats, and the alchemist's one-potion-per-night rule. Actions live in `game_actions`, which has no client grants at all.
- **Deterministic resolution:** `resolve_night` runs on the last required decision and resolves in priority order — protection → investigation → wolf votes (plurality, seat order breaks ties; alpha override wins) → potions → curse. Wards and the healing draught stop pack bites and silent kills but not poison; the shadow wolf reports as `Village`; a curse voids the victim's next action; every participant gets a private `game_reports` row (RLS: own rows only).
- **Phase flow:** deaths open a `hunter` phase when the Hunter falls (one final shot via `submit_hunter_shot`), otherwise the session advances to day with `last_night_summary` (deaths with revealed roles, saved players). Until day voting ships, the host bridges day → next night with `begin_next_night`.
- **State:** `get_game_state` now also returns the caller's consumable flags, guardian last target and curse status, the pack roster for pack-seeing roles, night progress, private reports, the last summary, and `pending_hunter`.
- **UI:** the game page shows the live night banner and progress, a role-specific night panel (target pickers, abstain, pack co-vision), the Hunter's last-breath panel, a dawn banner with deaths or "death was turned aside", and a private whispers/reports feed. Everything refreshes through realtime session updates.

## Day vote & win conditions (Phase 5)

- **Secret ballots:** every living player casts `submit_day_vote(game, target)`; `target = null` abstains, and repeating the call replaces that player's ballot. Votes live in `game_votes`, which has no client grants — `get_game_state` exposes only the ballot count, the required count, and the caller's own vote.
- **Deterministic tally:** `resolve_day` runs when the last living player has voted. Plurality wins; an exact tie exiles nobody. The exiled player's role is revealed to the table, the Hunter gets the same parting shot (aimed straight into the next night), and the day summary records the verdict.
- **Win conditions:** evaluated in `check_game_end` after every death event — wolves win at parity, the village wins when no wolves or independents remain, lone independents/neutrals can claim a survivor ending, and a voted-out Jester wins instantly. Ended matches flip `status`/`phase` to `ended` and record `winner_faction`.
- **Automatic flow:** day resolution starts the next night server-side (no host button), and a day-opened trigger seeds ballot counts and evaluates endings before any vote. `begin_next_night` is gone; everything now moves on its own.
- **End screen:** `get_game_state` reveals every seat's role once the match ends. The UI adds the day ballot panel, a dusk verdict banner in the following night, and a game-over screen with the winning faction and the full cast reveal.

## Match setup (Phase 6)

- **Host deck:** `rooms` now carries `deck_mode` (`auto` | `custom`), `custom_deck text[]`, and `settings jsonb`. Only the host can write them through `update_room_settings`, and only while the room is still a lobby.
- **Validation:** every role must exist in the registry, be deck-eligible, and unique roles may not repeat; a deck holds at most 24 entries. Auto mode keeps the balanced default deck.
- **Start-time checks:** `start_game` re-validates the deck against the seated count (exact size), requires at least one werewolf, and rejects a deck where wolves would already reach parity (`wolves × 2 ≥ players`). The resolved deck and rules are frozen into `game_sessions.settings` for the match.
- **Table rules:** `reveal_on_death` (off keeps the dead's roles out of night/day summaries — the final cast reveal still happens) and `allow_abstain` (off makes `submit_day_vote` reject `null` targets). `get_game_state` exposes the frozen settings and masks summary roles when required.
- **UI:** the lobby's **Match setup** panel offers Auto/Custom modes, a faction-grouped role builder with counters, "Load auto deck", rule toggles, and a save action. Non-hosts see a read-only summary; **Start match** stays disabled while the deck is invalid or the setup has unsaved edits.

## Friends & chat (Phase 7)

- **Friendships:** one row per pair (`pending` or `accepted`) with a unique least/greatest index. All writes go through `SECURITY DEFINER` RPCs — `send_friend_request`, `respond_friend_request`, `cancel_friend_request`, `remove_friend` — and clients can only select rows they belong to. Sending a request to someone who already asked you accepts it automatically; direct table writes are revoked.
- **Discovery:** `search_players(query)` matches usernames (2+ characters, max 10 results) and annotates each hit with the caller's relation: `none`, `outgoing`, `incoming`, or `friend`. `list_friends()` and `list_friend_requests()` back the friends page.
- **Game chat:** `game_messages` stores both channels. `table` is readable by every participant and writable by living players during the day; `pack` is readable by the werewolf faction and `sees_pack` roles and writable only by living wolves at night. RLS enforces reads through `can_read_game_chat`; writes go through `send_game_message`, which validates the body (1–500 chars), phase, liveness, and a one-message-per-second flood limit.
- **Realtime:** `friendships` and `game_messages` are in the `supabase_realtime` publication; the friends page refreshes lists and active search results on changes, and the game chat appends inserts for the active channel.
- **UI:** `/friends` (search, add/accept, incoming/sent requests, friends list, remove) is linked from the menu, and the game page renders the chat panel with Table/Pack tabs, per-phase hints, and the composer.

## Progression & sigils (Phase 8)

- **Match rewards:** when `check_game_end` declares a winner, `award_game_progress` grants each seat 40 XP for finishing, +20 for surviving, and +60 when their role's faction won. The award is claimed once per match via `game_sessions.progress_awarded`, so retries and duplicate end checks never stack XP.
- **Levels:** `level_for_xp` mirrors the client curve — cumulative XP for level L is `50 × L × (L − 1)`. Levels are recomputed server-side on every award; `games_played` and `games_won` track each player's record.
- **Locked profiles:** direct INSERT/UPDATE/DELETE on `profiles` is revoked from clients, so XP and level cannot be forged. `set_avatar` validates the six cosmetic sigils (`moon`, `gold`, `ember`, `frost`, `moss`, `rose`) and writes only the caller's own row.
- **Leaderboard:** `get_leaderboard()` returns the top 10 by XP (ties broken by wins, then username) with avatar, level, and record. The friends and search RPCs now return the selected sigil instead of the unused `avatar_url`.
- **UI:** `/menu` shows level, XP, win record, a live XP bar to the next level, a sigil picker, the leaderboard (with your row highlighted), and the XP rules. Sigils also color player discs in the lobby roster and friends list.

## Ambience & match history (Phase 9)

- **Maps:** every room carries a cosmetic `map` (`moonlit_village`, `black_forest`, `frozen_hamlet`, `blood_marsh`). `update_room_map(room)` is host-only and lobby-only (`not_host`, `settings_locked`), with an allowlist check. `get_room_by_code` and `list_public_rooms` return the map alongside the room; rooms cannot change it once a match starts.
- **Ambience scene:** `Ambience` is a decorative, CSS-only backdrop (gradient sky, moon glow, drifting fog) driven by the shared `src/lib/maps.ts` presets. It powers the lobby preview, the host's preset picker, and the in-game background; reduced-motion users get a static scene.
- **End timestamps:** `check_game_end` now stamps `game_sessions.ended_at` when it declares a winner, and `get_match_history` falls back to `updated_at` for older rows.
- **Match history:** `get_match_history(limit)` (1–50, default 20) returns only the caller's ended matches — room name/code, map, winning faction, their role, survival, win/loss, XP earned, day/night counters, and end time — newest first. The SECURITY DEFINER RPC filters by `auth.uid()` and is unavailable to anonymous callers.
- **UI:** the lobby shows the current ambience with a host-only preset picker, public room cards label their map, and `/history` lists every finished hunt with the verdict, role/faction color, map, and XP; it is linked from the menu.

## AI practice rounds (Phase 10)

- **Bot seats:** `game_players` gains `is_bot` and `bot_name`; bot seats use synthetic UUIDs with no auth user (the user FK is dropped), so a table can be fully populated server-side. `game_sessions.is_practice` marks the match, and the client still never writes any game table directly.
- **Starting a table:** `start_practice(players, map?)` accepts 4–10 souls, picks or validates an ambience map, and replaces the caller's previous practice room. It builds a private, locked, in-game room named `Practice · <username>`, deals the balanced auto deck, seats the human first, and inserts bot seats already role-confirmed. Only the human is a room member.
- **Bot turn engine:** `practice_step(game)` is called by the seated human while a practice match is open. It acts only for bot seats and never for the caller: the pack coordinates one hunt, the seer inspects, the guardian wards (never the same target twice), the alchemist drinks its draught then its poison, other roles skip, wolves vote together at day while the rest vote randomly, and a bot Hunter fires its parting shot. The existing deterministic resolvers still tally and resolve everything server-side.
- **Cleanup & rewards:** `abandon_practice(game)` lets the host discard the table (the room cascades away). Practice matches grant no XP and never touch `games_played`/`games_won`, and `get_match_history` filters them out.
- **Bot names everywhere:** the hunter shot, night reports, day summaries, roster, pack view, and end-of-match reveal all fall back to `bot_name` via a left join on profiles.
- **UI:** the menu offers a **The hunting grounds** panel (5–8 souls) that opens a practice table; the game page shows an **AI practice** badge, AI chips on bot seats, steps the bots automatically each phase, and offers **Leave practice**, which discards the table. The game-over screen notes that no renown was awarded.

## Match timeline (Phase 11)

- **One sealed projection:** `get_match_timeline(game)` is a `SECURITY DEFINER` RPC available to authenticated participants only. It refuses outsiders (`not_a_player`), unknown matches (`game_not_found`), and any match that has not ended (`match_not_ended`) — night calls and secret ballots stay sealed while a hunt runs.
- **Revealed after the verdict:** the payload returns the match header (room, code, map, winner, counters, rules, end time), the caller's role/survival/win flag, the full cast with bot names and `died_at_phase` / `died_at_round`, every `game_events` row in engine order, every resolved night action, and every day ballot. Direct reads of `game_actions` and `game_votes` remain revoked, so this RPC is the only path to the sealed records.
- **Night-by-night chronicle:** `/history/:gameId` rebuilds the story client-side — an opening card, Night blocks with each actor's call (roles revealed, AI chips on bot seats), dawn deaths, and the Hunter's parting shot, then Day blocks with the ballot grid, tallied counts, the exile verdict, and abstentions or ties when they happened — closing with the verdict card and a cast & fates list.
- **Fallbacks:** death chapters use `night_resolved` payloads and fall back to `game_players` death metadata; a Hunter who "lowered the bow" is shown when no `hunter_shot` event exists. Practice matches can also be chronicled by their owner once they have ended, even though they stay out of the history ledger.
- **UI:** every row in `/history` links to its chronicle with a **Timeline →** hint, and timeline errors map to friendly copy (for example, a running hunt shows "This hunt is still unfolding…").

## Career dossier (Phase 12)

- **One aggregate read:** `get_career_stats()` is a `SECURITY DEFINER` RPC scoped to `auth.uid()`, covering only ended, non-practice matches. It returns totals (hunts, wins, losses, win rate, survived, survival rate, renown using the same 40/20/60 award formula), the current win/loss streak, per-role and per-faction breakdowns, and the ten most recent hunts (id, role, result, survival, end time).
- **Streak math:** matches are ordered newest-first; the first result defines the streak kind and the SQL window counts how many consecutive hunts share it. Practice runs never enter the ledger, so they cannot pad a streak.
- **UI:** `/stats` shows four summary cards, a streak line, faction bars colored by faction, a roles-played list sorted by usage, and clickable recent-hunt chips that link straight to their chronicles. An empty dossier invites the player to finish a hunt (and notes that practice does not count). The page is linked from the menu and the match-history header.
- **Access:** execution is granted to authenticated users only; a fresh account receives an all-zero dossier, and anonymous callers are refused.

## 3D village (Phases 13–14)

- **The world:** `/village/:code` is a real third-person 3D village, not a backdrop. Procedural low-poly terrain (grass disc, cobbled plaza and ring, radial paths to six cottages), a well, campfire, wooden stools, 86 instanced forest trees, instanced fences, bushes and rocks, six lantern posts, window-lit cottages, a gradient sky dome, drifting clouds, stars, sun/moon, fireflies, and distance fog — all code-built with flat-shaded primitives plus the one stool asset.
- **Characters:** every seat is an animated GLB character using the body chosen before the match (Dwarf, Knight, or Wanderer) with a per-user hue tint (details in **Character models** and **Appearance & seating**). Nameplates show username, AI chip, and your own "You" marker; during a hunt the only role hints are your own role and packmates (once the match ends every avatar is marked with its revealed faction and role). Dead seats sink into a ghost-shade with a tombstone — no gore.
- **Animation:** skeletal clips for idle breathing, walk, run (Shift), sitting at the fire after three idle seconds, and death, with crossfades and speed-linked playback.
- **Third-person camera:** pointer drag orbits (pitch clamped), scroll zooms (5–17), and the boom auto-clips against the village boundary, cottages, and well so it never leaves the world or passes through walls. Movement is camera-relative; the avatar turns toward its heading. The **Camera** panel in the HUD adjusts look sensitivity (0.4–2.0), inverts Y, and resets the view; settings persist in `localStorage`.
- **Smooth day/night:** a per-frame mix lerps the sky gradient, fog color and range, ambient/hemisphere/directional lights, sun/moon opacity, stars, clouds, fireflies, lantern lights and bulb/window emission, and ground/plaza/path albedo — so phase changes wash in over about a second instead of snapping. Bloom threshold also shifts between night and day so daylight never blooms out.
- **Multiplayer presence:** positions are ephemeral Realtime broadcasts on `village:<room_code>` (`pos` event, self:false) about 6 Hz while moving and under 1 Hz at rest. Peers lerp between updates, fall back to their seat after 20 s of silence, and newly joined clients spawn at their seat before their first broadcast. Nothing is persisted, and the channel only carries `{user_id, x, z, yaw}`.
- **Performance:** `PerformanceMonitor` adapts DPR (1–1.75 → 0.85–1.15) and drops bloom/vignette when the GPU declines; trees, fences, bushes and rocks are instanced; the directional shadow map is 2048 (1024 low) with a tight frustum; all environment geometries share a handful of precomputed palettes and materials. The 3D bundle is code-split (village chunk ≈1.09 MB / ≈297 kB gzip; main chunk ≈617 kB).
- **Fallback & entry:** no WebGL or a small screen shows a card pointing to the command table with an escape hatch. **Enter village** sits in the game header; the HUD links back with **Open command table**. Gameplay itself stays on `/game/:code` and in the validated RPCs — the village can never mutate a match.
- **Verified:** headless-Chrome CDP run confirmed walk 4.2 u/s, run 7.4 u/s, camera drag/zoom with collision clamping, seated idle → stand on movement, smooth day transition (`mix` 1 → ~0.05), 25 realtime position frames received, nameplate/pack-only privacy, and a green `npm run build`. The only console noise is a dev-only React 19 StrictMode warning from drei `Html` nameplates.

## Role cinematics (Phase 15)

- **Trigger:** the village watches your own real server state via `get_game_state` — the last non-skip night action (`night.my_actions`) and `pending_hunter`. A new action key plays a 2.5 s in-world cinematic exactly once; reloads and phase refreshes never replay it. Only your own actions and role are read, so the cinematic can never leak another player's secret.
- **Presentation:** the third-person camera takes over your local avatar — a 0.55 s eased push-in from the current view, a hold with gentle drift (plus a subtle shake for hunt/shot), a small FOV punch, then a 0.55 s return to the normal follow camera with input re-enabled. A top-center banner names the role and action and offers **Skip · Esc**; skipping or letting it finish restores the camera where it would have been.
- **FX kinds:** seer *vision* (vertical scrying rings + glowing eye), guardian *ward* (golden wireframe dome + light shaft), alchemist *potion* (flask spark + orbiting motes, green for heal, violet for poison), werewolf *hunt* / alpha / silent kill / curse (red-violet light shaft, ground ring, fast orbit), and hunter *last shot* (shaft, base ring, and an arrow that flies out). All are additive, bloom-friendly three.js primitives; each FX self-times fog/fade so nothing pops.
- **Privacy & authority:** cinematics are cosmetic client-side feedback only — they never send commands and the match state still comes exclusively from the validated RPCs. The HUD checks come from your own row in `game_actions` and `pending_hunter === auth.uid()`.
- **Verified:** CDP scenarios for vision/ward/potion/hunt/shot confirmed the camera takeover and FX, Escape skip mid-cinematic restores the follow camera, movement resumes (~3.85 u/s after skip), the cinematic auto-ends at 2.5 s, and the build stays green.

## Character models (Phase 16)

- **Sources:** the user-supplied rigs were converted offline in Blender 5.3 and shipped as `public/models/*.glb` — Dwarf (3.2 MB, native Mixamo bind with Idle/Walk/Run/Sneak/Sit/SitTalk/Death), Knight (6.3 MB, decimated 118k → 36k polys, retargeted Mixamo clips), Wanderer (3.7 MB, TomHollow body wearing the CasualSet01 outfit — a two-skeleton GLB where the clothing's unique 110-joint rig is driven by the same clips through world-space delta retargeting; palette and leather textures embedded as WebP), and Wolfkin (1.4 MB, native Walk/Run plus retargeted Idle/Sit/SitTalk/Death). Clips are baked per frame at 30 fps through NLA tracks, textures downscaled to ≤1024.
- **Runtime:** `GltfCharacter` clones the rig with `SkeletonUtils`, normalizes height against the skeleton's world bounds (FBX centimeter/armature-scale rigs make a static `Box3` unreliable), and drives one mixer per avatar with 0.22 s crossfades; walk/run timescale follows movement speed, death is `LoopOnce` + clamped, and the dead model hides after 2.3 s as before. Materials are cloned per avatar, tinted multiplicatively, and metalness is capped at 0.25 with roughness ≥ 0.55 so armor stays readable at night without an environment map. The Wanderer's 32 px palette atlas is sampled with nearest filtering so tint cells stay crisp.
- **Nameplate fix:** React 19 drops the first drei `Html` root mounted inside a Canvas, which blanked the first nameplate (yours). A hidden warm-up `Html` now absorbs that first mount, so every label renders — also in the production build.
- **Verified:** headless-Chrome CDP runs confirmed all four GLBs load, the local avatar cycles idle → sit → walk → sit with correct actions, the self nameplate renders in dev and preview builds, no JS exceptions, and `npm run build` stays green.

## Appearance & seating (Phase 17)

- **Picker before the match:** the lobby's **Your appearance** card shows a live 3D turntable of the selected body (Dwarf / Knight / Wanderer) and saves through the `set_character` RPC. The choice is stored on `profiles.character` (`dwarf | knight | wanderer`, enforced by RLS + a security-definer function), so it follows the player into every village. Profiles that cannot be read (and server-spawned bots) fall back to the deterministic per-user look.
- **Shared appearance:** `getCharacters` reads the roster's `profiles.character` once per match and the village merges it into the player list, so every client renders the same body — the cosmetic is public, the role is not.
- **Wolf only on its own turn:** the wolf is no longer a cosmetic. When the local player's faction is werewolf and their own hunt cinematic fires (an unresolved `kill` / `override` / `silent_kill` / `curse` night action), the avatar swaps to the Wolfkin model for the cinematic and back afterwards. `wolfForm` is only passed to the self avatar, so no other client ever sees the beast and the role cannot leak.
- **Stools from the Slavic set:** the log ring is replaced by stools cloned from `slavic_free_2026.blend` (`EA03_Prop_Stool_01a`, exported as `public/models/stool.glb`, ~16 KB, custom wood material because the pack's texture atlas was missing). They sit at each player's `seatSpot()` facing the fire. An avatar that idles at its own stool snaps to the seat; the sit clip is sunk per rig (measured pelvis heights 0.535–0.636 m against the 0.51 m seat) so hips meet the wood and feet stay near the ground, and the nameplate follows the lift.
- **Asset credit:** all user-supplied packs (TomHollow + CasualSet01 outfit, the Slavic free pack stool, and the earlier dwarf/knight/wolf rigs) were downloaded free of charge. Licensing was not verified, so treat them as placeholders until commercial terms are confirmed. The two female base meshes are unrigged and unused.

## Next phases

In-village actions and proximity chat, a Cupid bond cinematic once a server-side link action exists, and mobile 3D tuning are the natural next steps.

## Deploying

- **Vercel:** import the GitHub repo, framework **Vite** (build `npm run build`, output `dist`), and set `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` in Project → Settings → Environment Variables. `vercel.json` already rewrites every unmatched path to `index.html` (BrowserRouter deep links survive a refresh) and caches `/assets/*` for a year and `/models/*` for a week.
- **Cloudflare Pages:** same build settings; `public/_redirects` (`/* /index.html 200`) is copied into the build and covers the SPA fallback. Pages' free tier does not meter bandwidth, which suits the ~14 MB of GLB models.
- **Stop committing `dist/`:** it is gitignored but was tracked before the rule existed, so run `git rm -r --cached dist && git commit -m "chore: stop tracking build output"` from a clone; the host builds from source.
- **Supabase:** set Auth → URL Configuration Site URL to the deployed origin and add it to the redirect allow-list. Re-enable email confirmation with custom SMTP before public play (see below).

## Supabase Auth notes

- **Dev:** email confirmation is currently disabled for the project (`mailer_autoconfirm = true`) so signups return a session immediately. Re-enable it before production, together with custom SMTP — the built-in mailer is limited to 2 emails/hour and cannot raise its rate limit without SMTP credentials.
- Signup accepts `data.username` in user metadata; the DB trigger provisions the profile and enforces unique usernames (case-insensitive).
- Call `is_username_available` before signup to catch duplicates with a friendly error.
- Routes: `/` landing, `/register`, `/login`, `/menu`, `/rooms`, `/rooms/:code`, `/friends`, `/history`, `/history/:gameId`, `/stats`, `/game/:code`, `/village/:code` (all except auth/landing are protected). Auth state lives in `src/stores/authStore.ts` (Zustand) and follows `supabase.auth.onAuthStateChange`.
