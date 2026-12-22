import { expect, test } from '@playwright/test'

import { openChromium } from './chromium'
import { openFirefox } from './firefox'

test('the popup opens in Chromium', async () => {
  const extension = await openChromium()
  try {
    await expect((await extension.page('popup.html')).getByRole('heading', { name: 'Vault' })).toBeVisible()
  } finally {
    await extension.close()
  }
})

test('the popup opens in Firefox', async () => {
  const extension = await openFirefox()
  try {
    const popup = await extension.page('popup.html')
    await expect.poll(() => popup.evaluate('document.querySelector("h1")?.textContent')).toBe('Vault')
  } finally {
    await extension.close()
  }
})
