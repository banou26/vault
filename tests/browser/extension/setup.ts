import { execFileSync } from 'node:child_process'

import { test } from '@playwright/test'

// before all the others, which run side by side and share these
for (const browser of ['chrome', 'firefox']) {
  for (const config of ['build.ts', 'life/build.ts']) {
    test(`${config} for ${browser}`, () => {
      execFileSync('npx', ['vp', 'build', '--config', `tests/browser/extension/${config}`, '--mode', browser], { stdio: 'inherit' })
    })
  }
}
