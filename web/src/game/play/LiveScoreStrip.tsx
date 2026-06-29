import { useTranslation } from 'react-i18next'
import { Sticker } from '../../ui/primitives'
import type { GameView } from '../connection'
import type { TurnWire } from '../protocol'
import { activeTeamForTurn } from './playUtils'

interface LiveScoreStripProps {
  view: GameView
  turn?: TurnWire
  variant: 'awaiting' | 'inTurn'
  isFFA: boolean
  isGuesser?: boolean
}

function TeamVsRow({
  activeTeam,
  opponent,
  scores,
}: {
  activeTeam: { id: string; name: string }
  opponent: { id: string; name: string }
  scores: Record<string, number>
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-3.5">
      <div className="border-ink bg-toy-blue rounded-2xl border-4 px-6 py-2.5 text-[22px] font-bold text-white">
        {activeTeam.name} {scores[activeTeam.id] ?? 0}
      </div>
      <div className="text-lg font-bold opacity-40">{t('flow.play.vs')}</div>
      <div className="border-ink rounded-2xl border-4 bg-white px-6 py-2.5 text-[22px] font-bold opacity-60">
        {opponent.name} {scores[opponent.id] ?? 0}
      </div>
    </div>
  )
}

function ScoreStickers({
  units,
  scores,
}: {
  units: { id: string; name: string; active: boolean }[]
  scores: Record<string, number>
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {units.map((unit) => (
        <Sticker
          key={unit.id}
          className={`px-4 py-2 ${unit.active ? 'ring-toy-green ring-4' : ''}`}
        >
          <span className="mr-2 text-base font-bold">{unit.name}</span>
          <span className="text-xl font-bold tabular-nums">
            {scores[unit.id] ?? 0}
          </span>
        </Sticker>
      ))}
    </div>
  )
}

export default function LiveScoreStrip({
  view,
  turn,
  variant,
  isFFA,
  isGuesser = false,
}: LiveScoreStripProps) {
  if (isFFA) {
    const units = [...view.players]
      .sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0))
      .map((player) => ({
        id: player.id,
        name: player.nickname,
        active: player.id === view.turn?.describerId,
      }))
    return <ScoreStickers units={units} scores={view.scores} />
  }

  if (variant === 'inTurn') {
    if (!turn || !isGuesser) {
      return null
    }
    const opponent = view.teams.find((team) => team.id !== turn.teamId)
    const activeTeam = activeTeamForTurn(view, turn)
    if (opponent && activeTeam) {
      return (
        <TeamVsRow
          activeTeam={activeTeam}
          opponent={opponent}
          scores={view.scores}
        />
      )
    }
    return null
  }

  const units = view.teams.map((team) => ({
    id: team.id,
    name: team.name,
    active: team.id === view.turn?.teamId,
  }))
  return <ScoreStickers units={units} scores={view.scores} />
}
