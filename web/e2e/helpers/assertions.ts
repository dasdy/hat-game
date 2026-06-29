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
    page.getByRole('button', { name: /Lock & start/ }),
  ).not.toBeVisible()
}

export async function expectNoGotIt(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /Got it/ })).not.toBeVisible()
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
