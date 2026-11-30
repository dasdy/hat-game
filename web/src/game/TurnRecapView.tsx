import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'
import RunningScoreCard from './RunningScoreCard'
import { activeUnitColor } from './scoreUnits'
import type { GameView } from './gameView'
import type { GameActions } from './useGame'
import type { PenaltyMode, TurnLogEntryWire, TurnOutcome } from './protocol'
import HatTip from './play/HatTip'
import PlayLeaveButton from './play/PlayLeaveButton'
import { roundLabel, useCountdown } from './play/playUtils'

interface TurnRecapViewProps {
  view: GameView
  actions: GameActions
  isDescriber: boolean
  actionsDisabled?: boolean
  onLeave: () => void
}

export default function TurnRecapView({
  view,
  actions,
  isDescriber,
  actionsDisabled = false,
  onLeave,
}: TurnRecapViewProps) {
  const { t } = useTranslation()
  const recap = view.turnRecap
  const turn = view.turn

  const log: TurnLogEntryWire[] = recap?.log ?? []
  const turnScore = recap?.turnScore ?? 0
  const turnScoreLabel =
    turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore)

  const describerName =
    view.players.find((p) => p.id === turn?.describerId)?.nickname ?? ''
  const activeTeam = view.teams.find((t) => t.id === turn?.teamId)
  const isFFA = view.playFormat === 'freeForAll'
  const teamName = activeTeam?.name ?? describerName
  const headline = recapHeadline(view, t)
  // An emptied Hat with nothing coming back ends the Round (or the Game): that earns the hat tip.
  const roundDone = recap?.reason === 'hatEmpty' && recap.wordsReturning === 0
  // "Time!" and a finished Round stamp down; "Hat empty for now" is a pause, not a moment.
  const stamped = recap?.reason !== 'hatEmpty' || roundDone
  // Online only: the server auto-confirms at recapDeadline (ADR 0010). Local has no deadline.
  const autoConfirmSeconds = useCountdown(
    view.recapDeadline ?? undefined,
    view.clockOffsetMs,
  )
  const showAutoConfirm = view.recapDeadline != null && autoConfirmSeconds > 0

  function setOutcome(entry: TurnLogEntryWire, next: TurnOutcome) {
    // A missed row (the in-hand Entry at timeout, issue 68) is editable — only skip a no-op.
    if (entry.outcome === next) {
      return
    }
    actions.reviseTurnOutcome([
      {
        entryId: entry.entryId,
        outcome: next,
        // Guesser credit only rides a "Got it"; the server clears it for Penalty / No Points.
        ...(next === 'got' ? { guesserId: entry.guesserId } : {}),
      },
    ])
  }

  function setGuesser(entry: TurnLogEntryWire, guesserId: string) {
    actions.reviseTurnOutcome([
      {
        entryId: entry.entryId,
        outcome: 'got',
        guesserId,
      },
    ])
  }

  return (
    <section className="flex min-h-full flex-col items-center px-6 py-8 md:px-11">
      <div className="mb-4 text-center">
        <div className="text-ink-muted text-[13px] font-bold tracking-wide uppercase">
          {roundLabel(view, t)}
        </div>
        <div className="text-ink-muted text-[15px] font-semibold">
          {isFFA
            ? t('flow.recap.turnOfFFA', { name: describerName })
            : t('flow.recap.turnOf', {
                name: describerName,
                team: activeTeam?.name ?? '',
              })}
        </div>
        {roundDone && <HatTip className="mt-2" />}
        <h2
          className={`text-[38px] leading-tight font-bold text-balance ${
            stamped
              ? 'motion-safe:[animation:tbstamp_460ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:[animation:tbfade_200ms_ease-out]'
              : ''
          }`}
        >
          {headline}
        </h2>
        <div className="mt-1 text-2xl font-bold">
          {t('flow.recap.turnScore', { score: turnScoreLabel })}
        </div>
      </div>

      <div className="flex w-full max-w-[900px] flex-col items-start gap-6 md:flex-row">
        <div className="flex-1">
          {isDescriber ? (
            <Sticker className="px-5 py-[18px]">
              <div className="text-ink-muted mb-3 text-[13px] font-bold tracking-wide uppercase">
                {t('flow.recap.yourWords')}
              </div>
              <div className="flex flex-col gap-2.5">
                {log.map((entry) => (
                  <RecapWordRow
                    key={entry.entryId}
                    entry={entry}
                    isFFA={isFFA}
                    penaltyMode={view.penaltyMode}
                    guessers={view.players.filter(
                      (p) => p.id !== turn?.describerId,
                    )}
                    onSetOutcome={(outcome) => {
                      setOutcome(entry, outcome)
                    }}
                    onSetGuesser={(guesserId) => {
                      setGuesser(entry, guesserId)
                    }}
                  />
                ))}
                {view.penaltyMode === 'easy' &&
                  (view.turnPenaltyCount ?? 0) > 0 && (
                    <div className="border-ink/30 bg-ink/5 text-ink-muted rounded-[14px] border-[3px] border-dashed px-3.5 py-2.5 text-center text-[13px] font-bold">
                      {t('flow.recap.discarded', {
                        count: view.turnPenaltyCount ?? 0,
                      })}
                    </div>
                  )}
              </div>
            </Sticker>
          ) : (
            <EveryoneRecapPanel
              describerName={describerName}
              teamName={teamName}
              unitColor={activeUnitColor(view)}
              turnScoreLabel={turnScoreLabel}
              isFFA={isFFA}
              autoConfirmSeconds={showAutoConfirm ? autoConfirmSeconds : null}
            />
          )}
        </div>

        <div className="flex w-full flex-none flex-col gap-3.5 md:w-[258px]">
          <RunningScoreCard view={view} />
          <div className="border-ink text-ink-muted rounded-[18px] border-4 bg-white p-4 text-center text-base font-semibold">
            {t('flow.recap.wordsBack', { count: recap?.wordsReturning ?? 0 })}
          </div>
          {isDescriber && (
            <div className="flex flex-col items-stretch gap-2">
              <ChunkyButton
                className="rounded-[20px] px-5 py-4 text-balance"
                disabled={actionsDisabled}
                onClick={() => {
                  actions.confirmTurnRecap()
                }}
              >
                {isFFA
                  ? t('flow.recap.confirmFFA')
                  : t('flow.recap.confirmTeam', {
                      score: turnScoreLabel,
                      team: teamName,
                    })}
              </ChunkyButton>
              {showAutoConfirm && (
                <p className="text-ink-muted text-center text-sm font-semibold tabular-nums">
                  {t('flow.recap.autoConfirmIn', {
                    seconds: autoConfirmSeconds,
                  })}
                </p>
              )}
            </div>
          )}
          <PlayLeaveButton onLeave={onLeave} className="" />
        </div>
      </div>
    </section>
  )
}

