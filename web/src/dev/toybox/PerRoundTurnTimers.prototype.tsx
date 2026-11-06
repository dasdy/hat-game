/* eslint-disable react-refresh/only-export-components -- PROTOTYPE, throwaway */
import { useState, type ReactNode } from 'react'
import {
  MAX_TURN_DURATION_SEC,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from '../../game/lobbyBounds'
import type { Round2Mode } from '../../game/protocol'
import { Sticker, Stepper } from '../../ui/primitives'

/**
 * PROTOTYPE — throwaway (issue 85, per-Round Turn timers). Four lobby layouts for three
 * per-Round Turn lengths, mounted in the Toybox Lobby screen and switched by `?variant=A..D`.
 * `?host=0` shows the read-only (non-Host / post-lock) state. Copy is hard-coded English on
 * purpose; the winner gets real i18n keys when folded in. Do not import from production code.
 */

export type Timers = [number, number, number]

export const VARIANTS = [
  { key: 'A', name: 'Three steppers in the bar' },
  { key: 'B', name: 'Round cards row' },
  { key: 'C', name: 'Summary chip + slider popover' },
  { key: 'D', name: 'Value grid + presets' },
]

const VALUES: number[] = []
for (
  let s = MIN_TURN_DURATION_SEC;
  s <= MAX_TURN_DURATION_SEC;
  s += TURN_DURATION_STEP_SEC
)
  VALUES.push(s)

interface RoundMeta {
  n: 1 | 2 | 3
  emoji: string
  name: string
  hint: string
  accent: string // tailwind bg class
}

function rounds(round2Mode: Round2Mode): RoundMeta[] {
  return [
    {
      n: 1,
      emoji: '🗣️',
      name: 'Alias',
      hint: 'Explain in words',
      accent: 'bg-toy-blue',
    },
    round2Mode === 'drawing'
      ? {
          n: 2,
          emoji: '✏️',
          name: 'Drawing',
          hint: 'Sketching takes longer',
          accent: 'bg-toy-purple',
        }
      : {
          n: 2,
          emoji: '🎭',
          name: 'Charades',
          hint: 'Act it out, no words',
          accent: 'bg-toy-purple',
        },
    {
      n: 3,
      emoji: '⚡',
      name: 'One word',
      hint: 'Lightning round',
      accent: 'bg-toy-red',
    },
  ]
}

const clamp = (s: number) =>
  Math.min(MAX_TURN_DURATION_SEC, Math.max(MIN_TURN_DURATION_SEC, s))

export interface SlotProps {
  timers: Timers
  setRound: (i: number, sec: number) => void
  setAll: (t: Timers) => void
  host: boolean
  round2Mode: Round2Mode
}

export function usePrototypeTimers() {
  const [timers, setTimers] = useState<Timers>([60, 60, 60])
  return {
    timers,
    setRound: (i: number, sec: number) => {
      setTimers((t) => {
        const next = [...t] as Timers
        next[i] = clamp(sec)
        return next
      })
    },
    setAll: setTimers,
  }
}

function Label({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 text-sm font-semibold opacity-60">{children}</div>
  )
}

// ---------------------------------------------------------------- A: three steppers in the bar
// Literal reading of the issue: the shipped Stepper, three times, inside the settings Sticker.

function VariantABar({ timers, setRound, host, round2Mode }: SlotProps) {
  return (
    <div className="border-ink/15 flex flex-col rounded-2xl border-3 border-dashed px-3 pt-2 pb-3">
      <div className="mb-2 text-xs font-bold tracking-wide uppercase opacity-50">
        Turn length per round
      </div>
      <div className="flex flex-wrap gap-5">
        {rounds(round2Mode).map((r, i) => (
          <Stepper
            key={r.n}
            label={`R${String(r.n)} · ${r.emoji} ${r.name}`}
            value={`${String(timers[i])}s`}
            valueWidth="w-16"
            onDecrement={
              host
                ? () => {
                    setRound(i, timers[i] - TURN_DURATION_STEP_SEC)
                  }
                : undefined
            }
            onIncrement={
              host
                ? () => {
                    setRound(i, timers[i] + TURN_DURATION_STEP_SEC)
                  }
                : undefined
            }
            decrementDisabled={!host || timers[i] <= MIN_TURN_DURATION_SEC}
            incrementDisabled={!host || timers[i] >= MAX_TURN_DURATION_SEC}
          />
        ))}
      </div>
      <div className="mt-2 text-xs font-medium opacity-50">
        Tip: give drawing more time, make the last round a lightning round.
      </div>
    </div>
  )
}

// --------------------------------------------------------------------- B: round cards row
// The clock leaves the settings bar and gets its own row: one big card per Round, with the
// Round's rule up front and a fill bar so the three lengths compare at a glance.

function VariantBBelow({ timers, setRound, host, round2Mode }: SlotProps) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-baseline gap-3">
        <h2 className="text-xl font-bold">Turn clock</h2>
        <span className="text-sm font-medium opacity-60">
          Each round gets its own length — more time to draw, less for the
          lightning round.
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {rounds(round2Mode).map((r, i) => {
          const pct =
            ((timers[i] - MIN_TURN_DURATION_SEC) /
              (MAX_TURN_DURATION_SEC - MIN_TURN_DURATION_SEC)) *
              85 +
            15
          return (
            <Sticker key={r.n} className="overflow-hidden">
              <div
                className={`${r.accent} border-ink flex items-center gap-2 border-b-[5px] px-4 py-2 text-white`}
              >
                <span className="text-sm font-bold opacity-80">
                  ROUND {r.n}
                </span>
                <span className="ml-auto text-2xl">{r.emoji}</span>
              </div>
              <div className="px-4 pt-3 pb-4">
                <div className="text-lg font-bold">{r.name}</div>
                <div className="text-sm font-medium opacity-60">{r.hint}</div>
                <div className="mt-3 flex items-center justify-between">
                  {host && (
                    <button
                      type="button"
                      disabled={timers[i] <= MIN_TURN_DURATION_SEC}
                      onClick={() => {
                        setRound(i, timers[i] - TURN_DURATION_STEP_SEC)
                      }}
                      className="border-ink bg-toy-yellow h-11 w-11 rounded-xl border-[3px] text-2xl font-bold disabled:opacity-40"
                    >
                      –
                    </button>
                  )}
                  <span className="flex-1 text-center text-5xl font-bold tabular-nums">
                    {timers[i]}
                    <span className="text-2xl opacity-60">s</span>
                  </span>
                  {host && (
                    <button
                      type="button"
                      disabled={timers[i] >= MAX_TURN_DURATION_SEC}
                      onClick={() => {
                        setRound(i, timers[i] + TURN_DURATION_STEP_SEC)
                      }}
                      className="border-ink bg-toy-yellow h-11 w-11 rounded-xl border-[3px] text-2xl font-bold disabled:opacity-40"
                    >
                      +
                    </button>
                  )}
                </div>
                <div className="border-ink mt-3 h-4 overflow-hidden rounded-full border-[3px] bg-white">
                  <div
                    className={`${r.accent} h-full transition-all`}
                    style={{ width: `${String(pct)}%` }}
                  />
                </div>
              </div>
            </Sticker>
          )
        })}
      </div>
    </div>
  )
}

