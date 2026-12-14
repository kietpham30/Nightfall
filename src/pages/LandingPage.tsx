import { Link } from 'react-router-dom'
import { ArrowRight, Moon } from 'lucide-react'
import { LangToggle } from '../components/ui/LangToggle'
import { useT } from '../lib/lang'
import { useAuthStore } from '../stores/authStore'

const primaryCta =
  'group inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-[#ead096] via-[#ddb977] to-[#c9a157] px-6 py-3 text-sm font-semibold tracking-wide text-midnight ring-1 ring-[#f2dfae]/50 shadow-[0_20px_44px_-20px_rgba(216,179,106,0.8)] transition hover:brightness-[1.05] active:brightness-95'
const secondaryCta =
  'inline-flex items-center justify-center rounded-lg border border-white/12 bg-white/[0.025] px-6 py-3 text-sm font-medium tracking-wide text-white/80 backdrop-blur-sm transition hover:border-white/25 hover:bg-white/[0.05] hover:text-white'
const headerCta =
  'ml-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-b from-[#ead096] to-[#cba458] px-3 py-2 text-xs font-semibold text-midnight ring-1 ring-[#f2dfae]/40 transition hover:brightness-105 sm:px-4 sm:text-[13px]'

const STEPS = [
  {
    title: 'Night falls',
    titleVi: 'Đêm buông',
    body: 'Each role wakes in secret — wolves stalk, seers read, witches brew.',
    bodyVi: 'Từng vai trò thức giấc trong bí mật — ma sói rình rập, tiên tri soi xét, phù thủy pha thuốc.',
  },
  {
    title: 'Dawn debate',
    titleVi: 'Bình minh tranh luận',
    body: 'The village compares stories and hunts for the lie.',
    bodyVi: 'Cả làng đối chiếu lời khai và lần theo kẻ dối trá.',
  },
  {
    title: 'The verdict',
    titleVi: 'Phán quyết',
    body: 'Vote out a suspect. Then the dark returns.',
    bodyVi: 'Bỏ phiếu treo cổ kẻ tình nghi. Rồi màn đêm lại kéo về.',
  },
]

const FACTS = [
  { en: '34+ roles', vi: '34+ vai trò' },
  { en: '4–24 players', vi: '4–24 người chơi' },
  { en: 'No human host', vi: 'Không cần quản trò' },
]

function Ornament() {
  return (
    <svg aria-hidden width="132" height="12" viewBox="0 0 132 12" className="text-gold/50">
      <path d="M0 6h52M80 6h52" stroke="currentColor" strokeWidth="0.75" />
      <path d="M66 1.5 70.5 6 66 10.5 61.5 6Z" fill="currentColor" fillOpacity="0.75" />
      <circle cx="55" cy="6" r="1" fill="currentColor" fillOpacity="0.6" />
      <circle cx="77" cy="6" r="1" fill="currentColor" fillOpacity="0.6" />
    </svg>
  )
}

