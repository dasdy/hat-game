import { expect, type Page } from '@playwright/test'
import type { PlayerHandle } from './contexts'
import { handoffIfVisible, performHandoff } from './handoff'
import {
  balanceTeams,
  expectNoTeamColumns,
  lockRoster,
  setEntriesPerPlayer,
  setPlayFormat,
  setRound2Mode,
} from './lobby'
import {
  ACTION_MS,
  ASSERT_MS,
  ASSERT_SHORT_MS,
  DESCRIBER_POLL_MS,
  FINISHED_LOOP_MS,
  HANDOFF_POLL_MS,
  POLL_INTERVAL_MS,
} from './timeouts'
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
    await expect(
      input,
      `submitAllEntries: Entry ${String(index)} input not visible`,
    ).toBeVisible({ timeout: ASSERT_SHORT_MS })
    await input.fill(`${prefix}-${String(index)}`)
    await page
      .getByRole('button', { name: 'Save' })
      .click({ timeout: ACTION_MS })
  }
}

export async function submitAllEntriesOnPage(
  page: Page,
  prefix: string,
): Promise<void> {
  const heading = page.getByRole('heading', {
    name: /toss in your \d+ entries/i,
  })
  await expect(heading).toBeVisible({ timeout: ASSERT_MS })
  const text = (await heading.textContent()) ?? ''
  const limitMatch = /toss in your (\d+) entries/i.exec(text)
  const count = limitMatch ? Number(limitMatch[1]) : 5
  if (Number.isNaN(count)) {
    throw new Error(
      `submitAllEntriesOnPage: could not parse entry limit from "${text}"`,
    )
  }
  await submitAllEntries(page, count, prefix)
}

export async function startPlay(hostPage: Page): Promise<void> {
  await hostPage
    .getByRole('button', { name: /Seal hat & start/ })
    .click({ timeout: ACTION_MS })
  await expect(hostPage.getByText(/Round 1/)).toBeVisible({
    timeout: ASSERT_MS,
  })
}

export async function findDescriberPage(pages: Page[]): Promise<Page> {
  for (const page of pages) {
    const startTurn = page.getByRole('button', {
      name: /Start my turn|Resume — /,
    })
    if (await startTurn.isVisible().catch(() => false)) {
      return page
    }
  }
  throw new Error('findDescriberPage: no describer found')
}

export async function startTurn(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /Start my turn|Resume — / })
    .click({ timeout: ACTION_MS })
  // The drawing Round labels the card "Draw this"; every other Round says "Describe this".
  await expect(page.getByText(/^(Describe|Draw) this$/)).toBeVisible({
    timeout: ASSERT_MS,
  })
}

export async function markGotIt(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /Got it/ })
    .click({ timeout: ACTION_MS })
}

export async function confirmRecap(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', {
      name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
    }),
  ).toBeVisible({ timeout: ASSERT_MS })
  await page
    .getByRole('button', { name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/ })
    .click({ timeout: ACTION_MS })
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
  await setEntriesPerPlayer(host.page, entries)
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
    describerPage.getByRole('button', {
      name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
    }),
  ).toBeVisible({ timeout: ASSERT_MS })
  return { describerPage, otherPages }
}

async function waitForDescriberPage(
  pages: Page[],
  timeoutMs = DESCRIBER_POLL_MS,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    for (const page of pages) {
      const startTurnButton = page.getByRole('button', {
        name: /Start my turn|Resume — /,
      })
      if (await startTurnButton.isVisible().catch(() => false)) {
        return page
      }
    }
    await pages[0].waitForTimeout(POLL_INTERVAL_MS)
  }
  throw new Error(
    `waitForDescriberPage: no describer appeared within ${String(timeoutMs)}ms`,
  )
}

