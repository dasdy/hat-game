import { useTranslation } from 'react-i18next'
import type { RosterPlayer, StatCallout } from './protocol'
import { selectCallouts } from './selectCallouts'

/**
 * The Finished-screen fun-stats / awards surface (issues 79, 80): a row of playful callout cards
 * rendered from a typed payload. Adding a stat means contributing a `StatCallout` (a new `code`) to
 * the payload — never editing this layout. Player subjects resolve to nicknames (awards key on the
 * describing Player, so this works in both Teams and Free-for-all, ADR 0008); Entry subjects show
 * the revealed word (public only at Finished, ADR 0002).
 *
 * Each card carries a one-line `blurb` explaining what the award actually measures, so the playful
 * label isn't the only clue. A new `code` therefore needs BOTH `flow.finished.stats.<code>.label`
 * and `.blurb` in every locale.
 */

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

  return (
    <section className="flex flex-col items-center gap-3">
      <div className="text-lg font-bold opacity-70">
        {t('flow.finished.statsHeading')}
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {shown.map((callout) => {
          const value = valueLabel(callout)
          return (
            <div
              key={callout.code}
              className="border-ink flex w-[160px] flex-col items-center gap-1 rounded-[18px] border-[3px] bg-white px-3 py-3 text-center shadow-[4px_4px_0_#1a1a2e]"
            >
              <div className="text-3xl">{STAT_ICONS[callout.code] ?? '🎯'}</div>
              <div className="text-xs font-semibold tracking-wide uppercase opacity-55">
                {t(`flow.finished.stats.${callout.code}.label`)}
              </div>
              <div className="text-base leading-tight font-bold break-words">
                {subjectLabel(callout)}
              </div>
              {value && (
                <div className="text-sm font-semibold opacity-70">{value}</div>
              )}
              <div className="border-ink/15 mt-auto w-full border-t pt-1.5 text-[11px] leading-snug text-balance opacity-55">
                {t(`flow.finished.stats.${callout.code}.blurb`)}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
