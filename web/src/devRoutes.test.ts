import { describe, expect, it } from 'vitest'
import {
  DEV_INDEX_PATH,
  DEV_ROUTE_LINKS,
  DRAWING_DEMO_PATH,
  DRAWING_LAYOUT_DEMO_PATH,
  TOYBOX_PATH,
  matchDevRoute,
  normalizePath,
} from './devRoutes'

describe('normalizePath', () => {
  it('strips a trailing slash', () => {
    expect(normalizePath('/drawing-demo/')).toBe('/drawing-demo')
  })

  it('maps empty path to /', () => {
    expect(normalizePath('')).toBe('/')
    expect(normalizePath('/')).toBe('/')
  })
})

describe('matchDevRoute', () => {
  it('matches the dev index, toybox, drawing-demo, and drawing-layout-demo paths', () => {
    expect(matchDevRoute(DEV_INDEX_PATH)).toBe('index')
    expect(matchDevRoute(`${DEV_INDEX_PATH}/`)).toBe('index')
    expect(matchDevRoute(TOYBOX_PATH)).toBe('toybox')
    expect(matchDevRoute(`${TOYBOX_PATH}/`)).toBe('toybox')
    expect(matchDevRoute(DRAWING_DEMO_PATH)).toBe('drawing-demo')
    expect(matchDevRoute(`${DRAWING_DEMO_PATH}/`)).toBe('drawing-demo')
    expect(matchDevRoute(DRAWING_LAYOUT_DEMO_PATH)).toBe('drawing-layout-demo')
  })

  it('returns null for other paths', () => {
    expect(matchDevRoute('/')).toBeNull()
    expect(matchDevRoute('/lobby')).toBeNull()
  })
})

describe('DEV_ROUTE_LINKS', () => {
  it('lists routes that all resolve via matchDevRoute', () => {
    expect(DEV_ROUTE_LINKS.length).toBeGreaterThan(0)
    for (const link of DEV_ROUTE_LINKS) {
      expect(matchDevRoute(link.path)).not.toBeNull()
    }
  })

  it('does not list the index page itself', () => {
    expect(DEV_ROUTE_LINKS.some((link) => link.path === DEV_INDEX_PATH)).toBe(
      false,
    )
  })
})
