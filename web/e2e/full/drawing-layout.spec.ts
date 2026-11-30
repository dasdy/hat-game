import { expect, test } from '@playwright/test'
import { closePlayers, openTwoPlayerGame } from '../helpers/contexts'
import { reachRound2DrawingTurn } from '../helpers/play'

test(
  'E2E-E04-layout: drawing canvas fills the workspace on a wide screen',
  { tag: '@full' },
  async ({ browser, request }) => {
    // A generous turn so the Round 1 describer can empty the hat without timing out mid-credit.
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationsSec: [120, 120, 120],
      intermissionDurationSec: 1,
    })

    const { describerPage } = await reachRound2DrawingTurn(lobby)

    // The default Playwright viewport (1280×720) is past the lg breakpoint, so the two-pane
    // drawing layout is active. The hero canvas must be a real square-ish region, not the
    // collapsed horizontal strip the grid produced when its column would not stretch.
    const canvas = describerPage.locator('canvas')
    await expect(canvas).toBeVisible()
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()
    expect(box?.height ?? 0).toBeGreaterThan(300)

    await describerPage.getByText('UA', { exact: true }).click()
    const actionOverflow = await describerPage
      .getByRole('button', { name: /✓/ })
      .evaluate((button) => {
        const row = button.parentElement
        if (!row) {
          throw new Error('Drawing action row not found')
        }
        const buttonOverflow = Math.max(
          ...Array.from(row.children, (action) => {
            return action instanceof HTMLElement
              ? action.scrollWidth - action.clientWidth
              : 0
          }),
        )

        let ancestor: HTMLElement | null = row
        while (ancestor) {
          if (getComputedStyle(ancestor).overflowY === 'auto') {
            return {
              rail: ancestor.scrollWidth - ancestor.clientWidth,
              buttons: buttonOverflow,
            }
          }
          ancestor = ancestor.parentElement
        }
        throw new Error('Drawing action rail not found')
      })
    expect(actionOverflow.rail).toBeLessThanOrEqual(0)
    expect(actionOverflow.buttons).toBeLessThanOrEqual(0)

    const entryCardBounds = await describerPage
      .getByText('Намалюй це', { exact: true })
      .locator('..')
      .evaluate((card) => {
        card.style.animation = 'none'
        card.style.transform = 'scale(1.04)'

        let rail: HTMLElement | null = card.parentElement
        while (rail && getComputedStyle(rail).overflowY !== 'auto') {
          rail = rail.parentElement
        }
        if (!rail) {
          throw new Error('Drawing entry card rail not found')
        }

        const cardRect = card.getBoundingClientRect()
        const railRect = rail.getBoundingClientRect()
        return {
          cardLeft: cardRect.left,
          cardRightWithShadow: cardRect.right + 10,
          railLeft: railRect.left,
          railRight: railRect.right,
        }
      })
    expect(entryCardBounds.cardLeft).toBeGreaterThanOrEqual(
      entryCardBounds.railLeft,
    )
    expect(entryCardBounds.cardRightWithShadow).toBeLessThanOrEqual(
      entryCardBounds.railRight,
    )

    await closePlayers(lobby.all)
  },
)
