import { useTranslation } from 'react-i18next'
import { supportedLocales, type SupportedLocale } from '../i18n'

const localeLabels: Record<SupportedLocale, string> = {
  en: 'EN',
  uk: 'UA',
}

export default function LanguageSwitcher() {
  const { i18n } = useTranslation()
  const activeLocale = i18n.language as SupportedLocale

  return (
    <div className="flex gap-1 text-sm" role="group" aria-label="Language">
      {supportedLocales.map((locale, index) => {
        const isActive = activeLocale === locale
        return (
          <span key={locale} className="flex items-center gap-1">
            {index > 0 && <span className="text-ink-muted">|</span>}
            <button
              type="button"
              aria-pressed={isActive}
              className={
                isActive
                  ? 'text-ink font-semibold'
                  : 'text-ink-muted hover:text-ink'
              }
              onClick={() => void i18n.changeLanguage(locale)}
            >
              {localeLabels[locale]}
            </button>
          </span>
        )
      })}
    </div>
  )
}
