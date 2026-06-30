/** Single click/fill/hover — fail fast when the UI is in the wrong state. */
export const ACTION_MS = 8_000

/** Visibility/content assertions in helpers. */
export const ASSERT_MS = 8_000

/** “Should already be here” checks (next entry field, handoff step, etc.). */
export const ASSERT_SHORT_MS = 5_000

/** Poll interval between non-blocking visibility checks. */
export const POLL_INTERVAL_MS = 250

/** Wall-clock budget for shared-device submission seat rotation. */
export const HANDOFF_POLL_MS = 20_000

/** Poll for a describer “Start my turn” across pages. */
export const DESCRIBER_POLL_MS = 20_000

/** reloadPlaySession auto-restore polling before fallback rejoin. */
export const RELOAD_POLL_MS = 12_000

/** Host disconnect grace (30s) + one reaper sweep (30s) + headroom — G04 only. */
export const HOST_TRANSFER_MS = 65_000

/** reachFinished play-loop budget (happy path ~40s at min entries). */
export const FINISHED_LOOP_MS = 120_000

export async function pollUntil(
  fn: () => Promise<boolean>,
  options: { timeoutMs: number; intervalMs?: number; message: string },
): Promise<void> {
  const deadline = Date.now() + options.timeoutMs
  const intervalMs = options.intervalMs ?? POLL_INTERVAL_MS
  while (Date.now() < deadline) {
    if (await fn()) {
      return
    }
    await new Promise((resolve) => {
      setTimeout(resolve, intervalMs)
    })
  }
  throw new Error(options.message)
}
