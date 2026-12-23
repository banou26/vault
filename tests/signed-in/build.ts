import { fileURLToPath } from 'node:url'

import type { ConfigEnv, UserConfig } from 'vite-plus'

import site from '../../vite.config'
import extension from '../browser/extension/build'

const here = (text: string) => text.replaceAll('https://vault.fkn.app', 'http://localhost')

/** The website, and the extension of the browser tests, for the copy of FKN on this computer: with the library that was built for it. */
export default (env: ConfigEnv): UserConfig => {
  const config = env.mode === 'site' ? site(env) : extension(env)
  config.build!.outDir = fileURLToPath(new URL(`../../build/rig-${env.mode}`, import.meta.url))
  // what that library needs itself comes from our packages
  config.resolve = { alias: { '@fkn/lib': process.env.FKN_LIB! }, dedupe: ['osra', 'ip-address'] }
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
