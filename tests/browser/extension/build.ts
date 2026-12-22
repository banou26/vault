import { fileURLToPath } from 'node:url'

import type { ConfigEnv, UserConfig } from 'vite-plus'

import config from '../../../vite.config'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** The extension as it is, with a background that does what a test asks. */
export default (env: ConfigEnv): UserConfig => {
  const real = config(env)
  const input = real.environments!.client!.build!.rolldownOptions!.input as string[]
  real.build!.outDir = path(`../../../build/test-${env.mode}`)
  input[1] = path('background.ts')
  return real
}
