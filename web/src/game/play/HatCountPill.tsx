import { useTranslation } from 'react-i18next'
import type { GameView } from '../gameView'

/**
 * HatCountPill is the single, always-visible Entries-remaining-in-the-Hat readout (issue 74). It is
 * mounted once in PlayView so it stays in the exact same spot (fixed top-center) across every Play
 * sub-state and Round, up until the Game is over. The count is non-secret; it never reveals the
 * Entries themselves (ADR 0002) — only `view.hatSize`, which is authoritative in both engines.
 *
 * `z-30` matches the info-drawer trigger so the drawer's scrim (`z-40`) covers it while the drawer
 * is open.
 */
export default function HatCountPill({ view }: { view: GameView }) {
  const { t } = useTranslation()
  return (
    <div className="pointer-events-none fixed top-4 left-1/2 z-30 -translate-x-1/2">
      <span className="border-ink rounded-full border-4 bg-white px-[18px] py-1.5 text-lg font-bold shadow-[3px_3px_0_#1a1a2e]">
        {t('flow.play.hatLeft', { count: view.hatSize })}
      </span>
    </div>
  )
}
