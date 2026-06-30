import { expect, test } from '@playwright/test'
import { closePlayers, openTwoPlayerGame } from '../helpers/contexts'
import { reachRound2DrawingTurn } from '../helpers/play'

test(
  'E2E-E04-layout: drawing canvas fills the workspace on a wide screen',
  { tag: '@full' },
  async ({ browser, request }) => {
    // A generous turn so the Round 1 describer can empty the hat without timing out mid-credit.
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationSec: 120,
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

    await closePlayers(lobby.all)
  },
)
