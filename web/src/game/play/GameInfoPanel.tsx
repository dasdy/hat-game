import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { GameView } from '../gameView'
import type { RosterPlayer } from '../protocol'
import { teamColor } from '../teamColors'
import { TurnLengthsChip } from '../TurnLengthControl'

/**
 * Read-only game info content: guessed-this-Turn words, frozen settings, and roster. Shared by the
 * narrow-viewport overlay drawer and the lg+ inline sidebar (PlayView rail or drawing timer column).
 */
export default function GameInfoPanel({
  view,
  className = '',
}: {
  view: GameView
  className?: string
}) {
  const { t } = useTranslation()
  const isFFA = view.playFormat === 'freeForAll'
  const settings = useMemo(() => settingRows(view, t), [view, t])
  const guessed = view.turnGuessed ?? []
  // The guessed list belongs to the live Turn: the recap and the intermission clear it, so outside
  // one "Nothing guessed yet" would contradict the recap's own Got rows. Hide the section there.
  const turnLive = view.turn?.phase === 'inProgress'

  return (
    <div className={`flex flex-col gap-6 px-5 py-5 ${className}`}>
      {turnLive && (
        <section>
          <SectionLabel>{t('flow.play.info.guessed')}</SectionLabel>
          {guessed.length === 0 ? (
            <p className="text-ink-muted text-sm font-medium">
              {t('flow.play.info.guessedEmpty')}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {guessed.map((word, i) => (
                <li
                  key={`${word}-${String(i)}`}
                  className="border-ink bg-toy-green text-ink rounded-lg border-[3px] px-3 py-1 text-sm font-bold"
                >
                  {word}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <SectionLabel>{t('flow.play.info.settings')}</SectionLabel>
        <dl className="flex flex-col gap-1.5">
          {settings.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 border-b border-dashed border-[#1a1a2e]/15 pb-1.5 last:border-0"
            >
              <dt className="text-ink-muted text-sm font-medium">
                {row.label}
              </dt>
              <dd className="text-sm font-bold">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <SectionLabel>{t('flow.play.info.roster')}</SectionLabel>
        {isFFA ? (
          <ul className="flex flex-wrap gap-2">
            {view.players.map((player) => (
              <li key={player.id}>
                <MemberChip player={player} youId={view.youId} t={t} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-3">
            {view.teams.map((team, index) => {
              const members = view.players.filter(
                (player) => player.teamId === team.id,
              )
              return (
                <div
                  key={team.id}
                  className="border-ink overflow-hidden rounded-xl border-[3px]"
                >
                  <div
                    className="text-ink flex items-center gap-2 px-3 py-1.5 text-sm font-bold"
                    style={{ background: teamColor(index) }}
                  >
                    <span>{team.name}</span>
                    <span className="ml-auto rounded-full bg-white/85 px-2 text-[13px] text-[#1a1a2e]">
                      {members.length}
                    </span>
                  </div>
                  <ul className="flex flex-wrap gap-2 p-2.5">
                    {members.map((player) => (
                      <li key={player.id}>
                        <MemberChip player={player} youId={view.youId} t={t} />
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-ink-muted mb-2 text-[13px] font-bold tracking-wide uppercase">
      {children}
    </h3>
  )
}

function MemberChip({
  player,
  youId,
  t,
}: {
  player: RosterPlayer
  youId: string | null
  t: TFunction
}) {
  return (
    <span
      className={`border-ink inline-flex items-center gap-1 rounded-lg border-2 bg-white px-2.5 py-1 text-sm font-semibold ${player.connected ? '' : 'opacity-45'}`}
    >
      {player.nickname}
      {player.isHost && <span aria-hidden>👑</span>}
      {player.id === youId && (
        <span className="text-ink-muted">{t('flow.lobby.you')}</span>
      )}
      {!player.connected && (
        <span className="text-ink-muted">{t('flow.lobby.offline')}</span>
      )}
    </span>
  )
}

/** The frozen settings, as label/value rows, reusing the lobby's register-neutral copy. */
function settingRows(
  view: GameView,
  t: TFunction,
): { label: string; value: ReactNode }[] {
  const round2Key =
    view.round2Mode === 'drawing'
      ? 'flow.lobby.round2Drawing'
      : 'flow.lobby.round2Charades'
  const penaltyKey =
    view.penaltyMode === 'hard'
      ? 'flow.lobby.penaltyModeHard'
      : 'flow.lobby.penaltyModeEasy'
  const formatKey =
    view.playFormat === 'freeForAll'
      ? 'flow.lobby.playFormatFreeForAll'
      : 'flow.lobby.playFormatTeams'
  const rows = [
    {
      label: t('flow.lobby.turnLength'),
      value: (
        <TurnLengthsChip
          turnDurationsSec={view.turnDurationsSec}
          round2Mode={view.round2Mode}
          currentRound={view.round}
          className="justify-end"
        />
      ),
    },
    {
      label: t('flow.lobby.entriesEach'),
      value: String(view.entriesPerPlayer),
    },
    { label: t('flow.lobby.round2Mode'), value: t(round2Key) },
    { label: t('flow.lobby.penaltyMode'), value: t(penaltyKey) },
    { label: t('flow.lobby.playFormat'), value: t(formatKey) },
  ]
  if (view.playFormat !== 'freeForAll') {
    rows.push({
      label: t('flow.play.info.teams'),
      value: String(view.teams.length),
    })
  }
  return rows
}
