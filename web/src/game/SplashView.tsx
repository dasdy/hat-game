import { useState, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'

interface SplashViewProps {
  initialCode?: string
  busy: boolean
  error: string | null
  hasResumableGame: boolean
  onCreate: () => void
  onJoin: (code: string) => void
  onPlayLocal: () => void
  onResumeLocal: () => void
  onAbandonResumableGame: () => void
}

/**
 * The entry screen: create a new Game (become Host) or join an existing one by its join code.
 * A code prefilled from a shared link lands here ready to submit. When a persisted Local game
 * exists, offers Resume vs Start over; confirming abandonment returns here with full options.
 */
export default function SplashView({
  initialCode = '',
  busy,
  error,
  hasResumableGame,
  onCreate,
  onJoin,
  onPlayLocal,
  onResumeLocal,
  onAbandonResumableGame,
}: SplashViewProps) {
  const { t } = useTranslation()
  const [code, setCode] = useState(initialCode)
  const [confirmStartNew, setConfirmStartNew] = useState(false)

  function submitJoin(event: SyntheticEvent) {
    event.preventDefault()
    const trimmed = code.trim()
    if (trimmed) {
      onJoin(trimmed)
    }
  }

  function handleStartNew() {
    setConfirmStartNew(true)
  }

  function handleConfirmAbandon() {
    setConfirmStartNew(false)
    onAbandonResumableGame()
  }

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-8 p-14 text-center">
      <div>
        <h1 className="text-6xl leading-none font-bold">
          {t('flow.splash.title')}
        </h1>
        <p className="text-ink-muted mt-2 text-xl font-medium">
          {t('flow.splash.tagline')}
        </p>
      </div>

      {hasResumableGame && !confirmStartNew && (
        <Sticker className="w-[320px] p-5">
          <p className="mb-4 text-base font-semibold">
            {t('flow.splash.resumePrompt')}
          </p>
          <div className="flex flex-col gap-3">
            <ChunkyButton
              className="py-3 text-lg"
              disabled={busy}
              onClick={onResumeLocal}
            >
              {t('flow.splash.resumeGame')}
            </ChunkyButton>
            <ChunkyButton
              variant="yellow"
              className="py-3 text-lg"
              disabled={busy}
              onClick={handleStartNew}
            >
              {t('flow.splash.startNew')}
            </ChunkyButton>
          </div>
        </Sticker>
      )}

      {confirmStartNew && (
        <Sticker className="w-[320px] p-5">
          <p className="mb-4 text-base font-semibold">
            {t('flow.splash.abandonConfirm')}
          </p>
          <div className="flex flex-col gap-3">
            <ChunkyButton
              variant="red-outline"
              className="py-3 text-lg"
              onClick={handleConfirmAbandon}
            >
              {t('flow.splash.abandonConfirmYes')}
            </ChunkyButton>
            <ChunkyButton
              className="py-3 text-lg"
              onClick={() => {
                setConfirmStartNew(false)
              }}
            >
              {t('flow.splash.abandonConfirmNo')}
            </ChunkyButton>
          </div>
        </Sticker>
      )}

      {!hasResumableGame && !confirmStartNew && (
        <>
          <ChunkyButton
            className="px-9 py-6 text-2xl"
            disabled={busy}
            onClick={onCreate}
          >
            {busy ? t('flow.splash.creating') : t('flow.splash.createGame')}
          </ChunkyButton>

          <ChunkyButton
            variant="green"
            className="px-9 py-5 text-xl"
            disabled={busy}
            onClick={onPlayLocal}
          >
            {t('flow.splash.playLocal')}
          </ChunkyButton>

          <Sticker className="w-[320px] p-5">
            <form onSubmit={submitJoin} className="flex flex-col gap-3">
              <label
                htmlFor="join-code"
                className="text-ink-muted text-left text-sm font-semibold"
              >
                {t('flow.splash.codeLabel')}
              </label>
              <input
                id="join-code"
                value={code}
                onChange={(event) => {
                  setCode(event.target.value.toUpperCase())
                }}
                placeholder={t('flow.splash.codePlaceholder')}
                autoComplete="off"
                className="border-ink bg-cream rounded-xl border-[3px] px-4 py-3 text-center text-2xl font-bold tracking-[0.3em] uppercase"
              />
              <ChunkyButton
                type="submit"
                variant="yellow"
                className="py-3 text-lg"
                disabled={busy || code.trim() === ''}
              >
                {t('flow.splash.joinGame')}
              </ChunkyButton>
            </form>
          </Sticker>
        </>
      )}

      {error && (
        <p role="alert" className="text-danger-ink text-base font-semibold">
          {error}
        </p>
      )}
    </section>
  )
}
