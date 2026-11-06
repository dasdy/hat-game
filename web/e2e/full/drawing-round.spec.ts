import { test } from '@playwright/test'
import { expectDrawingPalette, expectNoCanvas } from '../helpers/assertions'
import { closePlayers, openTwoPlayerGame } from '../helpers/contexts'
import {
  drawOnCanvas,
  expectCanvasHasInk,
  reachRound2CharadesTurn,
  reachRound2DrawingTurn,
} from '../helpers/play'
import { reloadPlaySession } from '../helpers/reconnect'

test(
  'E2E-E03: round two charades has no drawing canvas',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationsSec: [120, 120, 120],
      intermissionDurationSec: 1,
    })

    const { describerPage } = await reachRound2CharadesTurn(lobby)
    await expectNoCanvas(describerPage)

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-E04: round two drawing describer sees canvas and palette',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationsSec: [120, 120, 120],
      intermissionDurationSec: 1,
    })

    const { describerPage } = await reachRound2DrawingTurn(lobby)
    await expectDrawingPalette(describerPage)

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-E05: guesser sees describer strokes during drawing round',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationsSec: [120, 120, 120],
      intermissionDurationSec: 1,
    })

    const { describerPage, otherPages } = await reachRound2DrawingTurn(lobby)
    const guesserPage = otherPages[0]

    await drawOnCanvas(describerPage)
    await expectCanvasHasInk(guesserPage)

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-E06: reconnecting guesser rebuilds drawing canvas strokes',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openTwoPlayerGame(browser, request, {
      turnDurationsSec: [120, 120, 120],
      intermissionDurationSec: 1,
    })

    const { describerPage, otherPages } = await reachRound2DrawingTurn(lobby)
    const guesserPage = otherPages[0]

    await drawOnCanvas(describerPage)
    await expectCanvasHasInk(guesserPage)

    await reloadPlaySession(guesserPage, {
      joinCode: lobby.joinCode,
      nickname: 'Guest',
    })
    await expectCanvasHasInk(guesserPage)

    await closePlayers(lobby.all)
  },
)
