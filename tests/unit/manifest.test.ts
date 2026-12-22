import { expect, test } from 'vitest'

import { manifest } from '../../src/extension/manifest'

test('each browser gets the background it knows', () => {
  expect(manifest('chrome').background).toEqual({ type: 'module', service_worker: 'background.js' })
  expect(manifest('firefox').background).toEqual({ type: 'module', scripts: ['background.js'] })
})

test('the script for web pages stays out of our own website', () => {
  expect(manifest('chrome').content_scripts[0]!.exclude_matches).toEqual(['https://vault.fkn.app/*'])
})
