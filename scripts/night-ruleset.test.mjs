// Server ruleset regression suite for the Phase 24 night orchestrator.
//
// Run with: node scripts/night-ruleset.test.mjs
// Requires the Supabase project PAT in ~/.supabase-token (never printed).
// The suite builds throwaway rooms directly on the live project, drives every
// action through the real RPCs with JWT claims, and deletes its rooms.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const TOKEN =
  process.env.SUPABASE_TOKEN?.trim() ||
  readFileSync(join(homedir(), '.supabase-token'), 'utf8').trim()
const API = 'https://api.supabase.com/v1/projects/utafzpoesipnafscuvne/database/query'
const HOST = 'a2dcb836-0023-4414-a61a-b3dbce506fc4'

let passed = 0
let failed = 0

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function assert(ok, label, detail) {
  if (ok) {
    passed += 1
    console.log(`ok   ${label}`)
  } else {
    failed += 1
    console.log(`FAIL ${label}${detail ? ` :: ${JSON.stringify(detail).slice(0, 500)}` : ''}`)
  }
}

async function raw(query) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) {
    const err = new Error(text.slice(0, 400))
    err.status = res.status
    throw err
  }
  return text ? JSON.parse(text) : []
}

async function rows(query) {
  return raw(query)
}

async function as(uid, sql) {
  return raw(
    `select set_config('request.jwt.claim.sub', '${uid}', true);
     select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
     ${sql}`,
  )
}

async function expectError(sql, needle, label, uid = HOST) {
  try {
    await as(uid, sql)
    assert(false, label, 'no error raised')
  } catch (err) {
    assert(String(err.message).includes(needle), label, err.message)
  }
}

async function fixture(code, seats, settings = {}, night = 1) {
  await purgeRooms(`code = '${code}'`)
  const seatSql = seats
    .map(
      (s, i) =>
        `select ${i + 1} as seat, '${s.uid ?? U(s.n)}'::uuid as user_id, '${s.role}' as role_key, true as is_bot, 'Bot${i + 1}' as bot_name`,
    )
    .join(' union all ')
  const res = await rows(`
    with room as (
      insert into public.rooms (code, name, host_id, visibility, max_players, is_locked, status, map)
      values ('${code}', 'NF24 ${code}', '${HOST}', 'private', ${seats.length}, true, 'in_game', 'moonlit_village')
      returning id
    ), session as (
      insert into public.game_sessions
        (room_id, total_players, status, phase, night_number, night_step, settings)
      select id, ${seats.length}, 'active', 'night', ${night}, 0, '${JSON.stringify(settings)}'::jsonb
      from room
      returning id
    ), seat_rows as (
      ${seatSql}
    ), player_rows as (
      insert into public.game_players (game_id, user_id, role_key, seat, is_bot, bot_name, is_role_confirmed)
      select session.id, seat_rows.user_id, seat_rows.role_key, seat_rows.seat, seat_rows.is_bot, seat_rows.bot_name, true
      from session, seat_rows
      returning user_id
    )
    insert into public.room_members (room_id, user_id)
    select room.id, player_rows.user_id from room, player_rows
    where player_rows.user_id = '${HOST}'::uuid;
    select gs.id::text from public.game_sessions gs
    join public.rooms r on r.id = gs.room_id
    where r.code = '${code}' and gs.status <> 'ended'
    order by gs.created_at desc limit 1;
  `)
  return res[0].id
}

async function plan(game) {
  const r = await rows(`select public.night_call_plan('${game}'::uuid) as plan;`)
  return r[0].plan
}

async function state(game) {
  const r = await rows(`
    select gs.phase, gs.night_number, gs.night_step, gs.winner_faction,
           public.night_call_plan(gs.id) as plan,
           (select jsonb_agg(jsonb_build_object(
              'seat', gp.seat, 'role', gp.role_key, 'alive', gp.is_alive,
              'lover', gp.lover_id::text) order by gp.seat)
            from public.game_players gp where gp.game_id = gs.id) as players,
           gs.last_night_summary, gs.last_day_summary
    from public.game_sessions gs where gs.id = '${game}'::uuid;
  `)
  return r[0]
}

const DEATH_SQL = (code) => `code = '${code}'`

