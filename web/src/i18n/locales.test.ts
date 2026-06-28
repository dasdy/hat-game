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
})
