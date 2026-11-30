import { useTranslation } from 'react-i18next'

export default function GuesserHeadlines({
  youName,
  describerName,
  teamName,
  isFFA,
  isGuesser,
  compact = false,
}: {
  youName: string
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
  compact?: boolean
}) {
  const { t } = useTranslation()

  const headline =
    isGuesser && youName
      ? t('flow.play.guesserTitleNamed', { name: youName })
      : t('flow.play.describing', { name: describerName })

  let subline: string
  if (isFFA && isGuesser) {
    subline = t('flow.play.guessingFFANamed', { describer: describerName })
  } else if (isGuesser) {
    subline = t('flow.play.guessingForNamed', {
      team: teamName,
      describer: describerName,
    })
  } else if (youName) {
    subline = t('flow.play.watcherNamed', { name: youName, team: teamName })
  } else {
    subline = t('flow.play.youWatch', { team: teamName })
  }

  return (
    <div className="text-center">
      <div className={`font-bold ${compact ? 'text-xl' : 'text-[28px]'}`}>
        {headline}
      </div>
      <div
        className={`text-ink-muted mt-1 font-medium ${compact ? 'text-sm' : 'text-[17px]'}`}
      >
        {subline}
      </div>
    </div>
  )
}
