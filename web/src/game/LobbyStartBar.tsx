import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import type { LobbyStartBlockReason } from './connection'

interface LobbyStartBarProps {
  hostControls: boolean
  canStart: boolean
  startBlock: LobbyStartBlockReason | null
  onStart: () => void
}

/**
 * Lock & start, pinned to the bottom of the host rail on lg+ and to the bottom of the screen on a
 * phone (Lobby layout A). The block reason sits right above the button, in words, so a disabled
 * Start always says why. Non-Hosts see the waiting note in the same spot.
 */
export default function LobbyStartBar({
  hostControls,
  canStart,
  startBlock,
  onStart,
}: LobbyStartBarProps) {
  const { t } = useTranslation()
  return (
    <div className="border-ink bg-cream flex flex-col gap-2 max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:-mx-4 max-lg:border-t-4 max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:rounded-b-[17px] lg:border-t-[5px] lg:px-5 lg:py-4">
      {hostControls ? (
        <>
          {startBlock && (
            <p className="text-ink-muted text-sm font-medium">
              {t(startBlock.key, startBlock.params ?? {})}
            </p>
          )}
          <ChunkyButton
            className="w-full rounded-2xl border-4 px-3 py-3 text-xl lg:text-lg"
            disabled={!canStart}
            onClick={onStart}
          >
            {t('flow.lobby.lockStart')}
          </ChunkyButton>
        </>
      ) : (
        <p className="text-ink-muted text-sm font-medium">
          {t('flow.lobby.waiting')}
        </p>
      )}
    </div>
  )
}
