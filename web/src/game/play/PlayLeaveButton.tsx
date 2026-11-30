import { useContext, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import InlineConfirm from '../../ui/InlineConfirm'
import { ConfirmLeaveContext } from '../confirmLeaveContext'

/**
 * Leave for the Submission and Play screens. When ConfirmLeaveContext is on (online), the first
 * tap swaps the link for an inline confirm with Stay as the safe primary.
 */
export default function PlayLeaveButton({
  onLeave,
  className = 'mt-2',
}: {
  onLeave: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const needsConfirm = useContext(ConfirmLeaveContext)
  const [confirming, setConfirming] = useState(false)
  const refocusLink = useRef(false)

  if (confirming) {
    return (
      <InlineConfirm
        className={`w-full max-w-72 ${className}`}
        message={t('flow.lobby.leaveConfirm')}
        confirmLabel={t('flow.lobby.leaveConfirmYes')}
        cancelLabel={t('flow.lobby.leaveConfirmNo')}
        onConfirm={onLeave}
        onCancel={() => {
          refocusLink.current = true
          setConfirming(false)
        }}
      />
    )
  }

  return (
    <button
      ref={(node) => {
        if (node && refocusLink.current) {
          refocusLink.current = false
          node.focus()
        }
      }}
      type="button"
      onClick={() => {
        if (needsConfirm) {
          setConfirming(true)
        } else {
          onLeave()
        }
      }}
      className={`text-ink-muted text-base font-semibold underline ${className}`}
    >
      {t('flow.lobby.leave')}
    </button>
  )
}
