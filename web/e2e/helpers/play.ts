import { expect, type Page } from '@playwright/test'
import type { PlayerHandle } from './contexts'
import {
  balanceTeams,
  expectNoTeamColumns,
  lockRoster,
  setEntriesPerPlayer,
  setPlayFormat,
  setRound2Mode,
} from './lobby'
import type {
  FourPlayerLobby,
  ThreePlayerLobby,
  TwoPlayerLobby,
} from './contexts'

export async function submitAllEntries(
  page: Page,
  count: number,
  prefix: string,
): Promise<void> {
  for (let index = 1; index <= count; index += 1) {
    const input = page.getByPlaceholder(new RegExp(`Entry ${String(index)}`))
    await input.fill(`${prefix}-${String(index)}`)
    await page.getByRole('button', { name: 'Save' }).click()
  }
}

export async function startPlay(hostPage: Page): Promise<void> {
  await hostPage.getByRole('button', { name: /Seal hat & start/ }).click()
  await expect(hostPage.getByText(/Round 1/)).toBeVisible({ timeout: 15_000 })
}

export async function findDescriberPage(pages: Page[]): Promise<Page> {
  for (const page of pages) {
    const startTurn = page.getByRole('button', { name: /Start my turn/ })
    if (await startTurn.isVisible().catch(() => false)) {
      return page
    }
  }
  throw new Error('findDescriberPage: no describer found')
}

export async function startTurn(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Start my turn/ }).click()
  await expect(page.getByText('Describe this')).toBeVisible({ timeout: 10_000 })
}

export async function markGotIt(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Got it/ }).click()
}

export async function confirmRecap(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: /Confirm · next turn/ }),
  ).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: /Confirm · next turn/ }).click()
}

export interface TeamsTurnInProgress {
  describerPage: Page
  otherPages: Page[]
}

async function prepareTeamsLobby(
  lobby: FourPlayerLobby,
  entries: number,
): Promise<void> {
  const { host, all } = lobby

  await balanceTeams(host.page, [
    ['Host', 'Team 1'],
    ['Guest1', 'Team 1'],
    ['Guest2', 'Team 2'],
    ['Guest3', 'Team 2'],
  ])
  await lockRoster(host.page)

  for (const player of all) {
    await submitAllEntries(player.page, entries, player.label)
  }

  await startPlay(host.page)
}

export async function reachTeamsTurnStarted(
  lobby: FourPlayerLobby,
  options: { entriesPerPlayer?: number } = {},
): Promise<TeamsTurnInProgress> {
  const entries = options.entriesPerPlayer ?? 5
  const { all } = lobby

  await prepareTeamsLobby(lobby, entries)

  const describerPage = await findDescriberPage(
    all.map((player) => player.page),
  )
  await startTurn(describerPage)

  const otherPages = all
    .map((player) => player.page)
    .filter((page) => page !== describerPage)

  return { describerPage, otherPages }
}

export async function reachTeamsTurnInProgress(
  lobby: FourPlayerLobby,
  options: { entriesPerPlayer?: number } = {},
): Promise<TeamsTurnInProgress> {
  const { describerPage, otherPages } = await reachTeamsTurnStarted(
    lobby,
    options,
  )
  await markGotIt(describerPage)
  await expect(
    describerPage.getByRole('button', { name: /Confirm · next turn/ }),
  ).toBeVisible({ timeout: 10_000 })
  return { describerPage, otherPages }
}

async function waitForDescriberPage(
  pages: Page[],
  timeoutMs = 20_000,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    for (const page of pages) {
      const startTurnButton = page.getByRole('button', {
        name: /Start my turn/,
      })
      if (await startTurnButton.isVisible().catch(() => false)) {
        return page
      }
    }
    await pages[0].waitForTimeout(250)
  }
  throw new Error('waitForDescriberPage: no describer appeared')
}

