import { expect, type BrowserContext, type Page } from '@playwright/test'

const REJOIN_PREFIX = 'hat.rejoin.'

/** Capture the app's WebSocket so tests can send wire commands on the seated connection. */
export async function installWsCapture(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const Original = WebSocket
    const hatWindow = window as typeof window & {
      __hatLastWs?: WebSocket
      __hatSendCommand?: (command: object) => boolean
    }
    hatWindow.__hatSendCommand = (command: object) => {
      const socket = hatWindow.__hatLastWs
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(command))
        return true
      }
      return false
    }
    window.WebSocket = new Proxy(Original, {
      construct(_target, args: [string | URL, (string | string[])?]) {
        const socket = new Original(...args)
        hatWindow.__hatLastWs = socket
        return socket
      },
    })
  })
}

export async function readSeatPlayerIds(
  page: Page,
  gameId: string,
): Promise<string[]> {
  return page.evaluate((id) => {
    const raw = localStorage.getItem(`hat.rejoin.${id}`)
    if (!raw) {
      return []
    }
    try {
      const parsed = JSON.parse(raw) as { tokens?: Record<string, string> }
      return Object.keys(parsed.tokens ?? {})
    } catch {
      return []
    }
  }, gameId)
}

export async function activatePlayerOnDevice(
  page: Page,
  playerId: string,
): Promise<void> {
  const sent = await page.evaluate((id) => {
    const hatWindow = window as typeof window & {
      __hatSendCommand?: (command: object) => boolean
    }
    return (
      hatWindow.__hatSendCommand?.({
        type: 'activatePlayer',
        payload: { playerId: id },
      }) ?? false
    )
  }, playerId)
  if (!sent) {
    throw new Error(`activatePlayerOnDevice: could not send for ${playerId}`)
  }
}

export async function addPlayerOnDevice(
  page: Page,
  nickname: string,
): Promise<void> {
  await page.getByRole('button', { name: '+ Add player' }).click()
  await page.getByPlaceholder("Player's name").fill(nickname)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText(nickname, { exact: true })).toBeVisible({
    timeout: 10_000,
  })
}

/** Expand the bench's collapsible "on this device" seat list if it isn't already open. */
export async function openDeviceSeats(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: /on this device/ })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click()
  }
}

export async function removePlayerFromDevice(
  page: Page,
  nickname: string,
): Promise<void> {
  await openDeviceSeats(page)
  await page
    .getByRole('button', { name: `Remove ${nickname} from this device` })
    .click()
}

export { REJOIN_PREFIX }
