import { fileURLToPath } from 'node:url'

import type { ConfigEnv, UserConfig } from 'vite-plus'

import config from '../../../vite.config'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** The extension as it is, but with a background that does what a test asks, and with an empty page to ask it from. */
export default (env: ConfigEnv): UserConfig => {
  const real = config(env)
  real.build!.outDir = path(`../../../build/test-${env.mode}`)
  real.environments!.client!.build!.rolldownOptions!.input = path('background.ts')
  real.plugins!.push({
    name: 'page',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'page.html', source: '<!doctype html>' })
    },
  })
  return real
}
