import { expect, test } from '@playwright/test'

test('the website opens', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Vault' })).toBeVisible()
})
