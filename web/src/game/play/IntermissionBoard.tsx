import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../../ui/primitives'
import type { GameView } from '../connection'
import { ScoreColumn } from '../ScoreColumn'
import { teamColor } from '../teamColors'
import { useCountdown } from './playUtils'

export default function IntermissionBoard({
  view,
  deadline,
  actionsDisabled = false,
  onStartNextRound,
}: {
  view: GameView
  deadline: number
  actionsDisabled?: boolean
  onStartNextRound: () => void
}) {
  const { t } = useTranslation()
  const remaining = useCountdown(deadline, view.clockOffsetMs)
  const finishedRound = view.round
  const subtotals = view.roundScores[finishedRound - 1] ?? {}
  const isFFA = view.playFormat === 'freeForAll'

  const units = isFFA
    ? view.players.map((player, index) => ({
        id: player.id,
        name: player.nickname,
        color: teamColor(index),
        score: view.scores[player.id] ?? 0,
        roundScore: subtotals[player.id] ?? 0,
        chips: undefined,
      }))
    : view.teams.map((team, index) => ({
        id: team.id,
        name: team.name,
        color: teamColor(index),
        score: view.scores[team.id] ?? 0,
        roundScore: subtotals[team.id] ?? 0,
        chips: view.players
          .filter((player) => player.teamId === team.id)
          .map((player) => ({
            id: player.id,
            text: player.nickname,
          })),
      }))

  const maxRoundScore = Math.max(1, ...units.map((u) => u.roundScore))
  const maxHeight = 200

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-8 py-9 text-center">
      <div>
        <div className="text-[17px] font-semibold opacity-50">
          {t('flow.intermission.complete', { round: finishedRound })}
        </div>
        <h2 className="text-[42px] font-bold">
          {t('flow.intermission.heading')}
        </h2>
      </div>
      <div className="flex flex-wrap items-end justify-center gap-[22px]">
        {units.map((unit) => (
          <ScoreColumn
            key={unit.id}
            label={unit.name}
            color={unit.color}
            score={unit.roundScore}
            height={Math.max(72, (unit.roundScore / maxRoundScore) * maxHeight)}
            chips={unit.chips}
          />
        ))}
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="text-4xl font-bold tabular-nums">{remaining}</div>
        <div className="text-sm font-semibold opacity-55">
          {t('flow.play.nextRoundIn')}
        </div>
      </div>
      <ChunkyButton
        onClick={onStartNextRound}
        disabled={actionsDisabled}
        className="px-10 py-4 text-xl"
      >
        {t('flow.play.startNextRound')}
      </ChunkyButton>
      <div className="border-ink bg-cream rounded-2xl border-4 px-6 py-2.5 text-base font-semibold">
        {t('flow.intermission.allBack', { count: view.hatSize })}
      </div>
    </section>
  )
}
