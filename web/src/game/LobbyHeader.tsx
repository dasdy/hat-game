import { useTranslation } from 'react-i18next'
import type { GameStatus } from './useGame'

interface LobbyHeaderProps {
  status: GameStatus
  isFFA: boolean
  hintMovingName?: string
  autoSelectPlayer: boolean
}

/** The board's title line: "Lobby" and the one instruction for what to do next. */
export default function LobbyHeader({
  status,
  isFFA,
  hintMovingName,
  autoSelectPlayer,
}: LobbyHeaderProps) {
  const { t } = useTranslation()

  let hint: string
  if (status === 'closed') {
    hint = t('flow.lobby.disconnected')
  } else if (isFFA) {
    hint = t('flow.lobby.hintFFA')
  } else if (hintMovingName && !autoSelectPlayer) {
    hint = t('flow.lobby.hintMoving', { name: hintMovingName })
  } else if (autoSelectPlayer) {
    hint = t('flow.lobby.hintPickTeam')
  } else {
    hint = t('flow.lobby.hintIdle')
  }

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
      <p className="text-base font-medium text-balance opacity-60">{hint}</p>
    </div>
  )
}
