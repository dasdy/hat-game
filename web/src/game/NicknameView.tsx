import { useState, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'

interface NicknameViewProps {
  joinCode: string
  /** True for the Host who just created this game: they are not "joining" it. */
  createdByYou?: boolean
  initialNickname: string
  onConfirm: (nickname: string) => void
  onBack: () => void
}

/**
 * Nickname confirmation, prefilled from localStorage. Both the Host (after creating) and a
 * joining Player pass through here before entering the lobby.
 */
export default function NicknameView({
  joinCode,
  createdByYou = false,
  initialNickname,
  onConfirm,
  onBack,
}: NicknameViewProps) {
  const { t } = useTranslation()
  const [nickname, setNickname] = useState(initialNickname)

  function submit(event: SyntheticEvent) {
    event.preventDefault()
    const trimmed = nickname.trim()
    if (trimmed) {
      onConfirm(trimmed)
    }
  }

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-7 p-14 text-center">
      <div>
        <h1 className="text-4xl font-bold">{t('flow.nickname.title')}</h1>
        <p className="text-ink-muted mt-2 text-lg font-medium">
          {t(
            createdByYou
              ? 'flow.nickname.subtitleHost'
              : 'flow.nickname.subtitle',
            { code: joinCode },
          )}
        </p>
      </div>

      <Sticker className="w-[340px] p-5">
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            aria-label={t('flow.nickname.label')}
            value={nickname}
            onChange={(event) => {
              setNickname(event.target.value)
            }}
            placeholder={t('flow.nickname.placeholder')}
            maxLength={24}
            autoComplete="off"
            className="border-ink bg-cream rounded-xl border-[3px] px-4 py-3 text-center text-2xl font-bold"
          />
          <ChunkyButton
            type="submit"
            className="py-3 text-lg"
            disabled={nickname.trim() === ''}
          >
            {t('flow.nickname.confirm')}
          </ChunkyButton>
        </form>
      </Sticker>

      <button
        type="button"
        onClick={onBack}
        className="text-ink-muted text-base font-semibold underline"
      >
        {t('flow.nickname.back')}
      </button>
    </section>
  )
}
