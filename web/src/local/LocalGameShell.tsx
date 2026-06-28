import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../toybox/ui'
import {
  addPlayer,
  lockRoster,
  persistState,
  restoreState,
  startPlay,
  type StubEngineState,
} from './stubEngine'
import { useLocalReaper } from './useLocalReaper'

interface LocalGameShellProps {
  initialState?: StubEngineState
  onLeave: () => void
  onDiscarded: () => void
}

/**
 * Placeholder Local game UI for issue 13 — enough controls to prove persist, resume, and
 * reaper wiring. Replaced by the real lobby / submission views in issue 14.
 */
export default function LocalGameShell({
  initialState,
  onLeave,
  onDiscarded,
}: LocalGameShellProps) {
  const { t } = useTranslation()
  const [state, setState] = useState<StubEngineState>(() => {
    if (initialState) {
      return initialState
    }
    const restored = restoreState()
    if (!restored) {
      throw new Error(
        'LocalGameShell mounted without persisted or initial state',
      )
    }
    return restored
  })
  const [newNickname, setNewNickname] = useState('')

  const handleDiscard = useCallback(() => {
    onDiscarded()
  }, [onDiscarded])

  useLocalReaper(handleDiscard)

  function commit(next: StubEngineState) {
    setState(next)
    persistState(next)
  }

  function handleAddPlayer() {
    commit(addPlayer(state, newNickname))
    setNewNickname('')
  }

  function handleLockRoster() {
    commit(lockRoster(state))
  }

  function handleStartPlay() {
    commit(startPlay(state))
  }

  return (
    <section className="flex min-h-full flex-col items-center gap-6 p-14">
      <div className="text-center">
        <h1 className="text-4xl font-bold">{t('flow.local.title')}</h1>
        <p className="mt-2 text-lg font-medium opacity-60">
          {t('flow.local.stage', { stage: state.stage })}
        </p>
      </div>

      <ul className="w-full max-w-md space-y-2 text-left">
        {state.players.map((player) => (
          <li
            key={player.id}
            className="border-ink rounded-xl border-[3px] px-4 py-3 font-semibold"
          >
            {player.nickname}
            {player.isHost && (
              <span className="ml-2 opacity-60">{t('flow.lobby.host')}</span>
            )}
          </li>
        ))}
      </ul>

      {state.stage === 'configuration' && !state.rosterLocked && (
        <div className="flex w-full max-w-md flex-col gap-3">
          <label
            htmlFor="local-add-player"
            className="text-sm font-semibold opacity-60"
          >
            {t('flow.local.addPlayerLabel')}
          </label>
          <input
            id="local-add-player"
            value={newNickname}
            onChange={(event) => {
              setNewNickname(event.target.value)
            }}
            placeholder={t('flow.local.addPlayerPlaceholder')}
            className="border-ink bg-cream rounded-xl border-[3px] px-4 py-3"
          />
          <ChunkyButton
            variant="yellow"
            className="py-3"
            disabled={newNickname.trim() === ''}
            onClick={handleAddPlayer}
          >
            {t('flow.local.addPlayer')}
          </ChunkyButton>
          <ChunkyButton className="py-3" onClick={handleLockRoster}>
            {t('flow.local.lockRoster')}
          </ChunkyButton>
        </div>
      )}

      {state.stage === 'submission' && (
        <ChunkyButton className="py-3" onClick={handleStartPlay}>
          {t('flow.local.startPlay')}
        </ChunkyButton>
      )}

      {state.stage === 'play' && (
        <p className="text-base font-medium opacity-60">
          {t('flow.local.playStub')}
        </p>
      )}

      <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
        {t('flow.local.leave')}
      </ChunkyButton>
    </section>
  )
}
