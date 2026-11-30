import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { GameView } from '../gameView'
import { activeUnitColor, scoreUnits } from '../scoreUnits'
import { teamColor } from '../teamColors'
import GameInfoDrawer from './GameInfoDrawer'
import PlayLeaveButton from './PlayLeaveButton'
import { roundLabel, ruleHintKey, ruleKeyForView } from './playUtils'

/** The yellow pill at the top left of a changeover: the Round, or the stage before Play. */
export function ChangeoverPill({ children }: { children: ReactNode }) {
  return (
    <span className="border-ink bg-toy-yellow text-ink rounded-full border-[3px] px-3 py-1 text-sm font-bold shadow-[3px_3px_0_#1a1a2e]">
      {children}
    </span>
  )
}

/**
 * The "color takeover" frame every shared-device handoff uses: the whole table turns the incoming
 * unit's color and one paper card carries the text, so text never sits on a toy color. The slots
 * let the Turn changeover add Game chrome (pills, rule hint, score strip) and let the submission
 * handoff, which runs before Play, leave it out.
 */
export function ChangeoverFrame({
  color,
  topStart,
  topEnd,
  kicker,
  note,
  bottom,
  children,
  onLeave,
}: {
  color: string
  topStart?: ReactNode
  topEnd?: ReactNode
  /** Written-out unit name above the card body, so the change is never shown by color alone. */
  kicker?: ReactNode
  /** A dashed-rule footnote at the bottom of the card. */
  note?: ReactNode
  /** Content below the card, e.g. the score strip. */
  bottom?: ReactNode
  children: ReactNode
  onLeave?: () => void
}) {
  return (
    <section
      className="flex min-h-full flex-col gap-5 px-4 pt-14 pb-6 transition-colors duration-500 motion-reduce:transition-none sm:px-8"
      style={{ background: color }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {topStart ?? <span />}
        {/* ml-auto keeps the end group right-aligned when a long locale wraps it to its own row. */}
        {topEnd && <div className="ml-auto">{topEnd}</div>}
      </div>

      <div className="flex flex-1 items-center justify-center">
        <div className="border-ink flex w-full max-w-md flex-col items-center gap-4 rounded-[28px] border-[5px] bg-white px-6 py-7 text-center shadow-[9px_9px_0_#1a1a2e]">
          {kicker && (
            <div className="text-ink-muted text-sm font-bold tracking-wide uppercase">
              {kicker}
            </div>
          )}
          {children}
          {note && (
            <p className="border-ink/15 text-ink-muted w-full border-t-2 border-dashed pt-3 text-sm font-medium">
              {note}
            </p>
          )}
        </div>
      </div>

      {bottom}
      {onLeave && (
        <div className="flex justify-center">
          <PlayLeaveButton onLeave={onLeave} className="" />
        </div>
      )}
    </section>
  )
}

/**
 * The changeover between Turns (Team switch layout A): the color takeover over the incoming unit's
 * color, with the Round and Hat pills, the Team name written out, the Round's rule hint, and the
 * score in a bottom strip. Game info sits behind an ⓘ button.
 *
 * The local "pass the device" handoff (before a Turn and before the recap) and the online "waiting
 * for X to start" panel render inside it. PlayView skips its global Hat pill and floating info
 * button for this screen.
 */
export default function TurnChangeover({
  view,
  children,
  onLeave,
}: {
  view: GameView
  children: ReactNode
  onLeave?: () => void
}) {
  const { t } = useTranslation()
  const isFFA = view.playFormat === 'freeForAll'
  const activeTeam = view.teams.find((team) => team.id === view.turn?.teamId)
  const activeUnitId = isFFA ? view.turn?.describerId : view.turn?.teamId
  const units = scoreUnits(view).map((unit, index) => ({
    ...unit,
    color: teamColor(index),
  }))

  return (
    <ChangeoverFrame
      color={activeUnitColor(view)}
      topStart={<ChangeoverPill>{roundLabel(view, t)}</ChangeoverPill>}
      topEnd={
        <div className="flex items-center gap-2">
          <span className="border-ink rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold shadow-[3px_3px_0_#1a1a2e]">
            {t('flow.play.hatLeft', { count: view.hatSize })}
          </span>
          <GameInfoDrawer view={view} trigger="pill" allWidths />
        </div>
      }
      kicker={
        !isFFA && activeTeam
          ? t('flow.switch.unitTurn', { name: activeTeam.name })
          : undefined
      }
      note={t(ruleHintKey(ruleKeyForView(view)))}
      bottom={
        <ul
          aria-label={t('flow.recap.runningScore')}
          className="flex flex-wrap justify-center gap-2"
        >
          {units.map((unit) => (
            <li
              key={unit.id}
              className={`border-ink flex items-center gap-2 rounded-full border-[3px] bg-white px-3 py-1 text-sm font-semibold ${
                unit.id === activeUnitId ? 'shadow-[3px_3px_0_#1a1a2e]' : ''
              }`}
            >
              <span
                aria-hidden
                className="border-ink h-3 w-3 rounded-full border-2"
                style={{ background: unit.color }}
              />
              {unit.name}
              <b className="tabular-nums">{view.scores[unit.id] ?? 0}</b>
            </li>
          ))}
        </ul>
      }
      onLeave={onLeave}
    >
      {children}
    </ChangeoverFrame>
  )
}
