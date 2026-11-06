/* eslint-disable react-refresh/only-export-components -- PROTOTYPE, throwaway */
import { useEffect } from 'react'

/**
 * PROTOTYPE — throwaway. Floating bottom bar that cycles `?variant=` (←/→ keys too) and toggles
 * `?host=0` to preview the read-only (non-Host / post-lock) state. Dev-only.
 */

export function readParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name)
}

function setParam(name: string, value: string | null) {
  const url = new URL(window.location.href)
  if (value === null) url.searchParams.delete(name)
  else url.searchParams.set(name, value)
  window.history.replaceState(null, '', url)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export default function PrototypeSwitcher({
  variants,
  current,
  host,
}: {
  variants: { key: string; name: string }[]
  current: string
  host: boolean
}) {
  const idx = Math.max(
    0,
    variants.findIndex((v) => v.key === current),
  )
  const go = (delta: number) => {
    const next = variants[(idx + delta + variants.length) % variants.length]
    setParam('variant', next.key)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      )
        return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  })

  if (!import.meta.env.DEV) return null
  const v = variants[idx]
  return (
    <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black px-3 py-2 font-mono text-sm text-white shadow-[0_8px_30px_rgba(0,0,0,0.45)]">
      <button
        type="button"
        className="rounded-full px-3 py-1 hover:bg-white/20"
        onClick={() => {
          go(-1)
        }}
      >
        ←
      </button>
      <span className="min-w-56 text-center">
        {v.key} ({v.name})
      </span>
      <button
        type="button"
        className="rounded-full px-3 py-1 hover:bg-white/20"
        onClick={() => {
          go(1)
        }}
      >
        →
      </button>
      <span className="h-5 w-px bg-white/30" />
      <button
        type="button"
        className="rounded-full px-3 py-1 hover:bg-white/20"
        onClick={() => {
          setParam('host', host ? '0' : null)
        }}
      >
        {host ? 'Host view' : 'Read-only view'}
      </button>
    </div>
  )
}
