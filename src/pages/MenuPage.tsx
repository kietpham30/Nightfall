import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AppearancePicker } from '../components/lobby/AppearancePicker'
import { Button } from '../components/ui/Button'
import { LangToggle } from '../components/ui/LangToggle'
import { avatarOf, AVATAR_PRESETS } from '../lib/avatars'
import { useT } from '../lib/lang'
import {
  getLeaderboard,
  levelProgress,
  mapProgressError,
  setAvatar,
  type LeaderboardRow,
  XP_BASE,
  XP_SURVIVAL,
  XP_VICTORY,
} from '../lib/progress'
import { useAuthStore } from '../stores/authStore'
import { mapPracticeError, startPractice } from '../lib/practice'

export function MenuPage() {
  const navigate = useNavigate()
  const t = useT()
  const profile = useAuthStore((s) => s.profile)
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const loadProfile = useAuthStore((s) => s.loadProfile)
  const [signingOut, setSigningOut] = useState(false)
  const [savingAvatar, setSavingAvatar] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leaders, setLeaders] = useState<LeaderboardRow[] | null>(null)
  const [practiceSize, setPracticeSize] = useState(6)
  const [startingPractice, setStartingPractice] = useState(false)

  const displayName = profile?.username ?? user?.email?.split('@')[0] ?? 'Wanderer'
  const initial = displayName.charAt(0).toUpperCase()
  const xp = profile?.xp ?? 0
  const progress = levelProgress(xp)
  const avatar = avatarOf(profile?.avatar)

  useEffect(() => {
    let alive = true
    getLeaderboard()
      .then((rows) => {
        if (alive) setLeaders(rows)
      })
      .catch(() => {
        if (alive) setLeaders([])
      })
    return () => {
      alive = false
    }
  }, [])

  async function handleSignOut() {
    setSigningOut(true)
    await signOut()
    navigate('/', { replace: true })
  }

  async function chooseAvatar(key: string) {
    if (savingAvatar || profile?.avatar === key) return
    setSavingAvatar(key)
    setError(null)
    try {
      await setAvatar(key)
      await loadProfile()
    } catch (err) {
      setError(mapProgressError(err))
    } finally {
      setSavingAvatar(null)
    }
  }

  async function beginPractice() {
    if (startingPractice) return
    setStartingPractice(true)
    setError(null)
    try {
      const { room_code } = await startPractice(practiceSize)
      navigate(`/village/${room_code}`)
    } catch (err) {
      setError(mapPracticeError(err))
      setStartingPractice(false)
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-3">
          <LangToggle compact />
          <Button variant="ghost" onClick={handleSignOut} loading={signingOut}>
            {t('Sign out', 'Đăng xuất')}
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        {error && (
          <p role="alert" className="mb-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-8 shadow-2xl shadow-black/40 backdrop-blur">
              <div className="flex items-center gap-5">
                <div
                  className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full border font-display text-2xl ${avatar.ring} ${avatar.disc}`}
                >
                  {initial}
                </div>
                <div className="min-w-0">
                  <h1 className="truncate font-display text-3xl text-white">{displayName}</h1>
                  <p className="mt-1 truncate text-sm text-white/45">{user?.email}</p>
                </div>
              </div>

              <dl className="mt-8 grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
                  <dt className="text-[11px] tracking-[0.2em] text-white/40 uppercase">
                    {t('Level', 'Cấp độ')}
                  </dt>
                  <dd className="mt-1 font-display text-2xl text-gold">{progress.level}</dd>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
                  <dt className="text-[11px] tracking-[0.2em] text-white/40 uppercase">
                    {t('Experience', 'Kinh nghiệm')}
                  </dt>
                  <dd className="mt-1 font-display text-2xl text-gold">{xp} XP</dd>
                </div>
                <div className="rounded-xl border border-white/8 bg-white/[0.03] p-4">
                  <dt className="text-[11px] tracking-[0.2em] text-white/40 uppercase">
                    {t('Record', 'Thành tích')}
                  </dt>
                  <dd className="mt-1 font-display text-2xl text-gold">
                    {profile?.games_won ?? 0}
                    <span className="text-sm text-white/35">
                      {' '}
                      {t('wins', 'thắng')} / {profile?.games_played ?? 0}
                    </span>
                  </dd>
                </div>
              </dl>

              <div className="mt-6">
                <div className="flex items-center justify-between text-[11px] tracking-[0.15em] text-white/40 uppercase">
                  <span>{t(`Level ${progress.level}`, `Cấp ${progress.level}`)}</span>
                  <span>
                    {t(
                      `${progress.remaining} XP to level ${progress.level + 1}`,
                      `Còn ${progress.remaining} XP để lên cấp ${progress.level + 1}`,
                    )}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold/70 to-gold transition-[width] duration-500"
                    style={{ width: `${Math.round(progress.ratio * 100)}%` }}
                  />
                </div>
              </div>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/rooms"
                  className="inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight shadow-[0_0_24px_-8px_rgba(216,179,106,0.6)] transition hover:brightness-110"
                >
                  {t('Browse rooms', 'Xem các phòng')}
                </Link>
                <Link
                  to="/friends"
                  className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:bg-white/[0.06]"
                >
                  {t('Friends', 'Bạn bè')}
                </Link>
                <Link
                  to="/history"
                  className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:bg-white/[0.06]"
                >
                  {t('Match history', 'Lịch sử trận đấu')}
                </Link>
                <Link
                  to="/stats"
                  className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:bg-white/[0.06]"
                >
                  {t('Career dossier', 'Hồ sơ sự nghiệp')}
                </Link>
                <Link
                  to="/roles"
                  className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-white/85 transition hover:border-white/30 hover:bg-white/[0.06]"
                >
                  {t('Role compendium', 'Bách khoa vai trò')}
                </Link>
              </div>
            </section>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">
                  {t('Choose your sigil', 'Chọn ấn triện của bạn')}
                </h2>
                {savingAvatar && (
                  <span className="text-[11px] text-white/35">{t('Saving…', 'Đang lưu…')}</span>
                )}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {AVATAR_PRESETS.map((preset) => {
                  const selected = profile?.avatar === preset.key
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={savingAvatar !== null}
                      onClick={() => void chooseAvatar(preset.key)}
                      aria-pressed={selected}
                      className={`flex flex-col items-center gap-2 rounded-xl border px-2 py-3 transition disabled:opacity-50 ${
                        selected
                          ? `${preset.ring} bg-white/[0.06]`
                          : 'border-white/8 bg-white/[0.02] hover:border-white/20'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm font-display ${preset.ring} ${preset.disc}`}
                      >
                        {initial}
                      </span>
                      <span className="text-[11px] text-white/60">
                        {t(preset.label, preset.labelVi)}
                      </span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-4 text-xs leading-relaxed text-white/35">
                {t(
                  'Sigils are cosmetic — they follow you into lobbies and friend lists, never your secret role.',
                  'Ấn triện chỉ để trang trí — chúng theo bạn vào phòng chờ và danh sách bạn bè, không bao giờ tiết lộ vai trò bí mật.',
                )}
              </p>
            </section>

            <AppearancePicker />

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">
                  {t('The hunting grounds', 'Bãi săn')}
                </h2>
                <span className="rounded-full border border-moonlight/30 bg-moonlight/10 px-2.5 py-0.5 text-[10px] tracking-[0.2em] text-moonlight uppercase">
                  {t('AI practice', 'Luyện tập với AI')}
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-white/55">
                {t(
                  'Sit alone against the Game Master’s bots. They hunt, inspect, ward, and vote on their own — you only make your own calls.',
                  'Ngồi một mình đối đầu với các bot của Chủ trò. Chúng tự săn, soi, hộ vệ và bỏ phiếu — bạn chỉ cần đưa ra lựa chọn của mình.',
                )}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-white/45">
                  {t('Table size', 'Số người bàn')}
                  <select
                    aria-label={t('Practice table size', 'Số người bàn luyện tập')}
                    value={practiceSize}
                    onChange={(e) => setPracticeSize(Number(e.target.value))}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-gold/70 focus:outline-none"
                  >
                    {[5, 6, 7, 8].map((size) => (
                      <option key={size} value={size} className="bg-charcoal">
                        {t(`${size} souls`, `${size} linh hồn`)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button onClick={() => void beginPractice()} loading={startingPractice}>
                  {t('Enter the hunting grounds', 'Bước vào bãi săn')}
                </Button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-white/30">
                {t(
                  'Practice hunts award no renown and never enter your match history. Opening a new one replaces your previous practice table.',
                  'Các cuộc săn luyện tập không nhận danh vọng và không được ghi vào lịch sử trận đấu. Mở bàn mới sẽ thay thế bàn luyện tập trước đó.',
                )}
              </p>
            </section>
          </div>

          <aside className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">
                  {t('Hall of the hunted', 'Điện những kẻ bị săn')}
                </h2>
                <span className="text-[11px] tracking-[0.15em] text-white/35 uppercase">
                  {t('Top 10', 'Top 10')}
                </span>
              </div>
              {leaders === null ? (
                <p className="mt-4 text-xs text-white/35">
                  {t('Counting the renown…', 'Đang kiểm đếm danh vọng…')}
                </p>
              ) : leaders.length === 0 ? (
                <p className="mt-4 text-xs text-white/35">
                  {t('No hunts recorded yet.', 'Chưa ghi nhận cuộc săn nào.')}
                </p>
              ) : (
                <ol className="mt-4 flex flex-col gap-1.5">
                  {leaders.map((row) => {
                    const rowAvatar = avatarOf(row.avatar)
                    const mine = row.user_id === user?.id
                    return (
                      <li
                        key={row.user_id}
                        className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
                          mine
                            ? 'border-gold/30 bg-gold/[0.06]'
                            : 'border-white/8 bg-white/[0.02]'
                        }`}
                      >
                        <span className="w-4 text-right text-[11px] text-white/35">{row.rank}</span>
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-display ${rowAvatar.ring} ${rowAvatar.disc}`}
                        >
                          {row.username.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs text-white/85">
                            {row.username}
                            {mine && (
                              <span className="ml-1 text-gold/70">{t('(you)', '(bạn)')}</span>
                            )}
                          </p>
                          <p className="text-[10px] tracking-[0.15em] text-white/30 uppercase">
                            {t(
                              `Level ${row.level} · ${row.xp} XP`,
                              `Cấp ${row.level} · ${row.xp} XP`,
                            )}
                          </p>
                        </div>
                        <span className="text-[10px] text-white/35">
                          {t(`${row.games_won} wins`, `${row.games_won} trận thắng`)}
                        </span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">
                {t('How renown is earned', 'Cách tích lũy danh vọng')}
              </h2>
              <ul className="mt-4 flex flex-col gap-2 text-xs text-white/55">
                <li className="flex items-center justify-between">
                  <span>{t('Finish a match', 'Hoàn thành một trận')}</span>
                  <span className="text-gold">+{XP_BASE} XP</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t('Survive to the verdict', 'Sống sót đến phán quyết')}</span>
                  <span className="text-gold">+{XP_SURVIVAL} XP</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t('Win with your faction', 'Thắng cùng phe của bạn')}</span>
                  <span className="text-gold">+{XP_VICTORY} XP</span>
                </li>
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-white/30">
                {t(
                  'The server grants renown once per match, when the Game Master declares a winner.',
                  'Máy chủ trao danh vọng một lần mỗi trận, khi Chủ trò tuyên bố phe thắng.',
                )}
              </p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  )
}