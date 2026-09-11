import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'

/**
 * Shipped Hat UI primitives — chunky ink border plus a hard offset shadow (no blur).
 * Used across production game views for cards, buttons, chips, and steppers.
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

/** A big tactile action button in one of the Hat color variants. */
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

interface StepperProps {
  label: string
  value: string
  valueWidth?: string
  onDecrement?: () => void
  onIncrement?: () => void
  decrementDisabled?: boolean
  incrementDisabled?: boolean
}

/** A bounded numeric control with chunky +/- buttons. */
export function Stepper({
  label,
  value,
  valueWidth = 'w-10',
  onDecrement,
  onIncrement,
  decrementDisabled = false,
  incrementDisabled = false,
}: StepperProps) {
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">{label}</div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={decrementDisabled}
          onClick={onDecrement}
          className="border-ink bg-toy-yellow h-10 w-10 cursor-pointer rounded-xl border-[3px] text-2xl font-bold disabled:cursor-not-allowed disabled:opacity-40"
        >
          –
        </button>
        <span
          className={`text-center text-3xl font-bold whitespace-nowrap ${valueWidth}`}
        >
          {value}
        </span>
        <button
          type="button"
          disabled={incrementDisabled}
          onClick={onIncrement}
          className="border-ink bg-toy-yellow h-10 w-10 cursor-pointer rounded-xl border-[3px] text-2xl font-bold disabled:cursor-not-allowed disabled:opacity-40"
        >
          +
        </button>
      </div>
    </div>
  )
}
