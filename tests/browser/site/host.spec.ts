import { expect } from '@playwright/test'

import { PASSWORD, press, stand, test } from '../hands'

// the website with the stand-in of FKN
test.use({ baseURL: 'http://localhost:4570' })

test('what waits goes out by itself, also while the vault is locked', async ({ page }) => {
  const isLocked = () => expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible()
  const leaveOne = async (username: string) => {
    await page.evaluate(async ({ username, password }) => {
      standIn.why = 'silent'
      await standIn.vault.unlock(password)
      await standIn.vault.set('shop', { username })
      await standIn.vault.sync()
      standIn.vault.lock()
      new BroadcastChannel('vault').postMessage(null)
    }, { username, password: PASSWORD })
    await isLocked()
  }
  await page.clock.install()
  await stand(page, '/')
  await press(page, 'Sync')
  await press(page, 'Sign in to FKN')
  await press(page, 'Sync with Ben')
  await expect(page.getByRole('status')).toHaveText('Synced')

  await leaveOne('ada@work.example')
  await page.evaluate(() => void (standIn.why = undefined))
  await page.clock.fastForward('15:00')
  await expect.poll(() => page.evaluate(() => standIn.mine.writes)).toBe(2)

  await leaveOne('fern')
  await page.reload()
  await isLocked()
  const asked = () => page.evaluate(async () => (await standIn.vault.status()).last?.state)
  await expect.poll(asked, 'also when it opens').toBe('signed out')
})
