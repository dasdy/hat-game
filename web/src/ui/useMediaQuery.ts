import { useCallback, useSyncExternalStore } from 'react'

/** The Tailwind `lg` breakpoint, where the two-column play and lobby layouts kick in. */
export const LG_QUERY = '(min-width: 1024px)'

/** The Tailwind `sm` breakpoint, above which the play dials take their full size. */
export const SM_QUERY = '(min-width: 640px)'

/**
 * Tracks a CSS media query. Use it only where the two layouts are different component trees that
 * must not both mount (each would hold its own state or duplicate controls); plain responsive
 * styling belongs in Tailwind breakpoints. Without `matchMedia` (jsdom) it reports `fallback`.
 */
export function useMediaQuery(query: string, fallback = true): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== 'function') {
        return () => undefined
      }
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => {
        list.removeEventListener('change', onChange)
      }
    },
    [query],
  )
  const getSnapshot = () =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : fallback
  return useSyncExternalStore(subscribe, getSnapshot, () => fallback)
}
