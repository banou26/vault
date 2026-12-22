import { fileURLToPath } from 'node:url'

import type { ConfigEnv, UserConfig } from 'vite-plus'

import config from '../../../../vite.config'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** The extension as it is, with a made-up account in place of FKN. */
export default (env: ConfigEnv): UserConfig => {
  const real = config(env)
  real.build!.outDir = path(`../../../../build/life-${env.mode}`)
  real.resolve = { alias: { './fkn': path('fkn.ts') } }
  return real
}