async function firstNightScenario() {
  console.log('\n-- scenario: complete first night (all specials, hunter nightly on)')
  const game = await fixture(
    'NF24A',
    [
      { n: 1, role: 'werewolf' },
      { n: 2, role: 'white_wolf' },
      { n: 3, role: 'seer' },
      { n: 4, role: 'guardian' },
      { n: 5, role: 'alchemist' },
      { n: 6, role: 'hunter' },
      { n: 7, role: 'cupid' },
      { n: 8, role: 'thief' },
      { n: 9, role: 'villager' },
      { n: 10, role: 'werewolf' },
    ],
    { reveal_on_death: true, allow_abstain: true, night_rules: { hunter_night_action: true, wolf_vote_rule: 'plurality' } },
  )

  await rows(`select public.night_enter_step('${game}'::uuid);`)
  let p = await plan(game)
  assert(
    JSON.stringify(p) ===
      JSON.stringify(['thief', 'cupid', 'pack', 'white_wolf', 'seer', 'guardian', 'alchemist', 'hunter']),
    'first-night order: thief, cupid, then wolves, white wolf, seer, guardian, witch, hunter'
      + ' (lovers join once Cupid has finished)',
    p,
  )

  await expectError(
    `select public.submit_night_action('${game}', 'inspect', '${U(10)}');`,
    'not_your_turn',
    'seer is rejected while the thief is called',
    U(3),
  )

  await as(U(8), `select public.submit_night_action('${game}', 'swap', '${U(6)}');`)
  p = await plan(game)
  assert(p[1] === 'cupid', 'cupid is called after the thief', p)

  await as(U(7), `select public.submit_cupid_pair('${game}', '${U(3)}', '${U(4)}');`)
  const bond = await rows(`
    select gp.user_id::text, gp.lover_id::text from public.game_players gp
    where gp.game_id = '${game}' and gp.user_id in ('${U(3)}','${U(4)}') order by gp.seat;
  `)
  assert(
    bond[0].lover_id === U(4) && bond[1].lover_id === U(3),
    'cupid pairing is stored mutually on both lovers',
    bond,
  )
  p = await plan(game)
  assert(p[3] === 'pack', 'lovers wake after cupid, then the pack is called', p)

  await as(U(1), `select public.submit_night_action('${game}', 'kill', '${U(4)}');`)
  await expectError(
    `select public.submit_night_action('${game}', 'kill', '${U(5)}');`,
    'action_already_submitted',
    'a sealed wolf vote cannot be submitted twice',
    U(1),
  )
  await as(U(10), `select public.submit_night_action('${game}', 'kill', '${U(4)}');`)

  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(1)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'inspect', '${U(10)}');`)
  await as(U(4), `select public.submit_night_action('${game}', 'protect', '${U(9)}');`)
  await as(U(5), `select public.submit_night_action('${game}', 'heal', '${U(9)}');`)
  await as(U(6), `select public.submit_night_action('${game}', 'kill', '${U(9)}');`)

  let s = await state(game)
  assert(s.phase === 'day', 'dawn only opens after every required call, including the hunter', s.phase)
  const dead = (s.players ?? []).filter((x) => !x.alive).map((x) => x.seat)
  assert(
    JSON.stringify(dead.slice().sort((a, b) => a - b)) === JSON.stringify([1, 3, 4, 9]),
    'pack bite, white-wolf bite, hunter shot and the lover chain all resolve',
    dead,
  )
  assert(
    (s.players ?? []).find((x) => x.seat === 8)?.role === 'hunter' &&
      (s.players ?? []).find((x) => x.seat === 6)?.role === 'thief',
    'the thief exchange happens after the night resolves',
    s.players,
  )
  const reports = await rows(`
    select user_id::text, kind, title, body from public.game_reports
    where game_id = '${game}' and night = 1 order by id;
  `)
  assert(
    reports.some((r) => r.user_id === U(3) && r.kind === 'investigation' && /Werewolf/.test(r.body)),
    'the seer receives a private investigation result',
    reports.filter((r) => r.user_id === U(3)),
  )
  assert(
    reports.some((r) => r.user_id === U(4) && r.kind === 'protection'),
    'the guardian receives a private ward report',
    reports.filter((r) => r.user_id === U(4)),
  )
  assert(
    reports.some((r) => r.user_id === U(1) && r.kind === 'pack'),
    'the pack receives its private hunt report',
    reports.filter((r) => r.user_id === U(1)),
  )

  // Night two: the first-night script must never return, dead owners are skipped.
  await rows(`select public.start_next_night('${game}'::uuid);`)
  p = await plan(game)
  assert(
    !p.some((x) => ['thief', 'cupid', 'lovers', 'wild_child', 'twin_brothers', 'three_brothers'].includes(x)),
    'first-night-only roles never wake again',
    p,
  )
  assert(!p.includes('seer') && !p.includes('guardian'), 'dead special-role owners are skipped', p)

  await as(U(10), `select public.submit_night_action('${game}', 'kill', '${U(7)}');`)
  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(10)}');`)
  await as(U(5), `select public.submit_night_action('${game}', 'poison', '${U(2)}');`)
  // Seat 8 now wears the hunter's role after the exchange.
  await as(U(8), `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  s = await state(game)
  assert(
    (s.phase === 'day' || s.phase === 'ended') && s.last_night_summary?.night === 2,
    'a subsequent night resolves even when guardian and seer are gone',
    { phase: s.phase, summary: s.last_night_summary },
  )

  return game
}

async function orderIndependenceScenario() {
  console.log('\n-- scenario: resolution order independent of calling order')
  const game = await fixture(
    'NF24B',
    [
      { n: 1, role: 'werewolf' },
      { n: 2, role: 'werewolf' },
      { n: 3, role: 'guardian' },
      { n: 4, role: 'seer' },
      { n: 5, role: 'villager' },
      { n: 6, role: 'villager' },
    ],
    {
      reveal_on_death: true,
      allow_abstain: true,
      night_rules: { order: ['seer', 'guardian', 'pack'] },
    },
  )

  await rows(`select public.night_enter_step('${game}'::uuid);`)
  const p = await plan(game)
  assert(JSON.stringify(p) === JSON.stringify(['seer', 'guardian', 'pack']), 'the host can reorder the calls', p)

  await as(U(4), `select public.submit_night_action('${game}', 'inspect', '${U(1)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'protect', '${U(5)}');`)
  await as(U(1), `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)

  const s = await state(game)
  const alive = (s.players ?? []).filter((x) => x.alive).map((x) => x.seat)
  assert(s.phase === 'day' && alive.includes(5), 'the ward still saves even though the pack was called last', {
    phase: s.phase,
    alive,
  })
  assert(
    JSON.stringify(s.last_night_summary?.deaths ?? []) === JSON.stringify([]),
    'no deaths when the whole pack is warded',
    s.last_night_summary,
  )
  return game
}

async function missingRolesScenario() {
  console.log('\n-- scenario: missing roles and dead owners')
  const game = await fixture('NF24C', [
    { n: 1, role: 'werewolf' },
    { n: 2, role: 'werewolf' },
    { n: 3, role: 'seer' },
    { n: 4, role: 'guardian' },
    { n: 5, role: 'alchemist' },
    { n: 6, role: 'villager' },
  ])
  await rows(`select public.night_enter_step('${game}'::uuid);`)
  const p = await plan(game)
  assert(
    JSON.stringify(p) === JSON.stringify(['pack', 'seer', 'guardian', 'alchemist']),
    'absent white wolf, cupid, thief and hunter are skipped',
    p,
  )

  await as(U(1), `select public.submit_night_action('${game}', 'kill', '${U(3)}');`)
  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(3)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'inspect', '${U(1)}');`)
  await as(U(4), `select public.submit_night_action('${game}', 'protect', '${U(6)}');`)
  await as(U(5), `select public.submit_night_action('${game}', 'heal', '${U(1)}');`)

  await rows(`select public.start_next_night('${game}'::uuid);`)
  const p2 = await plan(game)
  assert(!p2.includes('seer'), 'the murdered seer is not called on the following night', p2)
  return game
}

async function timeoutScenario() {
  console.log('\n-- scenario: server-clock action timeout')
  const game = await fixture(
    'NF24D',
    [
      { n: 1, role: 'werewolf' },
      { n: 2, role: 'seer' },
      { n: 3, role: 'villager' },
      { n: 4, role: 'villager' },
    ],
    { reveal_on_death: true, allow_abstain: true, night_rules: { action_timeout_seconds: 30 } },
  )
  await rows(`select public.night_enter_step('${game}'::uuid);`)

  await rows(`
    update public.game_sessions set night_step_deadline = now() - interval '2 seconds'
    where id = '${game}';
  `)
  await expectError(
    `select public.submit_night_action('${game}', 'kill', '${U(3)}');`,
    'turn_timed_out',
    'a late action is refused once the server clock passes the deadline',
    U(1),
  )
  await as(U(1), `select public.night_tick('${game}');`)
  const s = await state(game)
  assert(s.phase === 'night' && s.night_step === 1, 'the expired pack call advanced to the seer', {
    phase: s.phase,
    step: s.night_step,
    plan: s.plan,
  })
  const skip = await rows(`
    select action from public.game_actions
    where game_id = '${game}' and night = 1 and user_id = '${U(1)}';
  `)
  assert(skip.length === 1 && skip[0].action === 'skip', 'the server seals a skip for the silent wolf', skip)

  await as(U(2), `select public.submit_night_action('${game}', 'inspect', '${U(1)}');`)
  const end = await state(game)
  assert(end.phase === 'day', 'the night resolves after the last call', end.phase)
  return game
}

async function settingsScenario() {
  console.log('\n-- scenario: host ruleset validation and persistence')
  await rows(`delete from public.rooms where code = 'NF24E';`)
  await rows(`
    insert into public.rooms (code, name, host_id, visibility, max_players, status, map)
    values ('NF24E', 'NF24 rules', '${HOST}', 'private', 8, 'lobby', 'moonlit_village');
  `)
  const room = (await rows(`select id::text from public.rooms where code = 'NF24E';`))[0].id
  await as(
    HOST,
    `select public.update_room_settings('${room}', 'auto', '{}',
       '{"reveal_on_death":true,"allow_abstain":false,"night_rules":{"white_wolf_night_mode":"odd","action_timeout_seconds":30,"guardian_allow_repeat":true}}'::jsonb);`,
  )
  const stored = (await rows(`select settings from public.rooms where id = '${room}';`))[0].settings
  assert(
    stored?.night_rules?.white_wolf_night_mode === 'odd' &&
      stored?.night_rules?.action_timeout_seconds === 30 &&
      stored?.night_rules?.guardian_allow_repeat === true &&
      stored?.night_rules?.wolf_tie_rule === 'seat' &&
      stored?.night_rules?.wolf_vote_rule === 'unanimous',
    'host rules are validated, merged over the defaults and persisted',
    stored,
  )
  await expectError(
    `select public.update_room_settings('${room}', 'auto', '{}',
       '{"night_rules":{"wolf_tie_rule":"bogus"}}'::jsonb);`,
    'invalid_settings',
    'an out-of-range rule is rejected',
  )

  const game = await fixture(
    'NF24F',
    [
      { n: 1, role: 'werewolf' },
      { n: 2, role: 'white_wolf' },
      { n: 3, role: 'villager' },
      { n: 4, role: 'villager' },
    ],
    { reveal_on_death: true, allow_abstain: true, night_rules: { white_wolf_night_mode: 'odd' } },
    2,
  )
  await rows(`select public.night_enter_step('${game}'::uuid);`)
  const p = await plan(game)
  assert(!p.includes('white_wolf'), 'an odd-night white wolf is skipped on night two', p)
  return room
}

async function wolfUnanimityScenario() {
  console.log('\n-- scenario: the pack must mark the same soul')
  const game = await fixture('NF24G', [
    { uid: HOST, role: 'werewolf' },
    { n: 2, role: 'alpha_wolf' },
    { n: 3, role: 'werewolf' },
    { n: 4, role: 'villager' },
    { n: 5, role: 'villager' },
    { n: 6, role: 'villager' },
    { n: 7, role: 'villager' },
    { n: 8, role: 'villager' },
  ])
  await rows(`select public.night_enter_step('${game}'::uuid);`)

  await as(HOST, `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(6)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'kill', '${U(7)}');`)
  let s = await state(game)
  assert(
    s.phase === 'day' && (s.last_night_summary?.deaths ?? []).length === 0,
    'divided wolf votes leave the village unharmed',
    s.last_night_summary,
  )
  assert((s.players ?? []).every((x) => x.alive), 'every seat survives a divided hunt', s.players)

  await rows(`select public.start_next_night('${game}'::uuid);`)
  await as(HOST, `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  const wolfView = await as(HOST, `select public.get_game_state('NF24G') as state;`)
  const wolfVotes = wolfView?.[0]?.state?.night?.pack_votes ?? null
  assert(
    Array.isArray(wolfVotes) && wolfVotes.length === 1 && wolfVotes[0].target_user_id === U(5),
    'a wolf sees its pack votes',
    wolfVotes,
  )

  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'kill', '${U(5)}');`)
  s = await state(game)
  const dead = (s.players ?? []).filter((x) => !x.alive).map((x) => x.seat)
  assert(dead.length === 1 && dead[0] === 5, 'a unanimous pack hunts the agreed victim', dead)

  // A cursed wolf is excluded from both sides of the tally: it cannot spoil
  // the pact, and the remaining wolves must still agree among themselves.
  await rows(`select public.start_next_night('${game}'::uuid);`)
  await rows(`
    update public.game_players set is_cursed = true
    where game_id = '${game}' and user_id = '${U(3)}';
  `)
  await as(HOST, `select public.submit_night_action('${game}', 'kill', '${U(6)}');`)
  await as(U(2), `select public.submit_night_action('${game}', 'kill', '${U(6)}');`)
  await as(U(3), `select public.submit_night_action('${game}', 'skip', null);`)
  s = await state(game)
  assert(
    (s.last_night_summary?.deaths ?? []).some((x) => x.user_id === U(6)),
    'a cursed wolf neither blocks nor joins the unanimous hunt',
    s.last_night_summary,
  )

  // A villager seated in a live pack call must never receive pack votes.
  const spy = await fixture('NF24H', [
    { n: 1, role: 'werewolf' },
    { n: 2, role: 'werewolf' },
    { uid: HOST, role: 'villager' },
    { n: 4, role: 'villager' },
    { n: 5, role: 'villager' },
  ])
  await rows(`select public.night_enter_step('${spy}'::uuid);`)
  await as(U(1), `select public.submit_night_action('${spy}', 'kill', '${U(4)}');`)
  const villagerView = await as(HOST, `select public.get_game_state('NF24H') as state;`)
  const villagerVotes = villagerView?.[0]?.state?.night?.pack_votes ?? null
  assert(
    Array.isArray(villagerVotes) && villagerVotes.length === 0,
    'villagers never see pack votes',
    villagerVotes,
  )
  return [game, spy]
}

async function purgeRooms(roomWhere) {
  const ids = await rows(`
    select gs.id::text from public.game_sessions gs
    join public.rooms r on r.id = gs.room_id
    where r.${roomWhere};
  `).catch(() => [])
  if (ids.length > 0) {
    const list = ids.map((r) => `'${r.id}'::uuid`).join(',')
    for (const table of [
      'game_actions', 'game_votes', 'game_day_ready', 'game_mayor_votes',
      'game_messages', 'game_events', 'game_reports', 'game_players',
    ]) {
      await rows(`delete from public.${table} where game_id in (${list});`).catch(() => {})
    }
    await rows(`delete from public.game_sessions where id in (${list});`).catch(() => {})
  }
  await rows(`delete from public.room_members where room_id in (select id from public.rooms where ${roomWhere});`).catch(() => {})
  await rows(`delete from public.room_secrets where room_id in (select id from public.rooms where ${roomWhere});`).catch(() => {})
  await rows(`delete from public.rooms where ${roomWhere};`).catch(() => {})
}

async function cleanup() {
  await purgeRooms(`code like 'NF24%'`)
}

const created = []
try {
  const a = await firstNightScenario()
  const b = await orderIndependenceScenario()
  const c = await missingRolesScenario()
  const d = await timeoutScenario()
  await settingsScenario()
  const e = await wolfUnanimityScenario()
  created.push(a, b, c, d, ...e)
  console.log(`\n${passed} passed, ${failed} failed`)
} catch (err) {
  failed += 1
  console.error('SUITE ERROR', err.message)
} finally {
  await cleanup()
}
if (failed > 0) process.exit(1)