/**
 * Per-outcome row styling and score indicator (issue 67 adds the neutral "No Points" state;
 * issue 68 makes the timed-out `missed` row editable, so it needs a style too).
 */
const OUTCOME_STYLES: Record<
  TurnOutcome,
  {
    row: string
    badge: string
    icon: string
    word: string
    score: string
    scoreLabel: string
  }
> = {
  got: {
    row: 'border-ink bg-cream border-[3px]',
    badge: 'bg-toy-green',
    icon: '✓',
    word: '',
    score: 'text-ink-muted',
    scoreLabel: '+1',
  },
  penalty: {
    row: 'border-toy-red bg-toy-red/10 border-[3px] border-dashed',
    badge: 'bg-toy-red',
    icon: '↩',
    word: 'line-through text-ink-muted',
    score: 'text-danger-ink',
    scoreLabel: '−1',
  },
  neutral: {
    row: 'border-ink/30 bg-ink/5 border-[3px] border-dashed',
    badge: 'bg-[#9aa0b0]',
    icon: '○',
    word: 'text-ink-muted',
    score: 'text-ink-muted',
    scoreLabel: '0',
  },
  // The in-hand Entry at Turn timeout (issue 68): starts as a returning "missed" row the
  // Describer can reclassify (e.g. the Guessers called it out right as the clock hit zero).
  missed: {
    row: 'border-ink/30 bg-ink/5 border-[3px] border-dashed',
    badge: 'bg-[#9aa0b0]',
    icon: '↩',
    word: 'text-ink-muted',
    score: 'text-ink-muted',
    scoreLabel: '0',
  },
}

const OUTCOME_CHOICES = [
  { value: 'got', labelKey: 'flow.recap.outcomeGot' },
  { value: 'penalty', labelKey: 'flow.recap.outcomePenalty' },
  { value: 'neutral', labelKey: 'flow.recap.outcomeNeutral' },
] as const

