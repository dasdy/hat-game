// Developer-mode control surface (issue 78, ADR 0017). A deliberately unmistakable "debug" overlay
// — never styled like normal UI — exposing fast-forward shortcuts for hand-testing late-game
// states, Round boundaries, and the end screen. Mounted only under import.meta.env.DEV (see
// GameRouter / LocalGameRouter), so it is tree-shaken from production builds and real players can
// never reach it. The commands themselves are gated again on the server (HAT_DEV_MODE).

import { useState } from 'react'
import type { DevActions } from '../game/devActions'
import type { GameView } from '../game/gameView'
import { TOTAL_ROUNDS } from '../local/engine/types'

interface DevControl {
  label: string
  onClick: () => void
  enabled: boolean
  hint: string
}

export default function DevPanel({
  view,
  actions,
}: {
  view: GameView
  actions: DevActions
}) {
  const [open, setOpen] = useState(false)

  const isSubmission = view.stage === 'submission'
  const isPlay = view.stage === 'play'
  const turnInProgress = isPlay && view.turn?.phase === 'inProgress'

  const controls: DevControl[] = [
    {
      label: 'Fill gibberish',
      onClick: () => {
        actions.fillEntries()
      },
      enabled: isSubmission,
      hint: 'Submission only',
    },
    {
      label: 'Skip timer',
      onClick: () => {
        actions.skipTimer()
      },
      enabled: turnInProgress,
      hint: 'Turn in progress',
    },
    {
      label: 'Jump to round',
      onClick: () => {
        actions.jumpToRound()
      },
      enabled: isPlay && view.round < TOTAL_ROUNDS,
      hint: 'Not the final round',
    },
    {
      label: 'Jump to finished',
      onClick: () => {
        actions.jumpToFinished()
      },
      enabled: isPlay,
      hint: 'Play only',
    },
    {
      label: 'Demo finished (stats)',
      onClick: () => {
        actions.demoFinished()
      },
      enabled: isPlay,
      hint: 'Play only — fake fun-stats preview',
    },
  ]

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 12,
        left: 12,
        zIndex: 9999,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      }}
    >
      {open ? (
        <div
          style={{
            border: '2px dashed #ff00aa',
            background: '#1a001a',
            color: '#ff8ad8',
            borderRadius: 8,
            padding: 10,
            width: 190,
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
              fontSize: 11,
              letterSpacing: 1,
              textTransform: 'uppercase',
            }}
          >
            <span>⚙ Dev mode</span>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
              }}
              aria-label="Collapse dev panel"
              style={devCloseStyle}
            >
              ×
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {controls.map((control) => (
              <button
                key={control.label}
                type="button"
                onClick={control.onClick}
                disabled={!control.enabled}
                title={control.enabled ? control.label : control.hint}
                style={{
                  ...devButtonStyle,
                  opacity: control.enabled ? 1 : 0.35,
                  cursor: control.enabled ? 'pointer' : 'not-allowed',
                }}
              >
                {control.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setOpen(true)
          }}
          style={{
            ...devButtonStyle,
            border: '2px dashed #ff00aa',
            padding: '6px 12px',
            fontSize: 11,
            letterSpacing: 1,
            textTransform: 'uppercase',
          }}
        >
          ⚙ Dev
        </button>
      )}
    </div>
  )
}

const devButtonStyle: React.CSSProperties = {
  background: '#33001f',
  color: '#ff8ad8',
  border: '1px solid #ff00aa',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12,
  fontFamily: 'inherit',
  textAlign: 'left',
}

const devCloseStyle: React.CSSProperties = {
  background: 'transparent',
  color: '#ff8ad8',
  border: 'none',
  cursor: 'pointer',
  fontSize: 16,
  lineHeight: 1,
  padding: 0,
}
