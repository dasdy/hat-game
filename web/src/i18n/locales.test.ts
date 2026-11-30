import { beforeEach, describe, expect, it } from 'vitest'
import i18n from './index'

const flowLocalKeys = [
  'addPlayer',
  'addPlayerConfirm',
  'cancel',
  'playerNickname',
  'idleEnded',
] as const

describe('common locales', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('resolves flow.local keys in en and uk', async () => {
    for (const locale of ['en', 'uk'] as const) {
      await i18n.changeLanguage(locale)
      for (const key of flowLocalKeys) {
        const message = i18n.t(`flow.local.${key}`)
        expect(message).not.toBe(`flow.local.${key}`)
      }
    }
  })

  it.each([
    ['en', 1, '1 word goes back in the hat'],
    ['en', 2, '2 words go back in the hat'],
    ['uk', 1, 'У шляпу повертається 1 слово'],
    ['uk', 3, 'У шляпу повертаються 3 слова'],
    ['uk', 5, 'У шляпу повертається 5 слів'],
    ['uk', 21, 'У шляпу повертається 21 слово'],
  ] as const)(
    'pluralizes wordsBack in %s for %i',
    async (locale, count, text) => {
      await i18n.changeLanguage(locale)
      expect(i18n.t('flow.recap.wordsBack', { count })).toBe(text)
    },
  )

  it.each([
    [1, '⚑ 1 штраф'],
    [2, '⚑ 2 штрафи'],
    [5, '⚑ 5 штрафів'],
  ] as const)('pluralizes the uk penalty badge for %i', async (count, text) => {
    await i18n.changeLanguage('uk')
    expect(i18n.t('flow.play.penaltyBadge', { count })).toBe(text)
  })

  it('keeps Discard and missed as different words in uk', async () => {
    await i18n.changeLanguage('uk')
    const discard = i18n.t('flow.play.discard')
    const missed = i18n.t('flow.recap.missed')
    expect(discard).not.toMatch(/пропуст/i)
    expect(missed).not.toMatch(/пропущ/i)
    expect(discard.toLowerCase()).not.toContain(missed.toLowerCase())
  })
})
