import { useTranslation } from 'react-i18next'
import { Sticker } from '../ui/primitives'
import { rosterSubmissionProgress } from './connection'
import type { GameView } from './gameView'

interface SubmissionProgressProps {
  view: GameView
}

/**
 * The right-hand sidebar of the Submission stage: the Player's own entry count
 * plus roster-wide progress and the "waiting on all" prompt (issue 66). Reads
 * everything it needs off the GameView so the parent stays a thin orchestrator.
 */
export default function SubmissionProgress({ view }: SubmissionProgressProps) {
  const { t } = useTranslation()
  const limit = view.entriesPerPlayer
  const myCount = view.myEntries.length
  const progress =
    view.stage === 'submission'
      ? rosterSubmissionProgress(view.players, view.submissionProgress)
      : view.submissionProgress
  const progressPct =
    progress && progress.totalPlayers > 0
      ? Math.round((progress.doneCount / progress.totalPlayers) * 100)
      : 0

  // Everyone still owing Entries, in roster order (progress.players follows the
  // roster), so the prompt lists all pending Players and doesn't jump on re-render.
  const waiting = (progress?.players ?? [])
    .filter((player) => !player.done && player.playerId !== view.youId)
    .map((player) => ({
      id: player.playerId,
      name: view.players.find(
        (rosterPlayer) => rosterPlayer.id === player.playerId,
      )?.nickname,
    }))
    .filter((player): player is { id: string; name: string } =>
      Boolean(player.name),
    )

  return (
    <>
      <Sticker className="p-4 text-center">
        <div className="text-3xl font-bold">
          {myCount} / {limit}
        </div>
        <div className="text-ink-muted text-sm font-medium">
          {t('flow.submission.yourEntriesIn')}
        </div>
      </Sticker>

      {progress && (
        <Sticker className="p-4">
          <div className="text-ink-muted mb-2 text-sm font-bold">
            {t('flow.submission.playersDone')}
          </div>
          <div className="flex items-center gap-2">
            <div className="border-ink bg-cream h-2.5 flex-1 overflow-hidden rounded-full border-2">
              <div
                className="bg-toy-green h-full"
                style={{ width: `${String(progressPct)}%` }}
              />
            </div>
            <span className="text-base font-bold">
              {progress.doneCount}/{progress.totalPlayers}
            </span>
          </div>
          {waiting.length === 1 && (
            <p className="text-ink-muted mt-2 flex items-center gap-1.5 text-sm font-medium">
              {t('flow.submission.waitingOn', { name: waiting[0].name })}
              <WritingDots />
            </p>
          )}

          {waiting.length > 1 && (
            <div className="mt-2">
              <p className="text-ink-muted flex items-center gap-1.5 text-sm font-bold">
                {t('flow.submission.waitingOnMany', {
                  count: waiting.length,
                })}
                <WritingDots />
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {waiting.map((player) => (
                  <span
                    key={player.id}
                    className="border-ink rounded-full border-2 bg-white px-2.5 py-0.5 text-[13px] font-semibold"
                  >
                    {player.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Sticker>
      )}
    </>
  )
}

/** Live "still writing" typing indicator — three bobbing dots (decorative; respects reduced motion). */
function WritingDots() {
  return (
    <span
      className="writing-dots inline-flex items-center gap-[3px]"
      aria-hidden="true"
    >
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full" />
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full [animation-delay:0.2s]" />
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full [animation-delay:0.4s]" />
    </span>
  )
}
