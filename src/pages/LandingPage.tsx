import { Link } from 'react-router-dom'
import { LangToggle } from '../components/ui/LangToggle'
import { useT } from '../lib/lang'
import { useAuthStore } from '../stores/authStore'

const ctaBase =
  'inline-flex items-center justify-center rounded-lg px-6 py-3 text-sm font-medium tracking-wide transition'

export function LandingPage() {
  const t = useT()
  const session = useAuthStore((s) => s.session)

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <Link to="/roles" className="px-3 py-2 text-white/70 transition hover:text-white">
            {t('Roles', 'Vai trò')}
          </Link>
          <LangToggle />
          {session ? (
            <Link
              to="/menu"
              className="rounded-lg bg-gold px-4 py-2 font-medium text-midnight transition hover:brightness-110"
            >
              {t('Enter village', 'Vào làng')}
            </Link>
          ) : (
            <>
              <Link to="/login" className="px-3 py-2 text-white/70 transition hover:text-white">
                {t('Sign in', 'Đăng nhập')}
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-gold px-4 py-2 font-medium text-midnight transition hover:brightness-110"
              >
                {t('Create account', 'Tạo tài khoản')}
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 pb-20 text-center">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 h-[28rem] w-[28rem] rounded-full bg-moonlight/10 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-48 h-[24rem] w-[24rem] rounded-full bg-crimson/10 blur-3xl"
        />

        <p className="font-display text-xs tracking-[0.55em] text-gold/80 uppercase">
          {t('A social deduction game', 'Trò chơi suy luận xã hội')}
        </p>
        <h1 className="mt-6 font-display text-6xl font-bold tracking-wide text-white sm:text-8xl">
          NIGHTFALL
        </h1>
        <p className="mt-6 max-w-xl text-sm leading-relaxed text-moonlight/80 sm:text-base">
          {t(
            'Secret roles. A village under the moon. Trust no one until dawn.',
            'Vai trò bí mật. Một ngôi làng dưới ánh trăng. Đừng tin ai cho đến bình minh.',
          )}
        </p>

        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Link
            to={session ? '/menu' : '/register'}
            className={`${ctaBase} bg-gold text-midnight shadow-[0_0_32px_-8px_rgba(216,179,106,0.6)] hover:brightness-110`}
          >
            {session ? t('Continue to village', 'Tiếp tục vào làng') : t('Play now', 'Chơi ngay')}
          </Link>
          <Link
            to="/login"
            className={`${ctaBase} border border-white/15 bg-white/[0.03] text-white/85 hover:border-white/30 hover:bg-white/[0.06]`}
          >
            {t('I have an account', 'Tôi đã có tài khoản')}
          </Link>
        </div>

        <section className="mt-20 grid w-full max-w-3xl gap-4 text-left sm:grid-cols-3">
          {[
            {
              title: '34+ roles',
              titleVi: 'Hơn 34 vai trò',
              body: 'Village, werewolf, neutral and independent factions with unique abilities.',
              bodyVi: 'Phe Làng, Ma sói, trung lập và độc lập với những kỹ năng riêng.',
            },
            {
              title: 'Night & day',
              titleVi: 'Đêm & ngày',
              body: 'Automated cycles: private night actions, debate by day, then the vote.',
              bodyVi: 'Chu kỳ tự động: hành động đêm riêng tư, tranh luận ban ngày, rồi bỏ phiếu.',
            },
            {
              title: 'No moderator',
              titleVi: 'Không cần quản trò',
              body: 'A deterministic game master runs every match — no human host required.',
              bodyVi: 'Quản trò tự động điều hành mọi ván — không cần người thật.',
            },
          ].map((card) => (
            <article
              key={card.title}
              className="rounded-xl border border-white/8 bg-white/[0.03] p-5 backdrop-blur-sm"
            >
              <h2 className="font-display text-base text-gold">{t(card.title, card.titleVi)}</h2>
              <p className="mt-2 text-xs leading-relaxed text-white/55">{t(card.body, card.bodyVi)}</p>
            </article>
          ))}
        </section>
      </main>

      <footer className="pb-6 text-center text-[11px] tracking-wide text-white/25">
        {t('Pre-alpha · build 0.1', 'Tiền alpha · bản dựng 0.1')}
      </footer>
    </div>
  )
}
