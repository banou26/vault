import { readFileSync } from 'node:fs'

import { expect, test } from 'vitest'

import { scripts } from '../../package.json'
import playwright from '../../playwright.config'

test('GitHub runs every test, but for the one that needs a copy of FKN', () => {
  const check = readFileSync('.github/workflows/check.yml', 'utf8')
  const suites = Object.keys(scripts).filter((name) => name.startsWith('test:') && name !== 'test:signed-in').map((name) => `npm run ${name}`)
  const browsers = playwright.projects!.filter(({ name }) => name !== 'build').map(({ name }) => `--project=${name}`)
  expect(['npm test', ...suites, ...browsers].filter((part) => !check.includes(part))).toEqual([])
})
