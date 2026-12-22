// Makes the PNG files from src/site/public/icon.svg: node scripts/icons.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const folder = fileURLToPath(new URL('../src/site/public/', import.meta.url))
const browser = await chromium.launch({ args: ['--mute-audio'] })
try {
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    // a phone cuts the corners itself
    const mark = readFileSync(`${folder}icon.svg`, 'utf8').replace(/ rx="[^"]+"/, '')
    await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${mark}`)
    await page.screenshot({ path: `${folder}icon-${size}.png` })
  }
} finally {
  await browser.close()
}
