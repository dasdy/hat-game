import type { ComponentPropsWithRef, CSSProperties, ReactNode } from 'react'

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
  green: 'border-ink bg-toy-green text-ink',
  yellow: 'border-ink bg-toy-yellow text-ink',
  'red-outline': 'border-toy-red bg-white text-danger-ink',
  white: 'border-ink bg-white text-ink',
}

/** The lift follows the size; the red outline casts a red shadow, every other variant ink. */
const sizeClasses = {
  md: {
    box: 'rounded-[20px] border-[5px] px-8 py-4 text-xl',
    shadow: 'shadow-[6px_6px_0_#1a1a2e]',
    redShadow: 'shadow-[6px_6px_0_#ff5a5f]',
  },
  // Inline confirms and other secondary pieces: still a 44px tap target, on the Piece lift.
  sm: {
    box: 'min-h-11 rounded-[14px] border-4 px-4 py-1.5 text-base',
    shadow: 'shadow-[4px_4px_0_#1a1a2e]',
    redShadow: 'shadow-[4px_4px_0_#ff5a5f]',
  },
} as const

type ChunkyButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: Variant
  size?: keyof typeof sizeClasses
}

/** A big tactile action button in one of the Hat color variants. */
export function ChunkyButton({
  variant = 'green',
  size = 'md',
  className = '',
  ...props
}: ChunkyButtonProps) {
  const sized = sizeClasses[size]
  const shadow = variant === 'red-outline' ? sized.redShadow : sized.shadow
  return (
    <button
      className={`cursor-pointer font-bold text-balance ${sized.box} ${variantClasses[variant]} ${shadow} ${className}`}
      {...props}
    />
  )
}

interface PillProps {
  children: ReactNode
  className?: string
  /** For a runtime fill, such as a unit's roster color. */
  style?: CSSProperties
}

/** A rounded chip/badge used for round banners and role tags. */
export function Pill({ children, className = '', style }: PillProps) {
  return (
    <span
      style={style}
      className={`border-ink inline-flex items-center gap-2 rounded-full border-4 px-5 py-2 font-bold ${className}`}
    >
      {children}
    </span>
  )
}

interface StepperProps {
  /** Omit when the surrounding layout supplies the label (the lobby settings rows). */
  label?: string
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
      {label && (
        <div className="text-ink-muted mb-1.5 text-sm font-semibold">
          {label}
        </div>
      )}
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

/**
 * A geometric × for round remove buttons. The text glyph sits off the vertical
 * center in the display font, so draw the cross instead of typing it.
 */
export function CloseIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 10 10"
      aria-hidden="true"
      className={`h-2.5 w-2.5 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
    >
      <path d="M2 2l6 6M8 2l-6 6" />
    </svg>
  )
}

interface SegmentedOption<T extends string> {
  value: T
  label: string
}

/**
 * A one-of-N choice as a single bordered pill with a fixed height; labels never wrap. With
 * `onSelect` each option is a button; without it the control is read-only text with the
 * inactive options faded.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: SegmentedOption<T>[]
  value: T
  onSelect?: (value: T) => void
}) {
  return (
    <div className="border-ink flex h-11 w-fit rounded-xl border-[3px] bg-white p-0.5">
      {options.map((option) => {
        const active = option.value === value
        const cls = `flex items-center rounded-lg px-3 text-sm font-bold whitespace-nowrap ${
          active ? 'bg-toy-yellow' : 'text-ink-muted'
        }`
        if (!onSelect) {
          return (
            <span key={option.value} className={cls}>
              {option.label}
            </span>
          )
        }
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              onSelect(option.value)
            }}
            className={`${cls} cursor-pointer ${active ? '' : 'hover:text-ink'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
