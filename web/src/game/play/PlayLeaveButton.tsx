import { useTranslation } from 'react-i18next'

export default function PlayLeaveButton({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={onLeave}
      className="mt-2 text-base font-semibold underline opacity-60"
    >
      {t('flow.lobby.leave')}
    </button>
  )
}
