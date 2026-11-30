import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../../ui/primitives'
import type { GameView } from '../gameView'
import { activeUnitColor } from '../scoreUnits'
import TurnChangeover from './TurnChangeover'

function AwaitingStart({
  isDescriber,
  describerName,
  teamName,
  isFFA,
  hatEmpty,
  carrySeconds,
  actionsDisabled = false,
  onStart,
}: {
  isDescriber: boolean
  describerName: string
  teamName: string
  isFFA: boolean
  hatEmpty: boolean
  /** Set only for a Round carry-over (issue 75): the leftover seconds the resumed Turn will run. */
  carrySeconds?: number
  actionsDisabled?: boolean
  onStart: () => void
}) {
  const { t } = useTranslation()
  if (hatEmpty) {
    return (
      <p className="text-ink-muted text-center text-lg font-semibold">
        {t('flow.play.hatEmpty')}
      </p>
    )
  }
  // Round carry-over (issue 75, ADR 0016): the same unit keeps describing into the new Round with
  // the time it had left. Tell players the Round is planned, who keeps describing, and how long.
  if (carrySeconds != null) {
    return (
      <>
        <p className="text-ink-muted text-center text-base font-medium">
          {t('flow.play.carryHeading')}
        </p>
        {isDescriber ? (
          <>
            <p className="text-center text-lg font-semibold">
              {t('flow.play.carryYouDescribe', { seconds: carrySeconds })}
            </p>
            <ChunkyButton
              className="px-10 py-4"
              disabled={actionsDisabled}
              onClick={onStart}
            >
              {t('flow.play.resumeTurn', { seconds: carrySeconds })}
            </ChunkyButton>
          </>
        ) : (
          <p className="text-ink-muted text-center text-lg font-semibold">
            {t('flow.play.carryDescriberContinues', {
              name: describerName,
              seconds: carrySeconds,
            })}
          </p>
        )}
      </>
    )
  }
  if (isDescriber) {
    return (
      <>
        <p className="text-ink-muted text-center text-lg font-semibold">
          {isFFA
            ? t('flow.play.youDescribeFFA')
            : t('flow.play.youDescribeFor', { team: teamName })}
        </p>
        <ChunkyButton
          className="px-10 py-4"
          disabled={actionsDisabled}
          onClick={onStart}
        >
          {t('flow.play.startTurn')}
        </ChunkyButton>
      </>
    )
  }
  return (
    <p className="text-ink-muted text-center text-lg font-semibold">
      {isFFA
        ? t('flow.play.waitingForStartFFA', { name: describerName })
        : t('flow.play.waitingForStart', {
            name: describerName,
            team: teamName,
          })}
    </p>
  )
}

/**
 * The online "waiting for X to start" changeover (Team switch layout A): the incoming Describer on
 * the paper card over their unit's color, with Start for the Describer and the waiting note for
 * everyone else.
 */
export default function AwaitingStartPanel({
  view,
  isDescriber,
  describerName,
  teamName,
  isFFA,
  actionsDisabled = false,
  onStart,
  onLeave,
}: {
  view: GameView
  isDescriber: boolean
  describerName: string
  teamName: string
  isFFA: boolean
  actionsDisabled?: boolean
  onStart: () => void
  onLeave: () => void
}) {
  // A pending Round carry-over (issue 75) rides on the awaitingStart Turn as carryRemainingMs; show
  // it as whole seconds so the splash can announce the resumed Turn's remaining time.
  const carryMs = view.turn?.carryRemainingMs
  const carrySeconds =
    carryMs != null && carryMs > 0 ? Math.ceil(carryMs / 1000) : undefined

  return (
    <TurnChangeover view={view} onLeave={onLeave}>
      <div
        aria-hidden
        className="border-ink text-ink flex h-16 w-16 items-center justify-center rounded-full border-[5px] text-2xl font-bold shadow-[6px_6px_0_#1a1a2e]"
        style={{ background: activeUnitColor(view) }}
      >
        {describerName.charAt(0).toUpperCase()}
      </div>
      <h2 className="text-4xl leading-tight font-bold break-words">
        {describerName}
      </h2>
      <div className="flex w-full flex-col items-center gap-4">
        <AwaitingStart
          isDescriber={isDescriber}
          describerName={describerName}
          teamName={teamName}
          isFFA={isFFA}
          hatEmpty={view.hatSize === 0}
          carrySeconds={carrySeconds}
          actionsDisabled={actionsDisabled}
          onStart={onStart}
        />
      </div>
    </TurnChangeover>
  )
}
