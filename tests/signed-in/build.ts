import { fileURLToPath } from 'node:url'

import type { ConfigEnv, UserConfig } from 'vite-plus'

import build from '../browser/extension/build'

const here = (text: string) => text.replaceAll('https://vault.fkn.app', 'http://localhost')

/** The extension of the browser tests, for the copy of FKN on this computer: with the library that was built for it, and with our website there too. */
export default (env: ConfigEnv): UserConfig => {
  const config = build(env)
  config.build!.outDir = fileURLToPath(new URL(`../../build/rig-${env.mode}`, import.meta.url))
  // what that library needs itself comes from our packages
  config.resolve = { alias: { '@fkn/lib': process.env.FKN_LIB! }, dedupe: ['osra', 'ip-address', 'buffer'] }
  config.plugins!.push({
    name: 'here',
    generateBundle(_, files) {
      for (const file of Object.values(files)) {
        if (file.type === 'chunk') file.code = here(file.code)
        else if (typeof file.source === 'string') file.source = here(file.source)
      }
    },
  })
  return config
}
