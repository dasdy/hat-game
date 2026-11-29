import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker, Stepper } from '../ui/primitives'
import type { GameActions } from './connection'
import type { GameView } from './gameView'
import type { LobbyStartBlockReason } from './connection'
import { MAX_ENTRIES_PER_PLAYER, MIN_ENTRIES_PER_PLAYER } from './lobbyBounds'
import type { PlayFormat } from './protocol'
import PenaltyModeControl from './PenaltyModeControl'
import PlayFormatControl from './PlayFormatControl'
import Round2ModeControl from './Round2ModeControl'
import TurnLengthControl from './TurnLengthControl'

interface LobbyHostSettingsProps {
  view: GameView
  hostControls: boolean
  canStart: boolean
  startBlock: LobbyStartBlockReason | null
  pendingFormat: PlayFormat | null
  onRequestPlayFormat: (format: PlayFormat) => void
  onConfirmPlayFormatSwitch: () => void
  onCancelPlayFormatSwitch: () => void
  actions: GameActions
}

/**
 * One lobby setting: label on the left, control on the right (stacked on narrow screens). Rows
 * align on the label column, so controls of different heights never leave a ragged edge.
 */
function SettingRow({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="border-ink/15 grid gap-1.5 border-b-2 border-dashed py-2.5 last:border-b-0 sm:grid-cols-[9rem_1fr] sm:items-center sm:gap-3">
      <div id={id} className="text-sm font-semibold opacity-60">
        {label}
      </div>
      <div role="group" aria-labelledby={id} className="min-w-0">
        {children}
      </div>
    </div>
  )
}

/**
 * The lobby settings card: a two-column form of the Game settings, and a footer strip that
 * holds Lock & start (or, for non-Hosts, the waiting note).
 */
export default function LobbyHostSettings({
  view,
  hostControls,
  canStart,
  startBlock,
  pendingFormat,
  onRequestPlayFormat,
  onConfirmPlayFormatSwitch,
  onCancelPlayFormatSwitch,
  actions,
}: LobbyHostSettingsProps) {
  const { t } = useTranslation()

  return (
    <Sticker>
      <div className="grid gap-x-10 px-5 py-2 lg:grid-cols-2">
        {/* Stacked below lg, this column's last row still needs its divider. */}
        <div className="max-lg:[&>*:last-child]:border-b-2">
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
        </div>
        <div>
          <SettingRow label={t('flow.lobby.penaltyMode')}>
            <PenaltyModeControl
              penaltyMode={view.penaltyMode}
              hostControls={hostControls}
              onSelect={(mode) => {
                actions.updateSettings({ penaltyMode: mode })
              }}
            />
          </SettingRow>
          <SettingRow label={t('flow.lobby.turnLength')}>
            <TurnLengthControl
              turnDurationsSec={view.turnDurationsSec}
              round2Mode={view.round2Mode}
              hostControls={hostControls}
              onCommit={(turnDurationsSec) => {
                actions.updateSettings({ turnDurationsSec })
              }}
            />
          </SettingRow>
        </div>
      </div>
      <div className="border-ink bg-cream flex flex-wrap items-center justify-end gap-x-4 gap-y-2 rounded-b-[17px] border-t-[5px] px-5 py-3">
        {hostControls ? (
          <>
            {startBlock && (
              <p className="mr-auto text-sm font-medium opacity-60">
                {t(startBlock.key, startBlock.params ?? {})}
              </p>
            )}
            <ChunkyButton
              className="rounded-2xl border-4 py-3 text-xl max-sm:w-full max-sm:px-3 max-sm:text-lg"
              disabled={!canStart}
              onClick={() => {
                actions.lockRoster()
              }}
            >
              {t('flow.lobby.lockStart')}
            </ChunkyButton>
          </>
        ) : (
          <p className="mr-auto text-sm font-medium opacity-60">
            {t('flow.lobby.waiting')}
          </p>
        )}
      </div>
    </Sticker>
  )
}