/**
 * Drives a two-player Free-for-all game into a Round 2 (Drawing) Turn in progress. Round 2 is the
 * only place the Drawing play layout renders, so reaching it means playing Round 1 to completion:
 * the lone describer empties the hat by crediting the single guesser for every Entry, the Round 1
 * recap is confirmed, and the intermission auto-advances into the Drawing Round. Use a generous
 * turnDurationSec when opening the lobby so the Round 1 turn does not time out mid-credit.
 */
const DRAWING_ENTRIES_PER_PLAYER = 3

export async function reachRound2DrawingTurn(
  lobby: TwoPlayerLobby,
): Promise<TeamsTurnInProgress> {
  const { host, all } = lobby
  const pages = all.map((player) => player.page)
  const hatSize = DRAWING_ENTRIES_PER_PLAYER * all.length

  await setRound2Mode(host.page, 'Drawing')
  await setPlayFormat(host.page, 'Free-for-all')
  await expectNoTeamColumns(host.page)
  await setEntriesPerPlayer(host.page, DRAWING_ENTRIES_PER_PLAYER)
  await lockRoster(host.page)

  for (const player of all) {
    await submitAllEntries(
      player.page,
      DRAWING_ENTRIES_PER_PLAYER,
      player.label,
    )
  }

  await startPlay(host.page)

  // Round 1 (Alias): the first describer credits the lone guesser for every Entry until the hat
  // empties, which ends the Round and opens the recap. With a single guesser the FFA credit is one
  // "Got it" button (no per-guesser name buttons).
  const round1Describer = await waitForDescriberPage(pages)
  await startTurn(round1Describer)
  const creditButton = round1Describer.getByRole('button', { name: /Got it/ })
  const recapButton = round1Describer.getByRole('button', {
    name: /Confirm · next turn/,
  })
  // Credit until the hat empties and the turn ends into recap. Each credit draws the next Entry and
  // re-renders the describer view, so the "Got it" button is detached mid-loop; swallow that and
  // retry on the next pass, settling briefly between clicks. The recap button breaks the loop.
  for (let guard = 0; guard < hatSize * 2 + 4; guard += 1) {
    if (await recapButton.isVisible().catch(() => false)) {
      break
    }
    if (await creditButton.isVisible().catch(() => false)) {
      await creditButton.click().catch(() => undefined)
    }
    await round1Describer.waitForTimeout(400)
  }
  await confirmRecap(round1Describer)

  // Intermission auto-advances into Round 2 (Drawing); start the next describer's Turn.
  const round2Describer = await waitForDescriberPage(pages)
  await startTurn(round2Describer)

  const otherPages = pages.filter((page) => page !== round2Describer)
  return { describerPage: round2Describer, otherPages }
}

export interface FFATurnInProgress {
  describerPage: Page
  guesserPage: Page
  watcherPage: Page
}

export async function reachFFATurnInProgress(
  lobby: TwoPlayerLobby | ThreePlayerLobby,
  options: { entriesPerPlayer?: number; creditNickname?: string } = {},
): Promise<FFATurnInProgress> {
  const entries = options.entriesPerPlayer ?? 3
  const guests =
    'guests' in lobby ? lobby.guests : ([lobby.guest] as [PlayerHandle])
  const { host, all } = lobby

  await setPlayFormat(host.page, 'Free-for-all')
  await expectNoTeamColumns(host.page)
  await setEntriesPerPlayer(host.page, entries)
  await lockRoster(host.page)

  for (const player of all) {
    await submitAllEntries(player.page, entries, player.label)
  }

  await startPlay(host.page)

  const describerPage = await findDescriberPage(
    all.map((player) => player.page),
  )
  await startTurn(describerPage)

  const creditNickname =
    options.creditNickname ??
    guests.find((player) => player.page !== describerPage)?.label ??
    guests[0].label
  const guesser =
    guests.find((player) => player.label === creditNickname) ?? guests[0]
  await describerPage
    .getByRole('button', { name: creditNickname, exact: true })
    .click()

  const guesserPage = guesser.page
  const watcherPage =
    guests.find((player) => player.page !== guesserPage)?.page ?? guesserPage

  return { describerPage, guesserPage, watcherPage }
}
