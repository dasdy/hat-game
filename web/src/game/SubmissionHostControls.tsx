import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import { allPlayersSubmitted, canHostCommands } from './connection'
import type { GameView } from './gameView'

interface SubmissionHostControlsProps {
  view: GameView
  connectionOffline: boolean
  onStartPlay: () => void
}

/**
 * Host-only start gating on the Submission stage: "Seal hat & start" once every
 * Player has submitted, or the "Start anyway" partial-seal path while stragglers
 * remain (partial seal keeps whatever Entries exist). Renders nothing for
 * non-Host seats.
 */
export default function SubmissionHostControls({
  view,
  connectionOffline,
  onStartPlay,
}: SubmissionHostControlsProps) {
  const { t } = useTranslation()
  const hostControls = canHostCommands(view)
  if (!hostControls) {
    return null
  }
  const rosterReady = allPlayersSubmitted(view)

  if (rosterReady) {
    return (
      <ChunkyButton
        className="rounded-2xl border-4 py-3.5 text-xl"
        disabled={connectionOffline}
        onClick={onStartPlay}
      >
        {t('flow.submission.startPlay')}
      </ChunkyButton>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-ink-muted text-center text-sm font-medium">
        {t('flow.submission.startPlayAnywayHint')}
      </p>
      <ChunkyButton
        variant="white"
        className="rounded-2xl border-4 py-2.5 text-base"
        disabled={connectionOffline}
        onClick={onStartPlay}
      >
        {t('flow.submission.startPlayAnyway')}
      </ChunkyButton>
    </div>
  )
}