/**
 * Drives a two-player Free-for-all game into a Round 2 (Drawing) Turn in progress. Round 2 is the
 * only place the Drawing play layout renders, so reaching it means playing Round 1 to completion:
 * the lone describer empties the hat by crediting the single guesser for every Entry, the Round 1
 * recap is confirmed, and the intermission auto-advances into the Drawing Round. Use a generous
 * Round 1 turnDurationsSec when opening the lobby so the Round 1 turn does not time out mid-credit.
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
    name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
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

export interface SeatSubmission {
  nickname: string
  prefix: string
}

const LOCATOR_READ_MS = 500

async function readHandoffNickname(page: Page): Promise<string | null> {
  const heading = page.getByRole('heading', { name: /— you're up/ })
  if ((await heading.count()) === 0) {
    return null
  }
  const text = await heading
    .first()
    .textContent({ timeout: LOCATOR_READ_MS })
    .catch(() => null)
  if (!text) {
    return null
  }
  const match = /^(.+?) — you're up/.exec(text)
  return match?.[1]?.trim() ?? null
}

async function readSubmissionSeat(
  page: Page,
): Promise<{ nickname: string; entryCount: number } | null> {
  const heading = page.getByRole('heading', {
    name: /toss in your \d+ entries/i,
  })
  if ((await heading.count()) === 0) {
    return null
  }
  const text = await heading
    .first()
    .textContent({ timeout: LOCATOR_READ_MS })
    .catch(() => null)
  if (!text) {
    return null
  }
  const namedMatch = /^(.+?), toss in your (\d+) entries/i.exec(text)
  if (namedMatch) {
    return {
      nickname: namedMatch[1].trim(),
      entryCount: Number(namedMatch[2]),
    }
  }
  const genericMatch = /^toss in your (\d+) entries/i.exec(text)
  if (genericMatch) {
    return {
      nickname: '',
      entryCount: Number(genericMatch[1]),
    }
  }
  return null
}

export async function submitAllEntriesWithHandoff(
  page: Page,
  _count: number,
  seats: SeatSubmission[],
): Promise<void> {
  const pending = new Map(seats.map((seat) => [seat.nickname, seat.prefix]))
  const deadline = Date.now() + HANDOFF_POLL_MS

  while (Date.now() < deadline && pending.size > 0) {
    const handoffNickname = await readHandoffNickname(page)
    if (handoffNickname) {
      if (pending.has(handoffNickname)) {
        await performHandoff(page, handoffNickname, /^I'm .+ ▶$/)
        continue
      }
      await page
        .getByRole('button', { name: /^I'm .+ ▶$/ })
        .click({ timeout: ACTION_MS })
        .catch(() => undefined)
      continue
    }

    const submission = await readSubmissionSeat(page)
    if (submission) {
      let nickname = submission.nickname
      if (!nickname) {
        nickname = [...pending.keys()].find((name) => pending.has(name)) ?? ''
      }
      const entryCount = submission.entryCount
      if (nickname && pending.has(nickname) && !Number.isNaN(entryCount)) {
        const prefix = pending.get(nickname)
        if (prefix !== undefined) {
          await submitAllEntries(page, entryCount, prefix)
          pending.delete(nickname)
        }
        continue
      }
    }

    await page.waitForTimeout(POLL_INTERVAL_MS)
  }

  if (pending.size > 0) {
    throw new Error(
      `submitAllEntriesWithHandoff: did not submit for ${[...pending.keys()].join(', ')} within ${String(HANDOFF_POLL_MS)}ms`,
    )
  }
}

export async function submitEntriesForSharedDeviceHost(
  hostPage: Page,
  localSeats: SeatSubmission[],
  count: number,
): Promise<void> {
  await submitAllEntriesWithHandoff(hostPage, count, localSeats)
}

export async function reachLocalTeamsTurn(
  page: Page,
  seats: SeatSubmission[],
  options: { entriesPerPlayer?: number } = {},
): Promise<void> {
  const entries = options.entriesPerPlayer ?? 3

  await submitAllEntriesWithHandoff(page, entries, seats)
  await startPlay(page)

  for (const seat of seats) {
    const handoffHeading = page.getByRole('heading', {
      name: new RegExp(`${seat.nickname} — you're up`),
    })
    if (await handoffHeading.isVisible().catch(() => false)) {
      await performHandoff(page, seat.nickname)
      break
    }
  }

  const startTurnButton = page.getByRole('button', {
    name: /Start my turn|Resume — /,
  })
  if (await startTurnButton.isVisible().catch(() => false)) {
    await startTurn(page)
  }

  await markGotIt(page)
  await expect(page.getByText(/\+\d+ this turn/)).toBeVisible({
    timeout: 10_000,
  })
}

export async function reachLocalFFATurn(
  page: Page,
  nicknames: string[],
  options: { entriesPerPlayer?: number; creditNickname?: string } = {},
): Promise<void> {
  const entries = options.entriesPerPlayer ?? 3
  const seats: SeatSubmission[] = nicknames.map((nickname) => ({
    nickname,
    prefix: nickname,
  }))

  await submitAllEntriesWithHandoff(page, entries, seats)
  await startPlay(page)

  const describer = nicknames[0]
  await handoffIfVisible(page, describer)
  const startTurnButton = page.getByRole('button', {
    name: /Start my turn|Resume — /,
  })
  if (await startTurnButton.isVisible().catch(() => false)) {
    await startTurn(page)
  }

  const creditNickname = options.creditNickname ?? nicknames[1]
  await page.getByRole('button', { name: creditNickname, exact: true }).click()
}

export async function drawOnCanvas(page: Page): Promise<void> {
  const canvas = page.locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 10_000 })
  const box = await canvas.boundingBox()
  if (!box) {
    throw new Error('drawOnCanvas: canvas has no bounding box')
  }
  const startX = box.x + box.width * 0.3
  const startY = box.y + box.height * 0.3
  const endX = box.x + box.width * 0.7
  const endY = box.y + box.height * 0.7
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(endX, endY, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(500)
}

export async function expectCanvasHasInk(page: Page): Promise<void> {
  const hasInk = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      return false
    }
    const context = canvas.getContext('2d')
    if (!context) {
      return false
    }
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    for (let index = 3; index < data.length; index += 4) {
      if (data[index] > 0) {
        return true
      }
    }
    return false
  })
  expect(hasInk).toBe(true)
}

export async function reachTeamsTurnTimeout(
  lobby: FourPlayerLobby,
  options: { entriesPerPlayer?: number; round1TurnSec?: number } = {},
): Promise<{ firstDescriber: string; nextDescriberPage: Page }> {
  const entries = options.entriesPerPlayer ?? 3
  const { host, all } = lobby

  await balanceTeams(host.page, [
    ['Host', 'Team 1'],
    ['Guest1', 'Team 1'],
    ['Guest2', 'Team 2'],
    ['Guest3', 'Team 2'],
  ])
  await setEntriesPerPlayer(host.page, entries)
  await lockRoster(host.page)

  for (const player of all) {
    await submitAllEntries(player.page, entries, player.label)
  }

  await startPlay(host.page)

  const describerPage = await findDescriberPage(
    all.map((player) => player.page),
  )
  const describerLabel = all.find(
    (player) => player.page === describerPage,
  )?.label
  if (!describerLabel) {
    throw new Error('reachTeamsTurnTimeout: could not resolve first describer')
  }

  await startTurn(describerPage)

  const waitMs = (options.round1TurnSec ?? 5) * 1000 + 3_000
  await describerPage.waitForTimeout(waitMs)

  const recapButton = describerPage.getByRole('button', {
    name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
  })
  if (await recapButton.isVisible().catch(() => false)) {
    await recapButton.click()
  }

  const nextDescriberPage = await waitForDescriberPage(
    all.map((player) => player.page),
    DESCRIBER_POLL_MS + 10_000,
  )

  return { firstDescriber: describerLabel, nextDescriberPage }
}

export async function reachFinished(
  lobby: FourPlayerLobby,
  options: { entriesPerPlayer?: number } = {},
): Promise<void> {
  const entries = options.entriesPerPlayer ?? 3
  const pages = lobby.all.map((player) => player.page)
  const { host, all } = lobby

  await balanceTeams(host.page, [
    ['Host', 'Team 1'],
    ['Guest1', 'Team 1'],
    ['Guest2', 'Team 2'],
    ['Guest3', 'Team 2'],
  ])
  await setEntriesPerPlayer(host.page, entries)
  await lockRoster(host.page)

  for (const player of all) {
    await submitAllEntries(player.page, entries, player.label)
  }

  await startPlay(host.page)

  const deadline = Date.now() + FINISHED_LOOP_MS
  while (Date.now() < deadline) {
    for (const page of pages) {
      if (
        await page
          .getByText('Game over')
          .isVisible()
          .catch(() => false)
      ) {
        return
      }
    }

    for (const page of pages) {
      const startTurnButton = page.getByRole('button', {
        name: /Start my turn|Resume — /,
      })
      if (await startTurnButton.isVisible().catch(() => false)) {
        await startTurnButton
          .click({ timeout: ACTION_MS })
          .catch(() => undefined)
      }

      const gotIt = page.getByRole('button', { name: /Got it/ })
      if (await gotIt.isVisible().catch(() => false)) {
        await gotIt.click({ timeout: ACTION_MS }).catch(() => undefined)
      }

      const recap = page.getByRole('button', {
        name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
      })
      if (await recap.isVisible().catch(() => false)) {
        await recap.click({ timeout: ACTION_MS }).catch(() => undefined)
      }
    }

    await pages[0].waitForTimeout(POLL_INTERVAL_MS)
  }

  throw new Error(
    `reachFinished: timed out before Finished stage within ${String(FINISHED_LOOP_MS)}ms`,
  )
}

export async function reachRound2CharadesTurn(
  lobby: TwoPlayerLobby,
): Promise<TeamsTurnInProgress> {
  const { host, all } = lobby
  const pages = all.map((player) => player.page)
  const hatSize = DRAWING_ENTRIES_PER_PLAYER * all.length

  await setRound2Mode(host.page, 'Charades')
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

  const round1Describer = await waitForDescriberPage(pages)
  await startTurn(round1Describer)
  const creditButton = round1Describer.getByRole('button', { name: /Got it/ })
  const recapButton = round1Describer.getByRole('button', {
    name: /^Confirm ([+−-]?\d+ for .+|results) ▶$/,
  })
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

  const round2Describer = await waitForDescriberPage(pages)
  await startTurn(round2Describer)

  const otherPages = pages.filter((page) => page !== round2Describer)
  return { describerPage: round2Describer, otherPages }
}
