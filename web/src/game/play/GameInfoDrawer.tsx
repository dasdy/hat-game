import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { GameView } from '../gameView'
import type { RosterPlayer } from '../protocol'
import { teamColor } from '../teamColors'

/**
 * GameInfoDrawer surfaces the frozen Game settings and the roster on demand during Play (issue 72),
 * plus the Entries guessed this Turn (issue 73). Read-only — settings are frozen at roster lock and
 * this surface never edits them. It shows only public data: settings, nicknames, Teams, and Entries
 * already revealed by being guessed this Turn (`view.turnGuessed`) — never the in-hand Entry, the
 * Hat, or Penalty hold (ADR 0002). The live Hat *count* has its own always-visible pill outside the
 * drawer (HatCountPill, issue 74). Works identically in Online and Local games (all data rides on
 * `view`).
 *
 * `initialOpen` is a dev-only affordance: the screenshot gallery renders the drawer already open
 * (and pre-slid-in) so a reference screenshot can surface how the open drawer looks. It defaults to
 * false, so production always starts closed behind the trigger.
 */
export default function GameInfoDrawer({
  view,
  initialOpen = false,
}: {
  view: GameView
  initialOpen?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(initialOpen)
  // `shown` drives the slide-in a frame after mount, so the panel is only in the DOM while open
  // (nothing to distract or leak to a screen reader when closed). When initialOpen, start already
  // shown so the gallery capture isn't mid-animation.
  const [shown, setShown] = useState(initialOpen)
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const close = useCallback(() => {
    setShown(false)
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  // While open: slide in a frame after mount, move focus into the drawer, and close on Escape.
  useEffect(() => {
    if (!open) {
      return
    }
    const raf = requestAnimationFrame(() => {
      setShown(true)
    })
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  const isFFA = view.playFormat === 'freeForAll'
  const settings = useMemo(() => settingRows(view, t), [view, t])
  const guessed = view.turnGuessed ?? []

  return (
    <>
      {/* Anchored bottom-right — the same edge the drawer slides out of, so the pill reads as its
          handle. A worded pill (not a bare glyph) is bigger, self-explanatory, and easier to spot;
          the toy press-lift on hover/active matches the rest of the chunky-border UI. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen(true)
        }}
        aria-expanded={open}
        className="border-ink bg-toy-yellow text-ink fixed right-4 bottom-4 z-30 flex items-center gap-2 rounded-full border-4 py-2.5 pr-4 pl-3 text-base font-bold shadow-[4px_4px_0_#1a1a2e] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_#1a1a2e] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[2px_2px_0_#1a1a2e] motion-reduce:transition-none"
      >
        <span aria-hidden className="text-xl leading-none">
          ℹ️
        </span>
        {t('flow.play.info.open')}
      </button>

      {open && (
        <div className="fixed inset-0 z-40">
          {/* scrim */}
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('flow.play.info.close')}
            onClick={close}
            className={`absolute inset-0 bg-[#1a1a2e]/50 transition-opacity duration-300 motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`}
          />
          {/* panel */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('flow.play.info.title')}
            className={`border-ink absolute top-0 right-0 flex h-full w-[min(88%,380px)] flex-col border-l-[5px] bg-white transition-transform duration-300 motion-reduce:transition-none ${shown ? 'translate-x-0' : 'translate-x-full'}`}
          >
            <header className="border-ink flex items-center gap-3 border-b-4 px-5 py-4">
              <span className="text-2xl">🎩</span>
              <h2 className="text-xl font-bold">{t('flow.play.info.title')}</h2>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label={t('flow.play.info.close')}
                className="border-ink ml-auto flex h-9 w-9 items-center justify-center rounded-full border-[3px] bg-white text-lg font-bold"
              >
                ✕
              </button>
            </header>

            <div className="flex flex-col gap-6 overflow-y-auto px-5 py-5">
              {/* Live: Entries guessed this Turn (the Hat count is its own always-on pill). */}
              <section>
                <SectionLabel>{t('flow.play.info.guessed')}</SectionLabel>
                {guessed.length === 0 ? (
                  <p className="text-sm font-medium opacity-55">
                    {t('flow.play.info.guessedEmpty')}
                  </p>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {guessed.map((word, i) => (
                      <li
                        key={`${word}-${String(i)}`}
                        className="border-ink bg-toy-green rounded-lg border-[3px] px-3 py-1 text-sm font-semibold text-white"
                      >
                        {word}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Frozen Game settings */}
              <section>
                <SectionLabel>{t('flow.play.info.settings')}</SectionLabel>
                <dl className="flex flex-col gap-1.5">
                  {settings.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-3 border-b border-dashed border-[#1a1a2e]/15 pb-1.5 last:border-0"
                    >
                      <dt className="text-sm font-medium opacity-60">
                        {row.label}
                      </dt>
                      <dd className="text-sm font-bold">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              {/* Roster */}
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
                            className="flex items-center gap-2 px-3 py-1.5 text-sm font-bold text-white"
                            style={{ background: teamColor(index) }}
                          >
                            <span>{team.name}</span>
                            <span className="ml-auto rounded-full bg-white/85 px-2 text-xs text-[#1a1a2e]">
                              {members.length}
                            </span>
                          </div>
                          <ul className="flex flex-wrap gap-2 p-2.5">
                            {members.map((player) => (
                              <li key={player.id}>
                                <MemberChip
                                  player={player}
                                  youId={view.youId}
                                  t={t}
                                />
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
          </aside>
        </div>
      )}
    </>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 text-xs font-bold tracking-wide uppercase opacity-50">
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
        <span className="opacity-60">{t('flow.lobby.you')}</span>
      )}
      {!player.connected && (
        <span className="opacity-60">{t('flow.lobby.offline')}</span>
      )}
    </span>
  )
}

/** The frozen settings, as label/value rows, reusing the lobby's register-neutral copy. */
function settingRows(
  view: GameView,
  t: TFunction,
): { label: string; value: string }[] {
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
      value: t('flow.lobby.turnLengthSec', { count: view.turnDurationSec }),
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
