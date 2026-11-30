import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RosterPlayer, StatCallout } from './protocol'
import { selectCallouts } from './selectCallouts'

/** Icons per stat code. Emojis aren't translatable, so they live here, not in the locale files. */
const STAT_ICONS: Record<string, string> = {
  bestDescriber: '🎙️',
  quickestDescriber: '🔥',
  sharpestGuesser: '🎯',
  hardestWorker: '💪',
  wordMachine: '📣',
  lightningGuesser: '🏎️',
  butterfingers: '🧈',
  clutch: '⏱️',
  picasso: '🎨',
  fastestGuess: '⚡',
  slowestGuess: '🐢',
  hardestWord: '🧩',
  toughCookie: '🍪',
  masterpiece: '🖼️',
}

interface StatCalloutsProps {
  callouts: StatCallout[]
  players: RosterPlayer[]
}

/**
 * One Player award (Win layout A): icon, label, the name large, the value. The blurb that says
 * what the award measures stays out of the way: the card flips to it on tap (no hover on a
 * phone), and it is always wired up as the card's accessible description.
 */
function PlayerAwardCard({
  callout,
  subject,
  value,
}: {
  callout: StatCallout
  subject: string
  value: string | null
}) {
  const { t } = useTranslation()
  const [flipped, setFlipped] = useState(false)
  const blurbId = useId()
  const label = t(`flow.finished.stats.${callout.code}.label`)
  return (
    <button
      type="button"
      aria-pressed={flipped}
      aria-describedby={blurbId}
      onClick={() => {
        setFlipped((was) => !was)
      }}
      className="border-ink flex min-h-[132px] min-w-0 cursor-pointer flex-col items-center justify-start gap-1 rounded-[18px] border-[3px] bg-white px-3 pt-4 pb-3 text-center shadow-[4px_4px_0_#1a1a2e]"
    >
      <span aria-hidden className="text-2xl leading-none">
        {STAT_ICONS[callout.code] ?? '🎯'}
      </span>
      <span className="text-ink-muted text-[13px] font-semibold tracking-wide uppercase">
        {label}
      </span>
      {/* Icon and label stay pinned to the top; only this body swaps between the name and the
          blurb, so flipping never moves the title. */}
      <span className="flex w-full flex-1 flex-col items-center justify-center gap-1">
        <span
          className={
            flipped
              ? 'sr-only'
              : 'max-w-full text-xl leading-tight font-bold break-words'
          }
        >
          {subject}
        </span>
        {value && (
          <span
            className={
              flipped ? 'sr-only' : 'text-ink-muted text-sm font-semibold'
            }
          >
            {value}
          </span>
        )}
        <span
          id={blurbId}
          className={
            flipped
              ? 'text-sm leading-snug font-medium text-balance'
              : 'sr-only'
          }
        >
          {t(`flow.finished.stats.${callout.code}.blurb`)}
        </span>
      </span>
    </button>
  )
}

/**
 * The Finished-screen awards shelf (issues 79, 80; Win layout A). Player awards sit in a 2×2 grid
 * with the name large. Word awards are grouped by their Entry, so when one word wins several
 * (slowest guess, hardest word, tough cookie) it gets a single "word of the night" card instead of
 * three cards naming the same word. Adding a stat still means contributing a `StatCallout` (a new
 * `code`) to the payload, plus `flow.finished.stats.<code>.label` and `.blurb` in every locale.
 * Player subjects resolve to nicknames (awards key on the describing Player, so this works in both
 * Teams and Free-for-all, ADR 0008); Entry subjects show the revealed word (public only at
 * Finished, ADR 0002).
 */
export function StatCallouts({ callouts, players }: StatCalloutsProps) {
  const { t } = useTranslation()
  if (callouts.length === 0) {
    return null
  }

  const shown = selectCallouts(callouts, players)

  const nameOf = (playerId: string) =>
    players.find((player) => player.id === playerId)?.nickname ?? playerId

  const subjectLabel = (callout: StatCallout): string =>
    callout.subjects
      .map((subject) =>
        subject.kind === 'player' ? nameOf(subject.playerId) : subject.text,
      )
      .join(' & ')

  const valueLabel = (callout: StatCallout): string | null => {
    if (callout.value == null) {
      return null
    }
    if (callout.valueFormat === 'durationMs') {
      return t('flow.finished.statSeconds', {
        seconds: (callout.value / 1000).toFixed(1),
      })
    }
    return String(callout.value)
  }

  const isPlayerAward = (callout: StatCallout) =>
    callout.subjects.some((subject) => subject.kind === 'player')
  const playerAwards = shown.filter(isPlayerAward)
  const wordGroups = new Map<string, StatCallout[]>()
  for (const callout of shown.filter((c) => !isPlayerAward(c))) {
    const word = subjectLabel(callout)
    wordGroups.set(word, [...(wordGroups.get(word) ?? []), callout])
  }

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <h2 className="sr-only">{t('flow.finished.statsHeading')}</h2>
      {playerAwards.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <h3 className="text-ink-muted text-base font-bold">
            {t('flow.finished.playersOfTheNight')}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {playerAwards.map((callout) => (
              <PlayerAwardCard
                key={callout.code}
                callout={callout}
                subject={subjectLabel(callout)}
                value={valueLabel(callout)}
              />
            ))}
          </div>
        </div>
      )}
      {wordGroups.size > 0 && (
        <div className="flex flex-col gap-2.5">
          <h3 className="text-ink-muted text-base font-bold">
            {t('flow.finished.wordsOfTheNight', { count: wordGroups.size })}
          </h3>
          <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
            {[...wordGroups].map(([word, group]) => (
              <div
                key={word}
                className="border-ink bg-toy-yellow flex min-w-0 flex-col gap-2 rounded-[18px] border-[3px] px-4 py-3 shadow-[4px_4px_0_#1a1a2e]"
              >
                <div className="text-2xl leading-tight font-bold break-words">
                  {word}
                </div>
                <ul className="flex flex-col gap-1.5">
                  {group.map((callout) => {
                    const value = valueLabel(callout)
                    return (
                      <li
                        key={callout.code}
                        className="flex items-baseline gap-2 text-sm"
                      >
                        <span aria-hidden>
                          {STAT_ICONS[callout.code] ?? '🎯'}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="font-bold">
                            {t(`flow.finished.stats.${callout.code}.label`)}
                          </span>
                          <span className="text-ink-muted block text-[13px] leading-snug font-medium">
                            {t(`flow.finished.stats.${callout.code}.blurb`)}
                          </span>
                        </span>
                        {value && (
                          <span className="font-bold tabular-nums">
                            {value}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