export function LandingPage() {
  const t = useT()
  const session = useAuthStore((s) => s.session)

  return (
    <div className="relative flex min-h-full flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div
          aria-hidden
          className="pointer-events-none absolute top-12 -right-5 h-24 w-24 sm:top-[2.75rem] sm:right-[12%] sm:h-48 sm:w-48"
        >
          <img
            src="/images/moon.png"
            alt=""
            draggable={false}
            className="h-full w-full select-none mix-blend-screen brightness-[0.96]"
            style={{
              maskImage: 'radial-gradient(circle, #000 37%, transparent 49%)',
              WebkitMaskImage: 'radial-gradient(circle, #000 37%, transparent 49%)',
            }}
          />
        </div>
        <div className="ambience-fog absolute -left-1/4 top-[36%] h-64 w-[150%] rounded-full bg-[radial-gradient(closest-side,rgba(169,195,232,0.10),transparent)]" />
        <div className="ambience-fog ambience-fog-slow absolute -right-1/4 bottom-[-4rem] h-72 w-[140%] rounded-full bg-[radial-gradient(closest-side,rgba(169,195,232,0.08),transparent)]" />
        <div
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage: [
              'radial-gradient(1px 1px at 8% 18%, rgba(232,237,247,0.9) 50%, transparent 51%)',
              'radial-gradient(1px 1px at 22% 9%, rgba(232,237,247,0.55) 50%, transparent 51%)',
              'radial-gradient(1.5px 1.5px at 78% 14%, rgba(232,237,247,0.7) 50%, transparent 51%)',
              'radial-gradient(1px 1px at 91% 27%, rgba(232,237,247,0.5) 50%, transparent 51%)',
              'radial-gradient(1px 1px at 12% 42%, rgba(232,237,247,0.4) 50%, transparent 51%)',
              'radial-gradient(1px 1px at 87% 46%, rgba(232,237,247,0.35) 50%, transparent 51%)',
              'radial-gradient(1.5px 1.5px at 64% 6%, rgba(232,237,247,0.6) 50%, transparent 51%)',
            ].join(', '),
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_38%,rgba(7,11,19,0.6)_100%)]" />
      </div>

      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <Moon aria-hidden className="h-4 w-4 fill-gold/15 text-gold/80" strokeWidth={1.25} />
          <span className="font-display text-[13px] tracking-[0.3em] text-gold/90 uppercase sm:text-base sm:tracking-[0.42em]">
            Nightfall
          </span>
        </Link>
        <nav className="flex items-center gap-1.5 text-sm sm:gap-2">
          <Link
            to="/roles"
            className="hidden px-3 py-2 text-[13px] text-white/60 transition hover:text-white sm:inline-flex"
          >
            {t('Roles', 'Vai trò')}
          </Link>
          <LangToggle compact className="shrink-0 whitespace-nowrap" />
          {session ? (
            <Link to="/menu" className={headerCta}>
              {t('Enter village', 'Vào làng')}
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="hidden px-3 py-2 text-[13px] text-white/60 transition hover:text-white sm:inline-flex"
              >
                {t('Sign in', 'Đăng nhập')}
              </Link>
              <Link to="/register" className={headerCta}>
                <span className="sm:hidden">{t('Sign up', 'Đăng ký')}</span>
                <span className="hidden sm:inline">{t('Create account', 'Tạo tài khoản')}</span>
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 pt-4 pb-14 sm:pb-20">
        <div className="flex w-full max-w-3xl flex-col items-center text-center">
          <Ornament />
          <p className="mt-7 text-[10px] font-medium tracking-[0.5em] text-gold/75 uppercase sm:text-[11px]">
            {t('A social deduction game', 'Trò chơi suy luận xã hội')}
          </p>
          <h1 className="mt-4 bg-gradient-to-b from-white via-[#f4ead2] to-[#c9a95f] bg-clip-text font-display text-[clamp(2.7rem,11vw,7.25rem)] leading-[0.95] font-bold tracking-[0.05em] text-transparent drop-shadow-[0_20px_60px_rgba(216,179,106,0.16)]">
            NIGHTFALL
          </h1>
          <p className="mt-6 max-w-lg text-balance text-[13px] leading-relaxed text-moonlight/75 sm:text-[15px]">
            {t(
              'Secret roles. A village under the moon. Trust no one until dawn.',
              'Vai trò bí mật. Một ngôi làng dưới ánh trăng. Đừng tin ai cho đến bình minh.',
            )}
          </p>

          <div className="mt-9 flex w-full max-w-sm flex-col items-stretch gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center">
            <Link to={session ? '/menu' : '/register'} className={primaryCta}>
              {session ? t('Continue to village', 'Tiếp tục vào làng') : t('Play now', 'Chơi ngay')}
              <ArrowRight
                aria-hidden
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
              />
            </Link>
            <Link to="/login" className={secondaryCta}>
              {t('I have an account', 'Tôi đã có tài khoản')}
            </Link>
          </div>

          <ul className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[10px] tracking-[0.22em] text-white/30 uppercase">
            {FACTS.map((fact, index) => (
              <li key={fact.en} className="flex items-center gap-3">
                {index > 0 && <span aria-hidden className="h-1 w-1 rounded-full bg-gold/40" />}
                <span>{t(fact.en, fact.vi)}</span>
              </li>
            ))}
          </ul>
        </div>

        <section className="mt-14 w-full max-w-4xl border-y border-white/[0.07] sm:mt-20">
          <ol className="grid divide-y divide-white/[0.07] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="flex items-start gap-4 px-2 py-5 sm:flex-col sm:items-center sm:gap-0 sm:px-8 sm:py-6 sm:text-center"
              >
                <span className="font-display text-[11px] tracking-[0.3em] text-gold/70 sm:text-xs">
                  {['I', 'II', 'III'][index]}
                </span>
                <div className="min-w-0 sm:mt-2">
                  <h2 className="font-display text-[13px] tracking-[0.14em] text-white/85 uppercase">
                    {t(step.title, step.titleVi)}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/45">
                    {t(step.body, step.bodyVi)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="relative z-10 px-5 pb-6 sm:px-8">
        <div className="mx-auto h-px w-full max-w-4xl bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        <p className="mt-5 text-center text-[10px] tracking-[0.28em] text-white/25 uppercase">
          {t('Pre-alpha · build 0.1', 'Tiền alpha · bản dựng 0.1')}
        </p>
      </footer>
    </div>
  )
}
