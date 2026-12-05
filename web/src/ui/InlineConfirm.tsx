import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ChunkyButton } from './primitives'

interface InlineConfirmProps {
  message: ReactNode
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
  className?: string
}

/**
 * A second step for a destructive action, rendered in place of the control that raised it rather
 * than in a modal. The safe choice is the green primary and takes focus, so Enter or a stray
 * second tap keeps things as they were; the destructive choice is a red outline (the Red Outline
 * Rule). Escape cancels.
 */
export default function InlineConfirm({
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  className = '',
}: InlineConfirmProps) {
  const messageId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  return (
    // The group only listens for Escape and stops clicks reaching a parent picker (a lobby team
    // column); its buttons are the interactive parts.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="group"
      aria-labelledby={messageId}
      onClick={(event) => {
        event.stopPropagation()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
      className={`border-ink rounded-[14px] border-[3px] bg-white p-3 text-left shadow-[3px_3px_0_#1a1a2e] ${className}`}
    >
      <p id={messageId} className="mb-3 text-sm font-semibold text-pretty">
        {message}
      </p>
      <div className="flex flex-wrap gap-3">
        <ChunkyButton ref={cancelRef} size="sm" onClick={onCancel}>
          {cancelLabel}
        </ChunkyButton>
        <ChunkyButton variant="red-outline" size="sm" onClick={onConfirm}>
          {confirmLabel}
        </ChunkyButton>
      </div>
    </div>
  )
}
