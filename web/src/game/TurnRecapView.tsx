import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../toybox/ui'
import type { GameView } from './connection'
import type { GameActions } from './useGame'
import type { TurnLogEntryWire, TurnOutcome } from './protocol'

interface TurnRecapViewProps {
  view: GameView
  actions: GameActions
  isDescriber: boolean
  onLeave: () => void
}

function RoleTab({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer px-[22px] py-2.5 text-[15px] font-bold ${active ? 'bg-ink text-cream' : 'text-ink bg-white'}`}
    >
      {children}
    </button>
  )
}

export default function TurnRecapView({
  view,
  actions,
  isDescriber,
  onLeave,
}: TurnRecapViewProps) {
  const { t } = useTranslation()
  const recap = view.turnRecap
  const turn = view.turn
  const [tab, setTab] = useState<'describer' | 'everyone'>(
    isDescriber ? 'describer' : 'everyone',
  )

  const log: TurnLogEntryWire[] = recap?.log ?? []
  const turnScore = recap?.turnScore ?? 0
  const turnScoreLabel =
    turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore)

  const describerName =
    view.players.find((p) => p.id === turn?.describerId)?.nickname ?? ''
  const activeTeam = view.teams.find((t) => t.id === turn?.teamId)
  const isFFA = view.playFormat === 'freeForAll'

  const scoreUnits = useMemo(() => {
    if (isFFA) {
      return view.players.map((p) => ({
        id: p.id,
        name: p.nickname,
        score: view.scores[p.id] ?? 0,
      }))
    }
    return view.teams.map((team) => ({
      id: team.id,
      name: team.name,
      score: view.scores[team.id] ?? 0,
    }))
  }, [isFFA, view.players, view.teams, view.scores])

  const nextDescriberName = useMemo(() => {
    if (!turn) {
      return ''
    }
    const idx = view.players.findIndex((p) => p.id === turn.describerId)
    if (isFFA && idx >= 0) {
      const next = view.players[(idx + 1) % view.players.length]
      return next.nickname
    }
    return describerName
  }, [describerName, isFFA, turn, view.players])

  function toggleOutcome(entry: TurnLogEntryWire) {
    if (entry.outcome === 'missed') {
      return
    }
    const next: TurnOutcome = entry.outcome === 'penalty' ? 'got' : 'penalty'
    actions.reviseTurnOutcome([
      {
        entryId: entry.entryId,
        outcome: next,
        guesserId: entry.guesserId,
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

      {isDescriber && (
        <div className="border-ink mb-4 flex overflow-hidden rounded-[14px] border-4">
          <RoleTab
            active={tab === 'describer'}
            onClick={() => {
              setTab('describer')
            }}
          >
            {t('flow.recap.tabDescriber')}
          </RoleTab>
          <RoleTab
            active={tab === 'everyone'}
            onClick={() => {
              setTab('everyone')
            }}
          >
            {t('flow.recap.tabEveryone')}
          </RoleTab>
        </div>
      )}

      <div className="flex w-full max-w-[900px] flex-col items-start gap-6 md:flex-row">
        <div className="flex-1">
          {tab === 'describer' && isDescriber ? (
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
                    guessers={view.players.filter(
                      (p) => p.id !== turn?.describerId,
                    )}
                    onToggle={() => {
                      toggleOutcome(entry)
                    }}
                    onSetGuesser={(guesserId) => {
                      setGuesser(entry, guesserId)
                    }}
                  />
                ))}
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
          <RunningScoreCard
            units={scoreUnits}
            activeUnitId={turn?.teamId ?? turn?.describerId}
          />
          <div className="border-ink rounded-[18px] border-4 bg-white p-4 text-center text-base font-semibold opacity-60">
            {t('flow.recap.wordsBack', { count: recap?.wordsReturning ?? 0 })}
          </div>
          {isDescriber && (
            <ChunkyButton
              variant="yellow"
              className="rounded-[20px] py-4"
              onClick={() => {
                actions.confirmTurnRecap()
              }}
            >
              {t('flow.recap.nextTurn', { name: nextDescriberName })}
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

function RecapWordRow({
  entry,
  isFFA,
  guessers,
  onToggle,
  onSetGuesser,
}: {
  entry: TurnLogEntryWire
  isFFA: boolean
  guessers: { id: string; nickname: string }[]
  onToggle: () => void
  onSetGuesser: (guesserId: string) => void
}) {
  const { t } = useTranslation()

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

  const isPen = entry.outcome === 'penalty'
  return (
    <div
      className={`flex flex-col gap-2 rounded-[14px] px-3.5 py-2.5 ${isPen ? 'border-toy-red bg-toy-red/10 border-[3px] border-dashed' : 'border-ink bg-cream border-[3px]'}`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`border-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[13px] text-white ${isPen ? 'bg-toy-red' : 'bg-toy-green'}`}
        >
          {isPen ? '↩' : '✓'}
        </span>
        <span
          className={`flex-1 text-left text-lg font-semibold ${isPen ? 'line-through opacity-70' : ''}`}
        >
          {entry.text}
        </span>
        {isPen && (
          <span className="text-toy-red text-[13px] font-bold">
            {t('flow.recap.backInHat')}
          </span>
        )}
        <span
          className={`w-[26px] text-right text-[15px] font-bold ${isPen ? 'text-toy-red' : 'text-ink/45'}`}
        >
          {isPen ? '−1' : '+1'}
        </span>
        <button
          type="button"
          onClick={onToggle}
          className={`border-ink cursor-pointer rounded-[10px] border-2 px-2.5 py-1.5 text-xs font-bold ${isPen ? 'bg-toy-red text-white' : 'text-ink bg-white'}`}
        >
          {isPen ? t('flow.recap.undo') : t('flow.recap.penalty')}
        </button>
      </div>
      {isFFA && !isPen && guessers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pl-8">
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

function RunningScoreCard({
  units,
  activeUnitId,
}: {
  units: { id: string; name: string; score: number }[]
  activeUnitId?: string
}) {
  const { t } = useTranslation()
  const sorted = [...units].sort((a, b) => b.score - a.score)
  const top = sorted.slice(0, 2)

  return (
    <div className="border-ink bg-toy-red rounded-[22px] border-[5px] p-[18px] text-center text-white shadow-[6px_6px_0_#1a1a2e]">
      <div className="text-sm font-bold opacity-85">
        {t('flow.recap.runningScore')}
      </div>
      <div className="mt-2 flex items-baseline justify-center gap-[18px]">
        {top.map((unit, i) => (
          <div key={unit.id} className={i === 1 ? 'opacity-90' : ''}>
            <div
              className={`text-[40px] font-bold ${unit.id === activeUnitId ? 'underline decoration-4' : ''}`}
            >
              {unit.score}
            </div>
            <div className="text-sm font-semibold opacity-85">{unit.name}</div>
          </div>
        ))}
        {top.length === 2 && (
          <div className="text-[22px] font-bold opacity-60">–</div>
        )}
      </div>
    </div>
  )
}