function VariantBBar({ timers }: SlotProps) {
  // The bar keeps a tiny pointer so the setting is still discoverable there.
  return (
    <div>
      <Label>Turn length</Label>
      <div className="text-3xl font-bold">{timers.join(' / ')}s</div>
      <div className="text-xs font-medium opacity-50">
        set per round below ↓
      </div>
    </div>
  )
}

// ------------------------------------------------------------ C: summary chip + slider popover
// The bar stays as slim as today: one control showing all three values. Tapping it opens an
// editor with a slider per Round. Non-Hosts see the chip only.

function VariantCBar({
  timers,
  setRound,
  setAll,
  host,
  round2Mode,
}: SlotProps) {
  const [open, setOpen] = useState(false)
  const rs = rounds(round2Mode)
  const chip = (
    <div className="flex items-center gap-1.5">
      {rs.map((r, i) => (
        <span
          key={r.n}
          className="border-ink flex items-center gap-1 rounded-xl border-[3px] bg-white px-2 py-1 text-lg font-bold"
          title={`Round ${String(r.n)} · ${r.name}`}
        >
          <span className="text-base">{r.emoji}</span>
          {timers[i]}s
        </span>
      ))}
    </div>
  )
  return (
    <div className="relative">
      <Label>Turn length</Label>
      {host ? (
        <button
          type="button"
          onClick={() => {
            setOpen((o) => !o)
          }}
          className="flex items-center gap-2 rounded-2xl"
        >
          {chip}
          <span className="border-ink bg-toy-yellow rounded-xl border-[3px] px-2 py-1 text-sm font-bold">
            {open ? 'Done' : 'Edit'}
          </span>
        </button>
      ) : (
        chip
      )}
      {open && host && (
        <div className="border-ink absolute bottom-full left-0 z-20 mb-3 w-[360px] rounded-[22px] border-[5px] bg-white p-4 shadow-[6px_6px_0_#1a1a2e]">
          <div className="mb-3 text-sm font-bold">Turn length per round</div>
          {rs.map((r, i) => (
            <div key={r.n} className="mb-3">
              <div className="flex items-baseline justify-between">
                <span className="font-bold">
                  {r.emoji} R{r.n} · {r.name}
                </span>
                <span className="text-xl font-bold tabular-nums">
                  {timers[i]}s
                </span>
              </div>
              <input
                type="range"
                min={MIN_TURN_DURATION_SEC}
                max={MAX_TURN_DURATION_SEC}
                step={TURN_DURATION_STEP_SEC}
                value={timers[i]}
                onChange={(e) => {
                  setRound(i, Number(e.target.value))
                }}
                className="accent-ink w-full"
              />
              <div className="flex justify-between text-[10px] font-semibold opacity-40">
                {VALUES.map((v) => (
                  <span key={v}>{v}</span>
                ))}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              setAll([60, 60, 60])
            }}
            className="text-sm font-semibold underline opacity-60"
          >
            Reset all to 60s
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------- D: value grid + presets
// No stepping: every legal value is on screen, one row per Round, tap to pick. Presets cover
// the common shapes in one tap. Lives in its own section under the bar.

const PRESETS: { name: string; timers: Timers; blurb: string }[] = [
  { name: 'Classic', timers: [60, 60, 60], blurb: 'same everywhere' },
  { name: 'Drawing night', timers: [60, 90, 30], blurb: 'room to sketch' },
  { name: 'Quick game', timers: [45, 60, 30], blurb: 'short and snappy' },
  { name: 'Relaxed', timers: [90, 120, 60], blurb: 'big groups, kids' },
]

function VariantDBelow({
  timers,
  setRound,
  setAll,
  host,
  round2Mode,
}: SlotProps) {
  const rs = rounds(round2Mode)
  const same = (p: Timers) => p.every((v, i) => v === timers[i])
  return (
    <Sticker className="mt-5 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-bold">Turn length</h2>
        {PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            disabled={!host}
            onClick={() => {
              setAll(p.timers)
            }}
            className={`rounded-xl border-3 px-3 py-1 text-sm font-bold ${
              same(p.timers)
                ? 'border-ink bg-toy-yellow'
                : 'border-ink/30 bg-white'
            } ${host ? '' : 'cursor-default'} ${!host && !same(p.timers) ? 'hidden' : ''}`}
          >
            {p.name}{' '}
            <span className="font-medium opacity-60">
              {p.timers.join('/')} · {p.blurb}
            </span>
          </button>
        ))}
        {!PRESETS.some((p) => same(p.timers)) && (
          <span className="border-ink rounded-xl border-3 bg-white px-3 py-1 text-sm font-bold">
            Custom
          </span>
        )}
      </div>
      <table className="w-full border-separate border-spacing-y-1.5">
        <tbody>
          {rs.map((r, i) => (
            <tr key={r.n}>
              <td className="w-48 pr-3">
                <div className="font-bold">
                  {r.emoji} Round {r.n} · {r.name}
                </div>
                <div className="text-xs font-medium opacity-50">{r.hint}</div>
              </td>
              {VALUES.map((v) => {
                const on = timers[i] === v
                return (
                  <td key={v} className="px-0.5">
                    <button
                      type="button"
                      disabled={!host}
                      onClick={() => {
                        setRound(i, v)
                      }}
                      className={`h-10 w-full rounded-xl border-3 text-sm font-bold tabular-nums ${
                        on
                          ? `${r.accent} border-ink text-white`
                          : v < timers[i]
                            ? 'border-ink/20 bg-ink/5'
                            : 'border-ink/15 bg-white opacity-60'
                      } ${host ? '' : 'cursor-default'}`}
                    >
                      {v}s
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Sticker>
  )
}

// -------------------------------------------------------------------------------- slots

/** Rendered where the single Turn-length Stepper used to sit in the settings bar. */
export function TurnTimersBarSlot(props: SlotProps & { variant: string }) {
  if (props.variant === 'A') return <VariantABar {...props} />
  if (props.variant === 'B') return <VariantBBar {...props} />
  if (props.variant === 'C') return <VariantCBar {...props} />
  return null
}

/** Rendered as its own section directly under the settings bar. */
export function TurnTimersBelowSlot(props: SlotProps & { variant: string }) {
  if (props.variant === 'B') return <VariantBBelow {...props} />
  if (props.variant === 'D') return <VariantDBelow {...props} />
  return null
}
