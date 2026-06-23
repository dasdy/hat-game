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
            {index > 0 && <span className="text-neutral-300">|</span>}
            <button
              type="button"
              aria-pressed={isActive}
              className={
                isActive
                  ? 'font-semibold text-neutral-900'
                  : 'text-neutral-500 hover:text-neutral-700'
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
