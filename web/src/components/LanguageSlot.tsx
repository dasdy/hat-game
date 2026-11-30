import { useCallback, useState, type ReactNode } from 'react'
import { ClaimContext } from './languageSlotContext'
import LanguageSwitcher from './LanguageSwitcher'

/**
 * LanguageSlotProvider shows the app-wide language switcher in the top-right corner of the
 * scroller, unless a screen with its own top bar claims it (the play top bar does). The corner
 * switcher sits `absolute` inside the scroller, so on a screen with fixed chrome it collided with
 * the Hat count and the Round pill; a screen that claims the slot renders the switcher in its own
 * bar instead.
 */
export function LanguageSlotProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState(0)
  const claim = useCallback((delta: 1 | -1) => {
    setClaims((count) => count + delta)
  }, [])

  return (
    <ClaimContext.Provider value={claim}>
      {claims === 0 && (
        <div className="bg-cream/80 absolute top-4 right-4 z-10 rounded-lg px-2.5 py-1">
          <LanguageSwitcher />
        </div>
      )}
      {children}
    </ClaimContext.Provider>
  )
}
