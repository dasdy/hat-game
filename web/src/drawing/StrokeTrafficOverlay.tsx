import type { StrokeTrafficSnapshot } from './strokeTraffic'
import { formatTrafficBytes } from './strokeTraffic'

interface StrokeTrafficOverlayProps {
  traffic: StrokeTrafficSnapshot | null
}

export default function StrokeTrafficOverlay({
  traffic,
}: StrokeTrafficOverlayProps) {
  if (!import.meta.env.DEV || !traffic) {
    return null
  }

  const { actual, baseline } = traffic

  return (
    <div
      className="pointer-events-none absolute right-2 bottom-2 z-10 rounded-md bg-black/55 px-2 py-1 font-mono text-[13px] leading-tight text-white tabular-nums"
      aria-hidden
    >
      <div>
        {actual.messages} msg · {formatTrafficBytes(actual.bytes)}
      </div>
      <div className="text-white/65">
        ~{baseline.messages} msg · ~{formatTrafficBytes(baseline.bytes)}
      </div>
    </div>
  )
}
