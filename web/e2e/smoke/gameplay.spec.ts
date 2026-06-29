import { expect, test } from '@playwright/test'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { confirmRecap, reachTeamsTurnInProgress } from '../helpers/play'

test(
  'E2E-I01: teams lock submit play one turn got it score plus one',
  {
    tag: '@smoke',
  },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { describerPage, otherPages } = await reachTeamsTurnInProgress(lobby)

    let sawTurnScore = false
    for (const page of otherPages) {
      if (
        await page
          .getByText(/\+1 this turn/)
          .isVisible()
          .catch(() => false)
      ) {
        await expect(page.getByText(/\+1 this turn/)).toBeVisible()
        sawTurnScore = true
        break
      }
    }
    expect(sawTurnScore).toBe(true)

    await confirmRecap(describerPage)

    await closePlayers(lobby.all)
  },
)
