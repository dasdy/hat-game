export const LOCALE_STORAGE_KEY = 'hat.locale'

export type SupportedLocale = 'en' | 'uk'

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}

export function readStoredLocale(): SupportedLocale | null {
  if (!hasLocalStorage()) {
    return null
  }
  const value = localStorage.getItem(LOCALE_STORAGE_KEY)
  if (value === 'en' || value === 'uk') {
    return value
  }
  return null
}

export function writeStoredLocale(locale: SupportedLocale): void {
  if (!hasLocalStorage()) {
    return
  }
  localStorage.setItem(LOCALE_STORAGE_KEY, locale)
}
