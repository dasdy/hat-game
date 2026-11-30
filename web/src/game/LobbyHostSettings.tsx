import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Stepper } from '../ui/primitives'
import { LG_QUERY, useMediaQuery } from '../ui/useMediaQuery'
import type { GameActions } from './connection'
import type { GameView } from './gameView'
import { MAX_ENTRIES_PER_PLAYER, MIN_ENTRIES_PER_PLAYER } from './lobbyBounds'
import type { PlayFormat } from './protocol'
import PenaltyModeControl from './PenaltyModeControl'
import PlayFormatControl from './PlayFormatControl'
import Round2ModeControl from './Round2ModeControl'
import TurnLengthControl from './TurnLengthControl'

interface LobbyHostSettingsProps {
  view: GameView
  hostControls: boolean
  pendingFormat: PlayFormat | null
  /** Below lg the settings live in a sheet opened from the rules summary. */
  sheetOpen: boolean
  onOpenSheet: () => void
  onCloseSheet: () => void
  onRequestPlayFormat: (format: PlayFormat) => void
  onConfirmPlayFormatSwitch: () => void
  onCancelPlayFormatSwitch: () => void
  actions: GameActions
}

/**
 * One lobby setting: label and control share a line while they fit, and the control wraps under
 * the label in the narrow host rail.
 */
