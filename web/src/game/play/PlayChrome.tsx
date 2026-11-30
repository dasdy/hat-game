import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useClaimLanguageSlot } from '../../components/languageSlotContext'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import type { GameView } from '../gameView'
import GameInfoDrawer from './GameInfoDrawer'
import { roundLabel } from './playUtils'

/**
 * The play top bar: the Round, the Hat count, and the language switcher on one row. It sits in the
 * flow at the top of the play column and sticks there as the screen scrolls. It replaces the fixed
 * Hat pill (issue 74) and the corner language switcher, which floated over the Round and role
 * pills on a phone. The Hat count is still the single always-visible readout: it is
 * `view.hatSize` only and never reveals an Entry (ADR 0002).
 */
export function PlayTopBar({ view }: { view: GameView }) {
  const { t } = useTranslation()
  useClaimLanguageSlot()

  return (
    <header className="border-ink bg-cream sticky top-0 z-30 flex shrink-0 items-center gap-2 border-b-4 px-4 py-2.5 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]">
      <span className="border-ink bg-toy-yellow text-ink min-w-0 truncate rounded-full border-[3px] px-3 py-1 text-sm font-bold">
        {roundLabel(view, t)}
      </span>
      <span className="border-ink shrink-0 rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold whitespace-nowrap tabular-nums">
        {t('flow.play.hatLeft', { count: view.hatSize })}
      </span>
      <div className="ml-auto shrink-0 py-1 pl-1">
        <LanguageSwitcher />
      </div>
    </header>
  )
}

/**
 * The play dock: pinned to the bottom of the play column, it holds the screen's actions (Got it
 * and Discard for the Describer) with a square Game info button at its end, where the floating
 * info pill used to cover Discard. Screens with no actions get a dock with the labelled info pill
 * alone, and on lg+, where the sidebar shows Game info inline, that dock disappears.
 */
export function PlayDock({
  view,
  children,
  initialInfoOpen,
  infoAllWidths = false,
}: {
  view: GameView
  children?: ReactNode
  initialInfoOpen?: boolean
  /** Screens without the lg+ sidebar (the drawing easel) keep the info button on every width. */
  infoAllWidths?: boolean
}) {
  const hasActions = Boolean(children)
  return (
    <div
      className={`border-ink bg-cream sticky bottom-0 z-30 shrink-0 border-t-4 px-3 pt-3 pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] ${
        hasActions || infoAllWidths ? '' : 'lg:hidden'
      }`}
    >
      <div
        className={`mx-auto flex w-full max-w-xl items-stretch gap-3 ${hasActions ? '' : 'justify-end'}`}
      >
        {hasActions && <div className="min-w-0 flex-1">{children}</div>}
        <GameInfoDrawer
          view={view}
          trigger={hasActions ? 'icon' : 'pill'}
          allWidths={infoAllWidths}
          initialOpen={initialInfoOpen}
        />
      </div>
    </div>
  )
}
