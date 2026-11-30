import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import SystemScreen from '../components/SystemScreen'
import { ChunkyButton } from '../ui/primitives'
import { canHostCommands } from './gameView'
import { StatCallouts } from './StatCallouts'
import { scoreUnits, type ScoreUnit } from './scoreUnits'
import { teamColor } from './teamColors'
import type { GameView } from './gameView'

interface FinishedViewProps {
  view: GameView
  onLeave: () => void
  /** Host-only: send the Game back to the lobby with the same roster and settings. */
  onRematch?: () => void
}

/**
 * How long a sent rematch keeps its button disabled. The reset replaces this screen when it
 * lands; if it never does (offline, or the Host role moved), the button comes back.
 */
const REMATCH_PENDING_MS = 4000

/** The podium shows the top three; the Round table below always lists every unit. */
const PODIUM_SIZE = 3
const PODIUM_MAX_HEIGHT = 200
/** The shortest bar still holds its score inside the border, at the largest (sm) text size. */
const PODIUM_MIN_HEIGHT = 88

interface RankedUnit extends ScoreUnit {
  color: string
  total: number
}

/**
 * FinishedView renders the end-of-game screen (Win layout A, "podium with an awards shelf"): one
 * headline, a podium of the top three units with their Players on it, a labeled per-Round table
 * for everyone, and the awards beside it. Identity colors follow roster order, so a Team keeps
 * the color it played under all Game (the same rule as the intermission and running score).
 */
export default function FinishedView({
  view,
  onLeave,
  onRematch,
}: FinishedViewProps) {
  const { t } = useTranslation()
  const board = view.scoreboard
  const [rematchPending, setRematchPending] = useState(false)

  useEffect(() => {
    if (!rematchPending) {
      return
    }
    const timer = setTimeout(() => {
      setRematchPending(false)
    }, REMATCH_PENDING_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [rematchPending])

  if (!board) {
    return <SystemScreen title={t('flow.play.loading')} />
  }

  const isFFA = view.playFormat === 'freeForAll'
  const ranked: RankedUnit[] = scoreUnits(view)
    .map((unit, index) => ({
      ...unit,
      color: teamColor(index),
      total: board.cumulative[unit.id] ?? 0,
    }))
    .sort((a, b) => b.total - a.total)
  const winnerNames = board.winners.map(
    (id) => ranked.find((unit) => unit.id === id)?.name ?? id,
  )
  const podium = ranked.slice(0, PODIUM_SIZE)
  const maxTotal = Math.max(1, ...podium.map((unit) => unit.total))
  const rounds = board.perRound.map((_, index) => index + 1)
  const hasStats = (view.stats?.callouts.length ?? 0) > 0
  const canRematch = onRematch !== undefined && canHostCommands(view)
  const hostName =
    view.players.find((player) => player.id === view.hostId)?.nickname ?? ''

  return (
    <section className="mx-auto flex min-h-full w-full max-w-6xl flex-col items-center gap-8 px-4 pt-14 pb-10 sm:px-8">
      <header className="flex flex-col items-center gap-1 text-center">
        <div className="text-ink-muted text-base font-semibold">
          {t('flow.finished.title')}
        </div>
        <h1 className="text-[34px] leading-tight font-bold text-balance sm:text-[44px]">
          {winnerNames.length > 1
            ? t('flow.finished.coWinners', { teams: winnerNames.join(' & ') })
            : t('flow.finished.winner', { team: winnerNames[0] ?? '' })}
        </h1>
      </header>

      <div
        className={`grid w-full gap-x-10 gap-y-8 ${hasStats ? 'lg:grid-cols-2' : 'max-w-xl'}`}
      >
        <div className="flex min-w-0 flex-col gap-5">
          <ol className="flex items-end justify-center gap-3 sm:gap-4">
            {podium.map((unit) => {
              const isWinner = board.winners.includes(unit.id)
              // Scale above the floor rather than clamping to it, so a zero still reads as a
              // block that holds its number and the bars stay ordered by score.
              const height =
                PODIUM_MIN_HEIGHT +
                (Math.max(0, unit.total) / maxTotal) *
                  (PODIUM_MAX_HEIGHT - PODIUM_MIN_HEIGHT)
              return (
                <li
                  key={unit.id}
                  className="flex max-w-[170px] min-w-0 flex-1 flex-col items-center gap-2"
                >
                  {unit.chips && unit.chips.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1">
                      {unit.chips.map((chip) => (
                        <span
                          key={chip.id}
                          className="border-ink max-w-full truncate rounded-lg border-2 bg-white px-1.5 py-0.5 text-[13px] font-semibold"
                        >
                          {chip.text}
                        </span>
                      ))}
                    </div>
                  )}
                  <div
                    className={`border-ink text-ink flex w-full items-start justify-center rounded-[18px] border-[5px] pt-3 text-4xl font-bold tabular-nums sm:text-5xl ${
                      isWinner
                        ? 'shadow-[6px_6px_0_#1a1a2e]'
                        : 'shadow-[4px_4px_0_#1a1a2e]'
                    }`}
                    style={{ background: unit.color, height }}
                  >
                    {unit.total}
                  </div>
                  <div className="w-full truncate text-center text-lg font-bold sm:text-[22px]">
                    {unit.name}
                  </div>
                </li>
              )
            })}
          </ol>

          <div className="border-ink overflow-x-auto rounded-[18px] border-4 bg-white shadow-[4px_4px_0_#1a1a2e]">
            <table className="w-full text-center text-base tabular-nums">
              <caption className="sr-only">
                {t('flow.finished.roundTable')}
              </caption>
              <thead>
                <tr className="text-ink-muted text-sm font-semibold">
                  <th scope="col" className="px-3 py-2 text-left">
                    {isFFA
                      ? t('flow.finished.player')
                      : t('flow.finished.team')}
                  </th>
                  {rounds.map((round) => (
                    <th key={round} scope="col" className="px-2 py-2">
                      {t('flow.finished.roundShort', { round })}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2 text-right">
                    {t('flow.finished.total')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((unit) => (
                  <tr key={unit.id} className="border-ink/10 border-t-2">
                    <th
                      scope="row"
                      className="max-w-[10rem] px-3 py-2 text-left font-bold"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden
                          className="border-ink h-3.5 w-3.5 shrink-0 rounded-full border-2"
                          style={{ background: unit.color }}
                        />
                        <span className="truncate">{unit.name}</span>
                      </span>
                    </th>
                    {board.perRound.map((round, index) => (
                      <td key={index} className="px-2 py-2 font-semibold">
                        {round[unit.id] ?? 0}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-lg font-bold">
                      {unit.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <StatCallouts
          callouts={view.stats?.callouts ?? []}
          players={view.players}
        />
      </div>

      <div className="flex flex-col items-center gap-4">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-4">
          {canRematch && (
            <ChunkyButton
              className="px-12 text-2xl"
              disabled={rematchPending}
              onClick={() => {
                setRematchPending(true)
                onRematch()
              }}
            >
              {t('flow.finished.rematch')}
            </ChunkyButton>
          )}
          <ChunkyButton
            variant="white"
            className="px-10 py-3"
            onClick={onLeave}
          >
            {t('flow.lobby.leave')}
          </ChunkyButton>
        </div>
        {(canRematch || hostName) && (
          <p className="text-ink-muted max-w-md text-center text-base font-semibold text-balance">
            {canRematch
              ? t('flow.finished.rematchHint')
              : t('flow.finished.rematchWaiting', { host: hostName })}
          </p>
        )}
      </div>
    </section>
  )
}
