/**
 * The Round-done cue: the Hat's own top hat tips to the group once, then rests. It is decoration
 * beside a headline that already says the Round is done, so it stays out of the accessibility
 * tree, and reduced motion leaves it still.
 */
export default function HatTip({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block origin-[20%_90%] text-[52px] leading-none motion-safe:[animation:tbtip_900ms_cubic-bezier(0.16,1,0.3,1)_150ms_both] ${className}`}
    >
      🎩
    </span>
  )
}
