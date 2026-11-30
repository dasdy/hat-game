import { useTranslation } from 'react-i18next'

export default function LobbyFooter({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={onLeave}
        className="text-base font-semibold underline opacity-60"
      >
        {t('flow.lobby.leave')}
      </button>
    </div>
  )
}
