import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'
import RunningScoreCard from './RunningScoreCard'
import type { GameView } from './gameView'
import type { GameActions } from './useGame'
import type { PenaltyMode, TurnLogEntryWire, TurnOutcome } from './protocol'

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

  function setOutcome(entry: TurnLogEntryWire, next: TurnOutcome) {
    if (entry.outcome === 'missed' || entry.outcome === next) {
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
        <div className="text-[15px] font-semibold opacity-55">
          {isFFA
            ? t('flow.recap.turnOfFFA', { name: describerName })
            : t('flow.recap.turnOf', {
                name: describerName,
                team: activeTeam?.name ?? '',
              })}
        </div>
        <h2 className="text-[38px] font-bold">
          {t('flow.recap.time', { score: turnScoreLabel })}
        </h2>
      </div>

      <div className="flex w-full max-w-[900px] flex-col items-start gap-6 md:flex-row">
        <div className="flex-1">
          {isDescriber ? (
            <Sticker className="px-5 py-[18px]">
              <div className="mb-3 text-[13px] font-bold tracking-wide opacity-55">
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
                    <div className="border-ink/30 bg-ink/5 rounded-[14px] border-[3px] border-dashed px-3.5 py-2.5 text-center text-[13px] font-bold opacity-55">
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
              teamName={activeTeam?.name ?? describerName}
              turnScoreLabel={turnScoreLabel}
              isFFA={isFFA}
            />
          )}
        </div>

        <div className="flex w-full flex-none flex-col gap-3.5 md:w-[258px]">
          <RunningScoreCard view={view} />
          <div className="border-ink rounded-[18px] border-4 bg-white p-4 text-center text-base font-semibold opacity-60">
            {t('flow.recap.wordsBack', { count: recap?.wordsReturning ?? 0 })}
          </div>
          {isDescriber && (
            <ChunkyButton
              variant="yellow"
              className="rounded-[20px] py-4"
              disabled={actionsDisabled}
              onClick={() => {
                actions.confirmTurnRecap()
              }}
            >
              {t('flow.recap.nextTurn')}
            </ChunkyButton>
          )}
          <button
            type="button"
            onClick={onLeave}
            className="text-base font-semibold underline opacity-60"
          >
            {t('flow.lobby.leave')}
          </button>
        </div>
      </div>
    </section>
  )
}

/** Per-outcome row styling and score indicator (issue 67 adds the neutral "No Points" state). */
const OUTCOME_STYLES: Record<
  'got' | 'penalty' | 'neutral',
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
    score: 'text-ink/45',
    scoreLabel: '+1',
  },
  penalty: {
    row: 'border-toy-red bg-toy-red/10 border-[3px] border-dashed',
    badge: 'bg-toy-red',
    icon: '↩',
    word: 'line-through opacity-70',
    score: 'text-toy-red',
    scoreLabel: '−1',
  },
  neutral: {
    row: 'border-ink/30 bg-ink/5 border-[3px] border-dashed',
    badge: 'bg-[#9aa0b0]',
    icon: '○',
    word: 'opacity-70',
    score: 'text-ink/40',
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
  const outcomeChoices =
    penaltyMode === 'easy'
      ? OUTCOME_CHOICES.filter((choice) => choice.value !== 'penalty')
      : OUTCOME_CHOICES

  if (entry.outcome === 'missed') {
    return (
      <div className="border-ink/30 bg-ink/5 flex items-center gap-2.5 rounded-[14px] border-[3px] border-dashed px-3.5 py-2.5">
        <span className="border-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 bg-[#9aa0b0] text-[13px] text-white">
          ↩
        </span>
        <span className="flex-1 text-left text-lg font-semibold opacity-60">
          {entry.text}
        </span>
        <span className="text-[13px] font-bold opacity-50">
          {t('flow.recap.missed')}
        </span>
        <span className="w-[26px] text-right text-[15px] font-bold opacity-40">
          0
        </span>
      </div>
    )
  }

  const style = OUTCOME_STYLES[entry.outcome]
  const returnsToHat = entry.outcome !== 'got'
  // FFA marks "Got" by crediting a Guesser, so the guesser buttons stand in for the
  // Got choice; keeping a separate Got button would submit an empty credit (INVALID_CREDIT).
  const outcomeChoices = isFFA
    ? OUTCOME_CHOICES.filter((choice) => choice.value !== 'got')
    : OUTCOME_CHOICES
  return (
    <div
      className={`flex flex-col gap-2 rounded-[14px] px-3.5 py-2.5 ${style.row}`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`border-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[13px] text-white ${style.badge}`}
        >
          {style.icon}
        </span>
        <span
          className={`flex-1 text-left text-lg font-semibold ${style.word}`}
        >
          {entry.text}
        </span>
        {returnsToHat && (
          <span className="text-ink/60 text-[13px] font-bold">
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
              className={`border-ink cursor-pointer rounded-[10px] border-2 px-2.5 py-1 text-xs font-bold ${active ? 'bg-ink text-white' : 'text-ink bg-white'}`}
            >
              {t(choice.labelKey)}
            </button>
          )
        })}
      </div>
      {isFFA && guessers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pl-8">
          <span className="text-ink/50 text-xs font-bold">
            {t('flow.recap.creditPrompt')}
          </span>
          {guessers.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                onSetGuesser(g.id)
              }}
              className={`border-ink rounded-lg border-2 px-2 py-0.5 text-xs font-bold ${entry.guesserId === g.id ? 'bg-toy-green text-white' : 'bg-white'}`}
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
  turnScoreLabel,
  isFFA,
}: {
  describerName: string
  teamName: string
  turnScoreLabel: string
  isFFA: boolean
}) {
  const { t } = useTranslation()
  return (
    <Sticker className="flex min-h-[300px] flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
      <div className="border-ink bg-cream flex h-16 w-16 items-center justify-center rounded-full border-4 text-3xl">
        🔒
      </div>
      <div className="text-2xl font-bold">{t('flow.recap.secretTitle')}</div>
      <div className="max-w-[360px] text-base font-medium opacity-60">
        {t('flow.recap.secretBody', { name: describerName })}
      </div>
      <div className="border-ink bg-toy-red rounded-2xl border-4 px-[22px] py-2.5 text-xl font-bold text-white">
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
