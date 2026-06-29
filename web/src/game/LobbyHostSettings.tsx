import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker, Stepper } from '../ui/primitives'
import type { GameActions, GameView } from './connection'
import type { LobbyStartBlockReason } from './connection'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MAX_TURN_DURATION_SEC,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from './lobbyBounds'
import type { PlayFormat } from './protocol'
import PlayFormatControl from './PlayFormatControl'
import Round2ModeControl from './Round2ModeControl'

interface LobbyHostSettingsProps {
  view: GameView
  isFFA: boolean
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
  isFFA,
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
  const teams = view.teams

  return (
    <Sticker className="flex w-[290px] flex-none flex-col gap-4 p-[18px]">
      <div className="text-xl font-bold">{t('flow.lobby.settings')}</div>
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
        valueWidth="w-16"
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
      {!isFFA && (
        <div>
          <div className="mb-1.5 text-sm font-semibold opacity-60">
            {t('flow.lobby.teamCount')}
          </div>
          <div className="text-3xl font-bold">{teams.length}</div>
          <p className="mt-1 text-xs font-medium opacity-50">
            {t('flow.lobby.teamCountHint', {
              min: MIN_TEAMS,
              max: MAX_TEAMS,
            })}
          </p>
        </div>
      )}
      {hostControls ? (
        <>
          {startBlock && (
            <p className="text-sm font-medium opacity-60">
              {t(startBlock.key, startBlock.params)}
            </p>
          )}
          <ChunkyButton
            className="mt-0.5 rounded-2xl border-4 py-3.5 text-xl"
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
    </Sticker>
  )
}