function RecapWordRow({
  entry,
  isFFA,
  penaltyMode,
  guessers,
  onSetOutcome,
  onSetGuesser,
}: {
  entry: TurnLogEntryWire
  isFFA: boolean
  penaltyMode: PenaltyMode
  guessers: { id: string; nickname: string }[]
  onSetOutcome: (outcome: TurnOutcome) => void
  onSetGuesser: (guesserId: string) => void
}) {
  const { t } = useTranslation()
  // Easy mode has no Penalty outcome (issue 69): the only corrections are Got it and No Points.
  // FFA marks "Got" by crediting a Guesser, so the guesser buttons stand in for the
  // Got choice; keeping a separate Got button would submit an empty credit (INVALID_CREDIT).
  const outcomeChoices = OUTCOME_CHOICES.filter(
    (choice) =>
      !(penaltyMode === 'easy' && choice.value === 'penalty') &&
      !(isFFA && choice.value === 'got'),
  )

  const style = OUTCOME_STYLES[entry.outcome]
  const returnsToHat = entry.outcome !== 'got'
  return (
    <div
      className={`flex flex-col gap-2 rounded-[14px] px-3.5 py-2.5 ${style.row}`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`border-ink text-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[13px] font-bold ${style.badge}`}
        >
          {style.icon}
        </span>
        <span
          className={`min-w-0 flex-1 text-left text-lg font-semibold break-words ${style.word}`}
        >
          {entry.text}
        </span>
        {entry.outcome === 'missed' && (
          <span className="border-ink/40 text-ink rounded-lg border-2 bg-white px-2 py-0.5 text-[13px] font-bold whitespace-nowrap">
            {t('flow.recap.missed')}
          </span>
        )}
        {returnsToHat && (
          <span className="text-ink-muted text-[13px] font-bold whitespace-nowrap">
            {t('flow.recap.backInHat')}
          </span>
        )}
        <span
          className={`w-[26px] text-right text-[15px] font-bold ${style.score}`}
        >
          {style.scoreLabel}
        </span>
      </div>
      <div className="flex gap-1.5 pl-8">
        {outcomeChoices.map((choice) => {
          const active = entry.outcome === choice.value
          return (
            <button
              key={choice.value}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onSetOutcome(choice.value)
              }}
              className={`border-ink cursor-pointer rounded-[10px] border-2 px-2.5 py-1 text-[13px] font-bold ${active ? 'bg-ink text-white' : 'text-ink bg-white'}`}
            >
              {t(choice.labelKey)}
            </button>
          )
        })}
      </div>
      {isFFA && guessers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pl-8">
          <span className="text-ink-muted text-[13px] font-bold">
            {t('flow.recap.creditPrompt')}
          </span>
          {guessers.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                onSetGuesser(g.id)
              }}
              className={`border-ink rounded-lg border-2 px-2 py-0.5 text-[13px] font-bold ${entry.guesserId === g.id ? 'bg-toy-green text-ink' : 'bg-white'}`}
            >
              {g.nickname}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function EveryoneRecapPanel({
  describerName,
  teamName,
  unitColor,
  turnScoreLabel,
  isFFA,
  autoConfirmSeconds,
}: {
  describerName: string
  teamName: string
  /** The scoring unit's roster color, so the score chip matches its pill and podium. */
  unitColor: string
  turnScoreLabel: string
  isFFA: boolean
  /** Seconds until the server auto-confirms (online only); null hides the countdown. */
  autoConfirmSeconds: number | null
}) {
  const { t } = useTranslation()
  return (
    <Sticker className="flex flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
      <div role="status" className="flex flex-col items-center gap-1">
        <p className="text-2xl font-bold">
          {t('flow.recap.waitingFor', { name: describerName })}
        </p>
        {autoConfirmSeconds != null && (
          <p
            aria-hidden
            className="text-ink-muted text-base font-semibold tabular-nums"
          >
            {t('flow.recap.autoConfirmIn', { seconds: autoConfirmSeconds })}
          </p>
        )}
      </div>
      <div className="border-ink bg-cream flex h-16 w-16 items-center justify-center rounded-full border-4 text-3xl">
        🔒
      </div>
      <div className="text-lg font-bold">{t('flow.recap.secretTitle')}</div>
      <div className="text-ink-muted max-w-[360px] text-base font-medium">
        {t('flow.recap.secretBody', { name: describerName })}
      </div>
      <div
        className="border-ink text-ink rounded-2xl border-4 px-[22px] py-2.5 text-xl font-bold"
        style={{ background: unitColor }}
      >
        {isFFA
          ? t('flow.recap.playerScored', {
              name: describerName,
              score: turnScoreLabel,
            })
          : t('flow.recap.teamScored', {
              team: teamName,
              score: turnScoreLabel,
            })}
      </div>
    </Sticker>
  )
}

/** A Game always plays three Rounds (Alias, Charades or Drawing, one-word Alias). */
const TOTAL_ROUNDS = 3

/**
 * The recap headline says why the Turn ended. A timeout is "Time!". An emptied Hat names the
 * Round it finished, unless Entries are still coming back (Hard-mode held or missed rows), in
 * which case the Round goes on and the Hat is only empty for now.
 */
function recapHeadline(view: GameView, t: TFunction): string {
  const recap = view.turnRecap
  if (recap?.reason !== 'hatEmpty') {
    return t('flow.recap.time')
  }
  if (recap.wordsReturning > 0) {
    return t('flow.recap.hatEmptyHeld')
  }
  if (view.round >= TOTAL_ROUNDS) {
    return t('flow.recap.hatEmptyGameDone')
  }
  return t('flow.recap.hatEmptyRoundDone', { round: view.round })
}
