import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { GameView } from '../gameView'
import { activeUnitColor } from '../scoreUnits'
import { teamColor } from '../teamColors'
import GameInfoDrawer from './GameInfoDrawer'
import PlayLeaveButton from './PlayLeaveButton'
import { roundLabel, ruleHintKey, ruleKeyForView } from './playUtils'

/**
 * The changeover between Turns (Team switch layout A, "color takeover"): the whole table turns
 * the incoming unit's color, so across a room or over a call the switch reads before anyone reads
 * a word. One paper card carries the unit, the Describer, and the action, so text never sits on a
 * toy color; the Team name is always written out, so the change is never shown by color alone.
 * The score sits in a bottom strip and Game info behind an ⓘ button.
 *
 * Both the local "pass the device" handoff and the online "waiting for X to start" panel render
 * inside it. PlayView skips its global Hat pill and floating info button for this screen.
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
  const units = isFFA
    ? view.players.map((player, index) => ({
        id: player.id,
        name: player.nickname,
        color: teamColor(index),
      }))
    : view.teams.map((team, index) => ({
        id: team.id,
        name: team.name,
        color: teamColor(index),
      }))

  return (
    <section
      className="flex min-h-full flex-col gap-5 px-4 pt-14 pb-6 transition-colors duration-500 motion-reduce:transition-none sm:px-8"
      style={{ background: activeUnitColor(view) }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="border-ink bg-toy-yellow text-ink rounded-full border-[3px] px-3 py-1 text-sm font-bold shadow-[3px_3px_0_#1a1a2e]">
          {roundLabel(view, t)}
        </span>
        <div className="flex items-center gap-2">
          <span className="border-ink rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold shadow-[3px_3px_0_#1a1a2e]">
            {t('flow.play.hatLeft', { count: view.hatSize })}
          </span>
          <GameInfoDrawer view={view} inline />
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center">
        <div className="border-ink flex w-full max-w-md flex-col items-center gap-4 rounded-[28px] border-[5px] bg-white px-6 py-7 text-center shadow-[8px_8px_0_#1a1a2e]">
          {!isFFA && activeTeam && (
            <div className="text-sm font-bold tracking-wide uppercase opacity-60">
              {t('flow.switch.unitTurn', { name: activeTeam.name })}
            </div>
          )}
          {children}
          <p className="border-ink/15 w-full border-t-2 border-dashed pt-3 text-sm font-medium opacity-60">
            {t(ruleHintKey(ruleKeyForView(view)))}
          </p>
        </div>
      </div>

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
      {onLeave && (
        <div className="flex justify-center">
          <PlayLeaveButton onLeave={onLeave} className="" />
        </div>
      )}
    </section>
  )
}
