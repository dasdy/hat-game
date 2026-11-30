import { createContext, useContext, useLayoutEffect } from 'react'

/** Counts the mounted screens that render the language switcher in their own bar. */
export const ClaimContext = createContext<((delta: 1 | -1) => void) | null>(
  null,
)

/** Hides the corner switcher while the calling screen is mounted; that screen renders its own. */
export function useClaimLanguageSlot() {
  const claim = useContext(ClaimContext)
  useLayoutEffect(() => {
    if (!claim) {
      return
    }
    claim(1)
    return () => {
      claim(-1)
    }
  }, [claim])
}
