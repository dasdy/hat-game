import { useTranslation } from 'react-i18next'
import { rosterSubmissionProgress } from './connection'
import type { GameView } from './gameView'
import HandoffPrompt from './HandoffPrompt'
import { ChangeoverFrame, ChangeoverPill } from './play/TurnChangeover'
import { playerUnitColor } from './scoreUnits'
import SubmissionEntries from './SubmissionEntries'
import SubmissionHostControls from './SubmissionHostControls'
import SubmissionProgress from './SubmissionProgress'
import type { GameActions } from './useGame'

interface SubmissionViewProps {
  view: GameView
  actions: GameActions
  connectionOffline?: boolean
  onLeave: () => void
}

export default function SubmissionView({
  view,
  actions,
  connectionOffline = false,
  onLeave,
}: SubmissionViewProps) {
  const { t } = useTranslation()
  const limit = view.entriesPerPlayer
  const youName = view.players.find(
    (player) => player.id === view.youId,
  )?.nickname

  const submissionHandoffId = submissionHandoffTarget(view)
  if (submissionHandoffId) {
    const next = view.players.find(
      (player) => player.id === submissionHandoffId,
    )
    const team =
      view.playFormat === 'freeForAll'
        ? undefined
        : view.teams.find((candidate) => candidate.id === next?.teamId)
    const color = playerUnitColor(view, submissionHandoffId)
    return (
      <ChangeoverFrame
        color={color}
        topStart={
          <ChangeoverPill>
            {t('flow.submission.title', { count: limit })}
          </ChangeoverPill>
        }
        kicker={team?.name}
      >
        <HandoffPrompt
          playerName={next?.nickname ?? ''}
          avatarColor={color}
          onConfirm={() => {
            actions.activatePlayer(submissionHandoffId)
          }}
        />
      </ChangeoverFrame>
    )
  }

  return (
    <section className="min-h-full px-11 py-9">
      <div className="mb-5 text-center">
        <h1 className="text-4xl font-bold">
          {youName
            ? t('flow.submission.titleNamed', { name: youName, count: limit })
            : t('flow.submission.title', { count: limit })}
        </h1>
        <p className="mt-1 text-base font-medium opacity-60">
          {t('flow.submission.subtitle')}
        </p>
      </div>

      <div className="mx-auto flex w-full max-w-[900px] items-start gap-9">
        <SubmissionEntries
          entries={view.myEntries}
          limit={limit}
          connectionOffline={connectionOffline}
          onSubmit={(text) => {
            actions.submitEntry(text)
          }}
          onEdit={(id, text) => {
            actions.editEntry(id, text)
          }}
          onRemove={(id) => {
            actions.removeEntry(id)
          }}
        />

        <div className="flex w-60 flex-none flex-col gap-3.5">
          <SubmissionProgress view={view} />

          <SubmissionHostControls
            view={view}
            connectionOffline={connectionOffline}
            onStartPlay={() => {
              actions.startPlay()
            }}
          />
        </div>
      </div>

      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={onLeave}
          className="text-base font-semibold underline opacity-60"
        >
          {t('flow.lobby.leave')}
        </button>
      </div>
    </section>
  )
}

function submissionHandoffTarget(view: GameView): string | null {
  if (view.seatedPlayerIds.length <= 1) {
    return null
  }
  const progress =
    view.stage === 'submission'
      ? rosterSubmissionProgress(view.players, view.submissionProgress)
      : view.submissionProgress
  if (!progress) {
    return null
  }
  const active = view.youId
  const activeProgress = progress.players.find(
    (player) => player.playerId === active,
  )
  if (!activeProgress?.done) {
    return null
  }
  for (const playerId of view.seatedPlayerIds) {
    const playerProgress = progress.players.find(
      (player) => player.playerId === playerId,
    )
    if (playerProgress && !playerProgress.done && playerId !== active) {
      return playerId
    }
  }
  return null
}
