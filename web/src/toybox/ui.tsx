import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'

/**
 * Toybox "sticker" primitives — the playful look is a chunky ink border plus a hard
 * offset shadow (no blur). These keep the dense styling DRY across the 11 screens.
 */

interface StickerProps {
  children: ReactNode
  className?: string
  style?: CSSProperties
}

/** A card with the signature chunky border + hard ink shadow. */
export function Sticker({ children, className = '', style }: StickerProps) {
  return (
    <div
      className={`border-ink rounded-[22px] border-[5px] bg-white shadow-[6px_6px_0_#1a1a2e] ${className}`}
      style={style}
    >
      {children}
    </div>
  )
}

type Variant = 'green' | 'yellow' | 'red-outline' | 'white'

const variantClasses: Record<Variant, string> = {
  green: 'border-ink bg-toy-green text-white shadow-[6px_6px_0_#1a1a2e]',
  yellow: 'border-ink bg-toy-yellow text-ink shadow-[6px_6px_0_#1a1a2e]',
  'red-outline':
    'border-toy-red bg-white text-toy-red shadow-[6px_6px_0_#ff5a5f]',
  white: 'border-ink bg-white text-ink shadow-[6px_6px_0_#1a1a2e]',
}

type ChunkyButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
}

/** A big tactile action button in one of the Toybox color variants. */
export function ChunkyButton({
  variant = 'green',
  className = '',
  ...props
}: ChunkyButtonProps) {
  return (
    <button
      className={`cursor-pointer rounded-[20px] border-[5px] px-8 py-4 text-xl font-bold ${variantClasses[variant]} ${className}`}
      {...props}
    />
  )
}

interface PillProps {
  children: ReactNode
  className?: string
}

/** A rounded chip/badge used for round banners and role tags. */
export function Pill({ children, className = '' }: PillProps) {
  return (
    <span
      className={`border-ink inline-flex items-center gap-2 rounded-full border-4 px-5 py-2 font-bold ${className}`}
    >
      {children}
    </span>
  )
}
