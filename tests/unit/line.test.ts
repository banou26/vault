import { expect, test } from 'vitest'

import type { Status } from '../../src/screens/here'
import { lineOf } from '../../src/screens/line'

type Last = NonNullable<Status['last']>
const line = (state: Last['state'] | undefined, { shared = true, unsent = false, runs = false, erases = false } = {}) => {
  const last = state && { state, version: 'one', account: 'Ben' }
  const { text, button } = lineOf({ vault: true, open: true, shared, unsent, passkey: undefined, last }, runs, erases)
  return [text, button].filter(Boolean).join(' | ')
}

test('one line says how the vault stands with FKN, and one button does something about it', () => {
  const first = { shared: false, unsent: true }
  expect(line(undefined, first)).toBe('Only on this device | Sync')
  expect(line('signed out', first), 'the person closed the sign-in').toBe('Only on this device | Sync')
  expect(line(undefined, { ...first, erases: true }), 'in Safari').toBe('The vault is gone after a week without a visit | Sync')
  expect(line('silent', first)).toBe('Not synced yet | Try again')
  expect(line('empty', first)).toBe('Sync with Ben')
  expect(line('other', first)).toBe('Another vault in this account | Open it')

  expect(line(undefined)).toBe('Synced')
  expect(line(undefined, { erases: true }), 'it is at FKN').toBe('Synced')
  expect(line('done')).toBe('Synced')
  expect(line('done', { unsent: true })).toBe('Not synced yet | Try again')
  expect(line('done', { unsent: true, runs: true }), 'nobody has to do anything').toBe('Not synced yet')
  for (const state of ['silent', 'busy', 'locked'] as const) expect(line(state), 'others may have changed something').toBe('Not synced yet | Try again')
  expect(line('signed out')).toBe('Signed out of FKN | Sign in')
  expect(line('shut')).toBe('FKN is locked | Unlock')
  expect(line('empty')).toBe('Sync with Ben')
  expect(line('other')).toBe('Another vault in this account | Open it')
  expect(line('newer')).toBe('Update Vault to sync')
  expect(line('damaged')).toBe('The copy at FKN does not open | Replace it')
})
