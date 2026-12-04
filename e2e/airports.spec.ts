import { test, expect } from '@playwright/test'
import { guess, playUntil, startRun, waitForRoundStart } from './harness'

// Airports mode loads the full guess list (about 4,000 airports with
// scheduled flights) when the mode is picked. Round 1 here is Chicago O'Hare.
test('Airports: small airports can be guessed, and found by country', async ({ page }) => {
  const { plan } = await startRun(page, 'airports')
  expect(plan[0].displayName).toBe("Chicago O'Hare (ORD)")
  await waitForRoundStart(page)
  await playUntil(page, 3)

  // Not in the old 122-airport list; ~70 miles north of O'Hare.
  await guess(page, 'Milwaukee', 'Milwaukee General Mitchell (MKE)')
  await expect(page.getByTestId('direction-hint')).toHaveText([/^\d+ mi ⬇️ away from Milwaukee General Mitchell \(MKE\)$/])

  const input = page.getByPlaceholder(/Type a/)
  await input.fill('tuvalu')
  await expect(page.locator('li')).toHaveText(['Funafuti International Airport (FUN)'])
  await input.fill('wales')
  await expect(page.locator('li').filter({ hasText: 'Cardiff' })).toHaveCount(1)
})