function SettingRow({
  label,
  wide = false,
  children,
}: {
  label: string
  /** Give the control the row's full width in the rail, for controls that expand in place. */
  wide?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="border-ink/15 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b-2 border-dashed py-2.5 last:border-b-0">
      <div id={id} className="text-ink-muted text-sm font-semibold">
        {label}
      </div>
      <div
        role="group"
        aria-labelledby={id}
        className={`min-w-0 ${wide ? 'lg:basis-full' : ''}`}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * The one-line rules summary that stands in for the settings on a phone (Lobby layout A). Tapping
 * it opens the settings sheet; non-Hosts get the same sheet read-only.
 */
function RulesSummary({
  view,
  buttonRef,
  onOpen,
}: {
  view: GameView
  buttonRef: RefObject<HTMLButtonElement | null>
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const parts = [
    view.playFormat === 'freeForAll'
      ? t('flow.lobby.playFormatFreeForAll')
      : t('flow.lobby.playFormatTeams'),
    view.round2Mode === 'drawing'
      ? t('flow.lobby.round2Drawing')
      : t('flow.lobby.round2Charades'),
    t('flow.lobby.rulesEntriesEach', { count: view.entriesPerPlayer }),
    view.penaltyMode === 'hard'
      ? t('flow.lobby.penaltyModeHard')
      : t('flow.lobby.penaltyModeEasy'),
    t('flow.lobby.rulesTurnLengths', {
      list: view.turnDurationsSec.join('·'),
    }),
  ]
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="border-ink flex w-full cursor-pointer items-center gap-3 rounded-[18px] border-4 bg-white px-4 py-3 text-left shadow-[4px_4px_0_#1a1a2e] lg:hidden"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold">
          {t('flow.lobby.rules')}
        </span>
        <span className="text-ink-muted block truncate text-sm font-medium">
          {parts.join(' · ')}
        </span>
      </span>
      <span aria-hidden className="text-lg">
        ✎
      </span>
    </button>
  )
}

/**
 * The Game settings (Lobby layout A). On lg+ they sit inline in the host rail. Below lg the same
 * element becomes a bottom sheet behind {@link RulesSummary}, so every control renders exactly
 * once and no setting state is duplicated between breakpoints.
 */
export default function LobbyHostSettings({
  view,
  hostControls,
  pendingFormat,
  sheetOpen,
  onOpenSheet,
  onCloseSheet,
  onRequestPlayFormat,
  onConfirmPlayFormatSwitch,
  onCancelPlayFormatSwitch,
  actions,
}: LobbyHostSettingsProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const summaryRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  // The sheet is a phone-only mode: crossing to lg (a tablet rotating) puts the settings back in
  // the rail, so drop the sheet rather than leave a modal dialog wrapped around the rail.
  const wide = useMediaQuery(LG_QUERY, false)
  const sheetShown = sheetOpen && !wide

  useEffect(() => {
    if (sheetOpen && wide) {
      onCloseSheet()
    }
  }, [sheetOpen, wide, onCloseSheet])

  useEffect(() => {
    if (!sheetShown) {
      return
    }
    doneRef.current?.focus()
    const summary = summaryRef.current
    const onKey = (event: KeyboardEvent) => {
      // A control inside the sheet (the Turn length editor) may claim Escape for itself.
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onCloseSheet()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      summary?.focus()
    }
  }, [sheetShown, onCloseSheet])

  const rows = (
    <>
      <SettingRow label={t('flow.lobby.playFormat')}>
        <PlayFormatControl
          playFormat={view.playFormat}
          hostControls={hostControls}
          pendingFormat={pendingFormat}
          onRequest={onRequestPlayFormat}
          onConfirm={onConfirmPlayFormatSwitch}
          onCancel={onCancelPlayFormatSwitch}
        />
      </SettingRow>
      <SettingRow label={t('flow.lobby.round2Mode')}>
        <Round2ModeControl
          round2Mode={view.round2Mode}
          hostControls={hostControls}
          onSelect={(mode) => {
            actions.updateSettings({ round2Mode: mode })
          }}
        />
      </SettingRow>
      <SettingRow label={t('flow.lobby.entriesEach')}>
        <Stepper
          value={String(view.entriesPerPlayer)}
          onDecrement={
            hostControls
              ? () => {
                  const next = view.entriesPerPlayer - 1
                  if (next >= MIN_ENTRIES_PER_PLAYER) {
                    actions.updateSettings({ entriesPerPlayer: next })
                  }
                }
              : undefined
          }
          onIncrement={
            hostControls
              ? () => {
                  const next = view.entriesPerPlayer + 1
                  if (next <= MAX_ENTRIES_PER_PLAYER) {
                    actions.updateSettings({ entriesPerPlayer: next })
                  }
                }
              : undefined
          }
          decrementDisabled={
            !hostControls || view.entriesPerPlayer <= MIN_ENTRIES_PER_PLAYER
          }
          incrementDisabled={
            !hostControls || view.entriesPerPlayer >= MAX_ENTRIES_PER_PLAYER
          }
        />
      </SettingRow>
      <SettingRow label={t('flow.lobby.penaltyMode')}>
        <PenaltyModeControl
          penaltyMode={view.penaltyMode}
          hostControls={hostControls}
          onSelect={(mode) => {
            actions.updateSettings({ penaltyMode: mode })
          }}
        />
      </SettingRow>
      <SettingRow label={t('flow.lobby.turnLength')} wide>
        <TurnLengthControl
          turnDurationsSec={view.turnDurationsSec}
          round2Mode={view.round2Mode}
          hostControls={hostControls}
          onCommit={(turnDurationsSec) => {
            actions.updateSettings({ turnDurationsSec })
          }}
        />
      </SettingRow>
    </>
  )

  return (
    <>
      <RulesSummary view={view} buttonRef={summaryRef} onOpen={onOpenSheet} />
      <div
        className={
          sheetShown
            ? 'max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:flex max-lg:flex-col max-lg:justify-end'
            : 'max-lg:hidden'
        }
      >
        {sheetShown && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('flow.lobby.rulesDone')}
            onClick={onCloseSheet}
            className="absolute inset-0 bg-[#1a1a2e]/50 lg:hidden"
          />
        )}
        <div
          role={sheetShown ? 'dialog' : undefined}
          aria-modal={sheetShown || undefined}
          aria-labelledby={sheetShown ? titleId : undefined}
          className="max-lg:border-ink relative max-lg:max-h-[85vh] max-lg:overflow-y-auto max-lg:rounded-t-[22px] max-lg:border-x-[5px] max-lg:border-t-[5px] max-lg:bg-white max-lg:px-5 max-lg:pt-4 max-lg:pb-6"
        >
          <div className="flex items-center justify-between gap-3 lg:hidden">
            <h2 id={titleId} className="text-xl font-bold">
              {t('flow.lobby.rules')}
            </h2>
            <button
              ref={doneRef}
              type="button"
              onClick={onCloseSheet}
              className="border-ink bg-toy-yellow rounded-xl border-[3px] px-3 py-1 text-sm font-bold"
            >
              {t('flow.lobby.rulesDone')}
            </button>
          </div>
          {rows}
        </div>
      </div>
    </>
  )
}
