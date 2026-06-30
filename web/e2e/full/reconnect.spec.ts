import { expect, test } from '@playwright/test'
import { createTestGame } from '../helpers/gameFactory'
import {
  closePlayers,
  openFourPlayerGame,
  openTwoPlayerGame,
} from '../helpers/contexts'
import { enterLobby } from '../helpers/lobby'
import {
  drawOnCanvas,
  expectCanvasHasInk,
  markGotIt,
  reachRound2DrawingTurn,
  reachTeamsTurnStarted,
} from '../helpers/play'
import {
  disconnectContext,
  openSecondTab,
  reloadPlaySession,
  waitForHostControls,
} from '../helpers/reconnect'
import { expectSuperseded } from '../helpers/assertions'

test(
  'E2E-G03: host fast reload retains host controls',
  { tag: '@full' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    const host = await hostContext.newPage()

    await host.goto(`/?code=${game.joinCode}`)
    await enterLobby(host, 'Host')
    await host.reload()

    await expect(
      host.getByRole('button', { name: /Lock & start/ }),
    ).toBeVisible({ timeout: 20_000 })

    await hostContext.close()
  },
)

test(
  'E2E-G04: host disconnect past grace transfers host to guest',
  { tag: '@full' },
  async ({ browser, request }) => {
    test.setTimeout(90_000)

    const lobby = await openTwoPlayerGame(browser, request)
    const { host, guest } = lobby

    await disconnectContext(host.context)
    await waitForHostControls(guest.page)

    await guest.context.close()
  },
)

test(
  'E2E-G05: older tab is superseded when a newer tab reclaims the seat',
  { tag: '@full' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const context = await browser.newContext()
    const first = await context.newPage()

    await first.goto(`/?code=${game.joinCode}`)
    await enterLobby(first, 'Guest')

    const second = await openSecondTab(context, `/?code=${game.joinCode}`)
    const needsNickname = await second
      .getByLabel('Your nickname')
      .isVisible()
      .catch(() => false)
    if (needsNickname) {
      await enterLobby(second, 'Guest')
    }

    await expectSuperseded(first)
    await expect(second.getByText('Guest', { exact: true })).toBeVisible({
      timeout: 15_000,
    })

    await context.close()
  },
)

test(
  'E2E-G06: mid-turn reconnect restores running turn score',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { describerPage, otherPages } = await reachTeamsTurnStarted(lobby, {
      entriesPerPlayer: 3,
    })

    await markGotIt(describerPage)

    const guestPage = otherPages[0]
    await reloadPlaySession(guestPage, {
      joinCode: lobby.joinCode,
      nickname: 'Guest1',
    })
    await expect(guestPage.getByText(/\+\d+ this turn/)).toBeVisible({
      timeout: 15_000,
    })

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-G07: drawing mid-turn reconnect rebuilds canvas ink',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationSec: 120,
      intermissionDurationSec: 1,
    })

    const { describerPage, otherPages } = await reachRound2DrawingTurn(lobby)
    const guesserPage = otherPages[0]

    await drawOnCanvas(describerPage)
    await reloadPlaySession(guesserPage, {
      joinCode: lobby.joinCode,
      nickname: 'Guest',
    })
    await expectCanvasHasInk(guesserPage)

    await closePlayers(lobby.all)
  },
)
