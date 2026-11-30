import { expect, type APIRequestContext, type Page } from '@playwright/test'

export async function expectLobby(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible({
    timeout: 15_000,
  })
}

export async function expectWaitingForHost(page: Page): Promise<void> {
  await expect(page.getByText('Waiting for the host to start…')).toBeVisible()
}

export async function expectNoLockRoster(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: /Lock teams & write words/ }),
  ).not.toBeVisible()
}

export async function expectNoGotIt(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /Got it/ })).not.toBeVisible()
}

export async function expectPlayerScore(
  page: Page,
  nickname: string,
  score: number,
): Promise<void> {
  // The running-score card lists every unit as an <li>; scope to this player's row
  // so the score assertion doesn't match the other players' tabular-nums spans.
  const row = page
    .locator('.border-ink.rounded-\\[22px\\] li')
    .filter({ has: page.getByText(nickname, { exact: true }) })
  await expect(row.locator('span.tabular-nums')).toHaveText(String(score), {
    timeout: 10_000,
  })
}

export async function expectTeamScore(
  page: Page,
  teamName: string,
  score: number,
): Promise<void> {
  await expect(
    page.getByText(new RegExp(`${teamName}\\s+${String(score)}`)),
  ).toBeVisible()
}

export async function expectHealth(request: APIRequestContext): Promise<void> {
  const response = await request.get('/api/health')
  expect(response.ok()).toBeTruthy()
  const body = (await response.json()) as { status: string }
  expect(body.status).toBe('ok')
}

export async function expectRosterLockedError(page: Page): Promise<void> {
  await expect(
    page.getByRole('alert').getByText(/roster is locked/i),
  ).toBeVisible({ timeout: 10_000 })
}

export async function expectNoPlayFormatControls(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: 'Teams', exact: true }),
  ).not.toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Free-for-all', exact: true }),
  ).not.toBeVisible()
}

export async function expectNoRound2Controls(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: 'Charades', exact: true }),
  ).not.toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Drawing', exact: true }),
  ).not.toBeVisible()
}

export async function expectReadOnlyPlayFormat(
  page: Page,
  format: 'Teams' | 'Free-for-all',
): Promise<void> {
  const settings = page.locator('text=Play format').locator('xpath=..')
  await expect(settings.getByText(format, { exact: true })).toBeVisible()
  await expect(
    settings.getByRole('button', { name: 'Teams', exact: true }),
  ).not.toBeVisible()
  await expect(
    settings.getByRole('button', { name: 'Free-for-all', exact: true }),
  ).not.toBeVisible()
}

export async function expectRound2Mode(
  page: Page,
  mode: 'Charades' | 'Drawing',
): Promise<void> {
  const settings = page.locator('text=Round 2').locator('xpath=..')
  await expect(settings.getByText(mode, { exact: true })).toBeVisible()
}

export async function expectFinished(page: Page): Promise<void> {
  await expect(page.getByText('Game over')).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByRole('heading', { name: /The win goes to|tie for the win/ }),
  ).toBeVisible()
}

export async function expectReconnecting(page: Page): Promise<void> {
  await expect(page.getByText('Reconnecting…')).toBeVisible({ timeout: 10_000 })
}

export async function expectCommandBlocked(page: Page): Promise<void> {
  await expect(page.getByText("Couldn't send — reconnecting…")).toBeVisible({
    timeout: 10_000,
  })
}

export async function expectSuperseded(page: Page): Promise<void> {
  await expect(page.getByText('This game is open in another tab')).toBeVisible({
    timeout: 15_000,
  })
}

export async function expectNoCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas')).toHaveCount(0)
}

export async function expectDrawingPalette(page: Page): Promise<void> {
  await expect(page.locator('canvas')).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Use the .+ pen/ }).first(),
  ).toBeVisible()
}
