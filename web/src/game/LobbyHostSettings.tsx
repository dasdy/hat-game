import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker, Stepper } from '../ui/primitives'
import type { GameActions } from './connection'
import type { GameView } from './gameView'
import type { LobbyStartBlockReason } from './connection'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TURN_DURATION_SEC,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from './lobbyBounds'
import type { PlayFormat } from './protocol'
import PenaltyModeControl from './PenaltyModeControl'
import PlayFormatControl from './PlayFormatControl'
import Round2ModeControl from './Round2ModeControl'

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
    <Sticker className="flex flex-wrap items-end gap-5 p-4">
      <PlayFormatControl
        playFormat={view.playFormat}
        hostControls={hostControls}
        pendingFormat={pendingFormat}
        onRequest={onRequestPlayFormat}
        onConfirm={onConfirmPlayFormatSwitch}
        onCancel={onCancelPlayFormatSwitch}
      />
      <Round2ModeControl
        round2Mode={view.round2Mode}
        hostControls={hostControls}
        onSelect={(mode) => {
          actions.updateSettings({ round2Mode: mode })
        }}
      />
      <PenaltyModeControl
        penaltyMode={view.penaltyMode}
        hostControls={hostControls}
        onSelect={(mode) => {
          actions.updateSettings({ penaltyMode: mode })
        }}
      />
      <Stepper
        label={t('flow.lobby.entriesEach')}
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
      <Stepper
        label={t('flow.lobby.turnLength')}
        value={t('flow.lobby.turnLengthSec', {
          count: view.turnDurationSec,
        })}
        valueWidth="w-20"
        onDecrement={
          hostControls
            ? () => {
                const next = view.turnDurationSec - TURN_DURATION_STEP_SEC
                if (next >= MIN_TURN_DURATION_SEC) {
                  actions.updateSettings({ turnDurationSec: next })
                }
              }
            : undefined
        }
        onIncrement={
          hostControls
            ? () => {
                const next = view.turnDurationSec + TURN_DURATION_STEP_SEC
                if (next <= MAX_TURN_DURATION_SEC) {
                  actions.updateSettings({ turnDurationSec: next })
                }
              }
            : undefined
        }
        decrementDisabled={
          !hostControls || view.turnDurationSec <= MIN_TURN_DURATION_SEC
        }
        incrementDisabled={
          !hostControls || view.turnDurationSec >= MAX_TURN_DURATION_SEC
        }
      />
      <div className="flex flex-1 flex-col items-end gap-1.5">
        {hostControls ? (
          <>
            {startBlock && (
              <p className="text-right text-sm font-medium opacity-60">
                {t(startBlock.key, startBlock.params)}
              </p>
            )}
            <ChunkyButton
              className="rounded-2xl border-4 py-3.5 text-xl"
              disabled={!canStart}
              onClick={() => {
                actions.lockRoster()
              }}
            >
              {t('flow.lobby.lockStart')}
            </ChunkyButton>
          </>
        ) : (
          <p className="text-sm font-medium opacity-60">
            {t('flow.lobby.waiting')}
          </p>
        )}
      </div>
    </Sticker>
  )
}
