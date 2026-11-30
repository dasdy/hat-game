import { useTranslation } from 'react-i18next'

export default function PlayLeaveButton({
  onLeave,
  className = 'mt-2',
}: {
  onLeave: () => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={onLeave}
      className={`text-base font-semibold underline opacity-60 ${className}`}
    >
      {t('flow.lobby.leave')}
    </button>
  )
}
