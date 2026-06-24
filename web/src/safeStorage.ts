// hasLocalStorage reports whether localStorage is usable. Access can throw (e.g. Safari private
// mode), so the probe is guarded; callers fall back to in-memory/no-op behavior when it returns
// false. Shared by the identity-hint store (storage.ts) and the locale store (i18n/storage.ts).
export function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}
