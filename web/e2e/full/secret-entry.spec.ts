import { expect, test } from '@playwright/test'
import { closePlayers, openThreePlayerGame } from '../helpers/contexts'
import { reachFFATurnInProgress } from '../helpers/play'

test(
  'E2E-S01: a Guesser page never shows the Secret Entry during a Play turn',
  { tag: '@full' },
  async ({ browser, request }) => {
    // Free-for-all so every non-Describer is unambiguously a Guesser (ADR 0008); the Secret Entry
    // must never reach a Guesser's DOM (ADR 0002/0012).
    const lobby = await openThreePlayerGame(browser, request)
    const { describerPage, guesserPage } = await reachFFATurnInProgress(lobby)

    // The Describer's PlayEntryCard renders the "Describe this" label above the drawn word; read the
    // concrete word so we can assert it is absent from the Guesser page.
    await expect(describerPage.getByText('Describe this')).toBeVisible({
      timeout: 15_000,
    })
    const entryText = (
      await describerPage
        .getByText('Describe this')
        .locator('xpath=following-sibling::div[1]')
        .textContent()
    )?.trim()
    expect(entryText, 'could not read the Describer entry text').toBeTruthy()

    // The Guesser sees the guessing headlines but never the entry-card label nor the word itself.
    await expect(
      guesserPage
        .getByText(/shout your guesses!|shout it out!|is describing/)
        .first(),
    ).toBeVisible({ timeout: 15_000 })
    await expect(guesserPage.getByText('Describe this')).not.toBeVisible()
    await expect(
      guesserPage.getByText(entryText ?? '', { exact: true }),
    ).not.toBeVisible()

    await closePlayers(lobby.all)
  },
)
