export function ScoreColumn({
  label,
  color,
  score,
  height,
  chips,
  riseDelayMs,
}: {
  label: string
  color: string
  score: number | string
  height: number
  chips?: { id: string; text: string }[]
  /** When set, the bar rises out of the table after this delay (motion-safe only). */
  riseDelayMs?: number
}) {
  return (
    <div className="flex flex-col items-center gap-2.5">
      {chips && chips.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {chips.map((chip) => (
            <div
              key={chip.id}
              className="border-ink rounded-lg border-2 bg-white px-2 py-0.5 text-[13px] font-semibold"
            >
              {chip.text}
            </div>
          ))}
        </div>
      )}
      <div
        className={`border-ink text-ink flex min-h-[72px] w-[130px] items-start justify-center rounded-[18px] border-[5px] pt-4 text-5xl font-bold tabular-nums shadow-[6px_6px_0_#1a1a2e] ${
          riseDelayMs === undefined
            ? ''
            : 'motion-safe:[animation:tbrise_700ms_cubic-bezier(0.16,1,0.3,1)_both]'
        }`}
        style={{
          background: color,
          height,
          ...(riseDelayMs === undefined
            ? {}
            : { animationDelay: `${String(riseDelayMs)}ms` }),
        }}
      >
        {score}
      </div>
      <div className="text-[22px] font-bold">{label}</div>
    </div>
  )
}
