import { expect, test } from '@playwright/test'
import { expectFinished } from '../helpers/assertions'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { reachFinished, reachTeamsTurnTimeout } from '../helpers/play'

test(
  'E2E-I02: teams turn timeout advances to the next team',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { firstDescriber, nextDescriberPage } = await reachTeamsTurnTimeout(
      lobby,
      { entriesPerPlayer: 3, turnDurationSec: 5 },
    )

    await expect(
      nextDescriberPage.getByRole('button', { name: /Start my turn/ }),
    ).toBeVisible({ timeout: 15_000 })

    const nextLabel =
      lobby.all.find((player) => player.page === nextDescriberPage)?.label ?? ''
    expect(nextLabel).not.toBe(firstDescriber)

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-I03: full teams game reaches finished scoreboard',
  { tag: '@full' },
  async ({ browser, request }) => {
    test.setTimeout(300_000)

    const lobby = await openFourPlayerGame(browser, request)
    await reachFinished(lobby, { entriesPerPlayer: 3 })

    for (const player of lobby.all) {
      await expectFinished(player.page)
    }

    await closePlayers(lobby.all)
  },
)
