import { execFileSync } from 'node:child_process'

import { test } from '@playwright/test'

for (const browser of ['chrome', 'firefox']) {
  test(`the extension with a made-up account, for ${browser}`, () => {
    execFileSync('npx', ['vp', 'build', '--config', 'tests/browser/extension/life/build.ts', '--mode', browser], { stdio: 'inherit' })
  })
}
