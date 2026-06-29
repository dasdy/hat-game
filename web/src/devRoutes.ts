export const DEV_INDEX_PATH = '/dev'
export const TOYBOX_PATH = '/toybox'
export const DRAWING_DEMO_PATH = '/drawing-demo'
export const DRAWING_LAYOUT_DEMO_PATH = '/drawing-layout-demo'
export const SCREENSHOTS_PATH = '/screenshots'

export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/$/, '')
  return trimmed === '' ? '/' : trimmed
}

export type DevRoute =
  | 'index'
  | 'toybox'
  | 'drawing-demo'
  | 'drawing-layout-demo'
  | 'screenshots'

export interface DevRouteLink {
  path: string
  label: string
  description: string
}

// Routes listed on the dev index page (`/dev`). The index itself is intentionally excluded.
export const DEV_ROUTE_LINKS: DevRouteLink[] = [
  {
    path: TOYBOX_PATH,
    label: 'Toybox',
    description:
      'Static skeletons of every game screen with mock data — the visual design rail.',
  },
  {
    path: DRAWING_DEMO_PATH,
    label: 'Drawing demo',
    description:
      'Standalone drawing board to exercise strokes, undo, fill, and clear.',
  },
  {
    path: DRAWING_LAYOUT_DEMO_PATH,
    label: 'Drawing layout demo',
    description:
      'Two-pane Round 2 play layout with role switching, no server connection.',
  },
  {
    path: SCREENSHOTS_PATH,
    label: 'Screenshots',
    description: 'Fixture gallery used to capture reference screenshots.',
  },
]

export function matchDevRoute(pathname: string): DevRoute | null {
  const path = normalizePath(pathname)
  if (path === DEV_INDEX_PATH) return 'index'
  if (path === TOYBOX_PATH) return 'toybox'
  if (path === DRAWING_DEMO_PATH) return 'drawing-demo'
  if (path === DRAWING_LAYOUT_DEMO_PATH) return 'drawing-layout-demo'
  if (path === SCREENSHOTS_PATH || path.startsWith(`${SCREENSHOTS_PATH}/`)) {
    return 'screenshots'
  }
  return null
}
