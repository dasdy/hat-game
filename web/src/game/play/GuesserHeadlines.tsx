import { useTranslation } from 'react-i18next'

export default function GuesserHeadlines({
  youName,
  describerName,
  teamName,
  isFFA,
  isGuesser,
}: {
  youName: string
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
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
      <div className="text-[28px] font-bold">{headline}</div>
      <div className="mt-1 text-[17px] font-medium opacity-55">{subline}</div>
    </div>
  )
}
