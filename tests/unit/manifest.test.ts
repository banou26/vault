import { expect, test } from 'vitest'

import { manifest } from '../../src/extension/manifest'

test('each browser gets the background it knows', () => {
  expect(manifest('chrome').background).toEqual({ type: 'module', service_worker: 'background.js' })
  expect(manifest('firefox').background).toEqual({ type: 'module', scripts: ['background.js'] })
})
