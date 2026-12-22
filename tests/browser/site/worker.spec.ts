import { cp, readFile, rename, rm, writeFile } from 'node:fs/promises'

import { expect, type Page, test } from '@playwright/test'
import { preview } from 'vite'

import { add, begin, field, fill, names, press, title, unlock } from '../hands'

const SHOP = { Name: 'Shop', Username: 'ada', Password: 't7kQ2xRm9VbL!', Website: 'shop.example' }

/** The built site in a folder of the test, on a server that can stop. `asked` has every path that it was asked for. */
const serve = async (folder: string) => {
  await cp('build/site', folder, { recursive: true })
  const server = await preview({ build: { outDir: folder }, preview: { port: 0 }, logLevel: 'silent' })
  const asked: string[] = []
  server.httpServer.prependListener('request', ({ url }) => asked.push(url!))
  return { address: server.resolvedUrls!.local[0]!, asked, stop: () => server.close() }
}

/** A later build: its scripts have other names, and those before are gone. It sets another title. */
const release = async (folder: string) => {
  const page = await readFile(`${folder}/index.html`, 'utf8')
  const [main, words] = [/index-[^" ]+\.js/.exec(page)![0], /words-[^" ]+\.js/.exec(page)![0]]
  const script = await readFile(`${folder}/assets/${main}`, 'utf8')
  await writeFile(`${folder}/assets/second.js`, `${script.replaceAll(words, 'six.js')}\ndocument.title = 'second'`)
  await rm(`${folder}/assets/${main}`)
  await rename(`${folder}/assets/${words}`, `${folder}/assets/six.js`)
  await writeFile(`${folder}/index.html`, page.replaceAll(main, 'second.js').replaceAll(words, 'six.js'))
}

/** The six words are in a file of their own, which is loaded only now. */
const suggest = async (page: Page) => {
  await press(page, 'Settings')
  await press(page, 'Main password')
  await press(page, 'Suggest')
  await expect(field(page, 'Main password')).toHaveValue(/^[a-z-]+( [a-z-]+){5}$/)
}

test('after the first visit it works without a network', async ({ page }, info) => {
  const { address, stop } = await serve(info.outputPath('site'))
  await begin(page, address)
  await add(page, SHOP)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await stop()
  await page.reload()
  await unlock(page)
  await expect(title(page)).toHaveText('Shop')
  await press(page, 'Back')
  await expect(names(page)).toHaveText(['Shop'])
  await suggest(page)
})

test('a new build shows at the next load, and only when it is there as a whole', async ({ page, context }, info) => {
  const folder = info.outputPath('site')
  const { address, asked, stop } = await serve(folder)
  await begin(page, address)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await press(page, 'New login')
  await fill(page, 'Name', 'Bakery')

  const style = /assets\/index-[^"]+\.css/.exec(await readFile(`${folder}/index.html`, 'utf8'))![0]
  await release(folder)
  await rename(`${folder}/${style}`, `${folder}/late.css`)
  const other = await context.newPage()
  asked.length = 0
  await other.goto(address)
  await expect.poll(() => asked, 'it looks for the new build at every load').toContain(`/${style}`)
  await other.reload()
  await expect(title(other)).toHaveText('Vault')
  await expect(other, 'one file is missing').toHaveTitle('Vault')

  await rename(`${folder}/late.css`, `${folder}/${style}`)
  await expect(async () => {
    await other.reload()
    await expect(title(other)).toHaveText('Vault')
    await expect(other).toHaveTitle('second', { timeout: 500 })
  }).toPass()

  await stop()
  await expect(field(page, 'Name'), 'an edit goes on').toHaveValue('Bakery')
  await press(page, 'Save')
  await press(page, 'Back')
  await suggest(page)
  await expect(page).toHaveTitle('Vault')
})

test('it answers for nothing but the site itself', async ({ page }, info) => {
  const folder = info.outputPath('site')
  const { address, stop } = await serve(folder)
  await writeFile(`${folder}/other.html`, '<h1>Another page</h1>')
  await page.goto(address)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.goto(`${address}other.html`)
  await expect(title(page)).toHaveText('Another page')
  await stop()
})
