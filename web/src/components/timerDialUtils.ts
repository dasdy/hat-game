const DIAL_CIRCUMFERENCE = 276

export function timerDialOffset(
  remainingSeconds: number,
  totalSeconds: number,
): number {
  if (totalSeconds <= 0) {
    return 0
  }
  const fraction = Math.max(0, Math.min(1, remainingSeconds / totalSeconds))
  return DIAL_CIRCUMFERENCE * (1 - fraction)
}

export const TIMER_DIAL_CIRCUMFERENCE = DIAL_CIRCUMFERENCE
