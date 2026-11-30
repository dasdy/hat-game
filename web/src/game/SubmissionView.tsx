import { useTranslation } from 'react-i18next'
import { canHostCommands, rosterSubmissionProgress } from './connection'
import type { GameView } from './gameView'
import HandoffPrompt from './HandoffPrompt'
import PlayLeaveButton from './play/PlayLeaveButton'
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

  const hostControls = canHostCommands(view)

  // One grid, two arrangements. On a phone it is a single column read top to bottom (your Entries,
  // the roster's progress, Leave) with the Host's start action pinned to the bottom of the screen;
  // from md up the progress and start action form a rail beside the Entries.
  return (
    <section className="flex min-h-full flex-col px-4 pt-14 sm:px-11 md:pt-9 md:pb-9">
      <div className="mb-5 text-center">
        <h1 className="text-3xl font-bold text-balance sm:text-4xl">
          {youName
            ? t('flow.submission.titleNamed', { name: youName, count: limit })
            : t('flow.submission.title', { count: limit })}
        </h1>
        <p className="text-ink-muted mt-1 text-base font-medium text-pretty">
          {t('flow.submission.subtitle')}
        </p>
      </div>

      <div className="mx-auto grid w-full max-w-[900px] flex-1 grid-cols-1 grid-rows-[auto_auto_auto_1fr] gap-5 md:flex-none md:grid-cols-[minmax(0,1fr)_15rem] md:grid-rows-none md:items-start md:gap-x-9 md:gap-y-3.5">
        <div className="flex min-w-0 md:row-span-2">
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
        </div>

        <div className="flex flex-col gap-3.5">
          <SubmissionProgress view={view} />
        </div>

        {hostControls && (
          <div className="border-ink bg-cream flex flex-col max-md:sticky max-md:bottom-0 max-md:z-20 max-md:order-4 max-md:-mx-4 max-md:self-end max-md:border-t-4 max-md:px-4 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-md:-mx-11 sm:max-md:px-11 md:bg-transparent">
            <SubmissionHostControls
              view={view}
              connectionOffline={connectionOffline}
              onStartPlay={() => {
                actions.startPlay()
              }}
            />
          </div>
        )}

        <div className="flex justify-end max-md:order-3 max-md:pb-6 md:col-span-2 md:mt-2.5">
          <PlayLeaveButton onLeave={onLeave} className="" />
        </div>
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
