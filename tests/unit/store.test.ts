import { readFileSync } from 'node:fs'

import { expect, test } from 'vitest'

import { manifest } from '../../src/extension/manifest'

const textOf = (name: string) => readFileSync(new URL(`../../store/${name}`, import.meta.url), 'utf8')

test.each(['chrome', 'firefox'] as const)('gives a reason for everything that the extension may do in %s', (browser) => {
  const said: Record<string, unknown> = manifest(browser)
  const asked = ['permissions', 'optional_permissions', 'host_permissions'].flatMap((name) => said[name] ?? [])
  expect(asked).toContain('storage')
  expect(textOf('answers.md').match(/(?<=^- \*\*`)[^`]+/gm)).toEqual(expect.arrayContaining(asked))
})

test('has texts that fit into the forms of the stores', () => {
  // Chrome takes 132 characters from the manifest, Mozilla 250 without an address
  expect(manifest('chrome').description).toMatch(/^(?!.*:\/\/).{20,132}$/)
  // Edge asks for 250 to 10,000 characters, and that no other browser is named
  const description = textOf('description.txt')
  expect(description.length).toBeGreaterThan(250)
  expect(description.length).toBeLessThan(10_000)
  expect(description).not.toMatch(/chrome|edge\b|firefox|safari/i)
  // Mozilla reads 3,000 characters of notes, and Chrome's field for a way to try it takes 500
  const notes = textOf('notes.txt')
  expect(notes.length).toBeLessThan(3000)
  expect(notes.slice(notes.indexOf('To try it'), notes.indexOf('To try Sync')).length).toBeLessThan(500)
})
