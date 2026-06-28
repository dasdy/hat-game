export function ScoreColumn({
  label,
  color,
  score,
  height,
  chips,
  breakdown,
}: {
  label: string
  color: string
  score: number | string
  height: number
  chips?: { id: string; text: string }[]
  breakdown?: string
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
        className="border-ink flex min-h-[72px] w-[130px] items-start justify-center rounded-[18px] border-[5px] pt-4 text-5xl font-bold text-white shadow-[5px_5px_0_#1a1a2e]"
        style={{ background: color, height }}
      >
        {score}
      </div>
      <div className="text-[22px] font-bold">{label}</div>
      {breakdown && (
        <div className="text-sm font-semibold opacity-55">{breakdown}</div>
      )}
    </div>
  )
}
