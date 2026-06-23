import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import enCommon from '../locales/en/common.json'
import enErrors from '../locales/en/errors.json'
import ukCommon from '../locales/uk/common.json'
import ukErrors from '../locales/uk/errors.json'
import {
  readStoredLocale,
  writeStoredLocale,
  type SupportedLocale,
} from './storage'

export const supportedLocales: SupportedLocale[] = ['en', 'uk']

function localeFromNavigator(): SupportedLocale | null {
  const languages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language]

  for (const language of languages) {
    const normalized = language.toLowerCase()
    if (normalized === 'uk' || normalized.startsWith('uk-')) {
      return 'uk'
    }
    if (normalized === 'en' || normalized.startsWith('en-')) {
      return 'en'
    }
  }

  return null
}

export function detectLocale(): SupportedLocale {
  return readStoredLocale() ?? localeFromNavigator() ?? 'en'
}

function syncDocumentLocale(locale: string): void {
  document.documentElement.lang = locale
  document.title = i18n.t('common:appTitle')
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { common: enCommon, errors: enErrors },
    uk: { common: ukCommon, errors: ukErrors },
  },
  lng: detectLocale(),
  fallbackLng: 'en',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
})

i18n.on('languageChanged', (locale) => {
  writeStoredLocale(locale as SupportedLocale)
  syncDocumentLocale(locale)
})

syncDocumentLocale(i18n.language)

export {
  readStoredLocale,
  writeStoredLocale,
  type SupportedLocale,
} from './storage'
export default i18n
