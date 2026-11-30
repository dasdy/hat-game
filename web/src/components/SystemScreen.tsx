import type { ReactNode } from 'react'
import { Sticker } from '../ui/primitives'

interface SystemScreenProps {
  title: string
  body?: string
  /** Announce the title to assistive tech (errors, removals, a lost seat). */
  alert?: boolean
  /** ChunkyButtons, primary first. They stack full width inside the card. */
  children?: ReactNode
}

/**
 * The one shape for every screen that stands outside the game flow: connecting, loading, a fatal
 * error, a game that ended, a seat taken by another tab, a removal. It follows the Splash: the
 * cream table with one paper Sticker holding a headline, a Muted Ink line, and the actions stacked
 * primary first. Leave is always the white button, never a toy color, because it neither advances
 * the game (green) nor marks a selection (yellow).
 */
export default function SystemScreen({
  title,
  body,
  alert = false,
  children,
}: SystemScreenProps) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center px-4 py-14">
      <Sticker className="flex w-full max-w-[380px] flex-col gap-5 px-6 py-7 text-center sm:px-8">
        <div className="flex flex-col gap-2">
          <h1
            role={alert ? 'alert' : undefined}
            className="text-2xl leading-tight font-bold text-balance"
          >
            {title}
          </h1>
          {body && (
            <p className="text-ink-muted text-base font-medium text-pretty">
              {body}
            </p>
          )}
        </div>
        {children && <div className="flex flex-col gap-3">{children}</div>}
      </Sticker>
    </section>
  )
}
