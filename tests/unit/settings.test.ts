import { expect, test, vi } from 'vitest'

import { settings } from '../../src/extension/settings'

test('a choice that is taken back is gone', async () => {
  const kept: Record<string, unknown> = {}
  const local = {
    get: async () => ({ ...kept }),
    // as Chromium does it
    set: async (values: object) => void Object.assign(kept, JSON.parse(JSON.stringify(values))),
    remove: async (names: string[]) => { for (const name of names) delete kept[name] },
  }
  vi.stubGlobal('chrome', { storage: { local } })
  await settings.write({ lockAfter: 15, icon: false })
  expect(await settings.read()).toEqual({ lockAfter: 15, icon: false, offers: true, never: [] })
  await settings.write({ lockAfter: undefined })
  expect(await settings.read()).toEqual({ icon: false, offers: true, never: [] })
})
