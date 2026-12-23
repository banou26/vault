// Makes the pictures that the stores ask for, on made-up logins: store/answers.md. The ones of the popup itself have to be there first.
//
//   npx playwright test --project=look -g popup && node scripts/pictures.mjs     writes build/pictures

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const icon = readFileSync(path('src/site/public/icon.svg'), 'utf8')

const browser = await chromium.launch({ args: ['--mute-audio'] })
const take = async (name, width, height, content) => {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.setContent(content)
  await page.screenshot({ path: path(`build/pictures/${name}.png`), omitBackground: true })
}
try {
  // Chrome asks for an empty margin around the drawing
  await take('icon', 128, 128, `<style>body { margin: 16px } svg { display: block; width: 96px; height: 96px }</style>${icon}`)
  await take('logo', 300, 300, `<style>body { margin: 0 } svg { display: block; width: 300px; height: 300px }</style>${icon}`)

  // an offer comes after a sign-in, and is only as high as its buttons
  for (const [name, height, username, password] of [['list', 560], ['offer', 284, 'ada', 't7kQ2xRm9VbL!'], ['login', 560], ['new', 560]]) {
    const popup = readFileSync(path(`test-results/pictures/popup-${name}-light.png`), 'base64')
    // larger than it is, since Chrome shows the pictures at half their size
    await take(name, 1280, 800, `
      <style>
        body { zoom: 1.4; margin: 0; background: #f3f4f6; font: 16px/1.5 system-ui, sans-serif; color: #15181c }
        form { position: absolute; left: 88px; top: 88px; width: 288px; display: grid; gap: 8px }
        input, button { box-sizing: border-box; height: 44px; margin-bottom: 12px; padding: 0 12px; border: 1px solid #868b96; font: inherit }
        button { background: #dfe2e7 }
        div { position: absolute; right: 48px; top: 0; width: 360px; height: ${height}px; overflow: hidden; box-shadow: 0 4px 24px #0004 }
        img { display: block; width: 360px }
      </style>
      <form>
        <h1>Shop</h1>
        Username <input value="${username ?? ''}">
        Password <input type="password" value="${password ?? ''}">
        <button>Sign in</button>
      </form>
      <div><img src="data:image/png;base64,${popup}"></div>`)
  }
} finally {
  await browser.close()
}
