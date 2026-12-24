// Makes the PNG files from src/site/public/icon.svg: node scripts/icons.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const path = (name) => fileURLToPath(new URL(`../src/${name}`, import.meta.url))
const icon = readFileSync(path('site/public/icon.svg'), 'utf8')
const sizes = {
  // a phone cuts the corners itself, and may leave only a circle of it: so it gets the door alone, on the colour of the safe
  'site/public': [[180, 192, 512], `<style>body { background: #15181c }</style>${icon.replace('0 0 512 512', '-80 -101 674 674')}`],
  'extension/public': [[16, 32, 48, 128], icon],
}

const browser = await chromium.launch({ args: ['--mute-audio'] })
try {
  for (const [folder, [all, drawing]] of Object.entries(sizes)) {
    for (const size of all) {
      const page = await browser.newPage({ viewport: { width: size, height: size } })
      await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${drawing}`)
      await page.screenshot({ path: path(`${folder}/icon-${size}.png`), omitBackground: true })
    }
  }
} finally {
  await browser.close()
}
