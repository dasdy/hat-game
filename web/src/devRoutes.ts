export const TOYBOX_PATH = '/toybox'
export const DRAWING_DEMO_PATH = '/drawing-demo'
export const SCREENSHOTS_PATH = '/screenshots'

export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/$/, '')
  return trimmed === '' ? '/' : trimmed
}

export type DevRoute = 'toybox' | 'drawing-demo' | 'screenshots'

export function matchDevRoute(pathname: string): DevRoute | null {
  const path = normalizePath(pathname)
  if (path === TOYBOX_PATH) return 'toybox'
  if (path === DRAWING_DEMO_PATH) return 'drawing-demo'
  if (path === SCREENSHOTS_PATH || path.startsWith(`${SCREENSHOTS_PATH}/`)) {
    return 'screenshots'
  }
  return null
}
