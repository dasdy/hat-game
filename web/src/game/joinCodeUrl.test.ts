import { afterEach, describe, expect, it } from 'vitest'
import { codeFromUrl, stripCodeFromUrl, writeCodeToUrl } from './joinCodeUrl'

afterEach(() => {
  window.history.pushState({}, '', '/')
})

describe('joinCodeUrl', () => {
  it('writes and reads ?code= via replaceState', () => {
    writeCodeToUrl('hatx7')
    expect(window.location.search).toBe('?code=hatx7')
    expect(codeFromUrl()).toBe('HATX7')
  })

  it('strips ?code= on Leave', () => {
    writeCodeToUrl('HATX7')
    stripCodeFromUrl()
    expect(window.location.search).toBe('')
    expect(codeFromUrl()).toBe('')
  })
})
