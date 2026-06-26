import { describe, expect, it } from 'vitest'
import {
  DRAWING_DEMO_PATH,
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
  it('matches toybox and drawing-demo paths', () => {
    expect(matchDevRoute(TOYBOX_PATH)).toBe('toybox')
    expect(matchDevRoute(`${TOYBOX_PATH}/`)).toBe('toybox')
    expect(matchDevRoute(DRAWING_DEMO_PATH)).toBe('drawing-demo')
    expect(matchDevRoute(`${DRAWING_DEMO_PATH}/`)).toBe('drawing-demo')
  })

  it('returns null for other paths', () => {
    expect(matchDevRoute('/')).toBeNull()
    expect(matchDevRoute('/lobby')).toBeNull()
  })
})
