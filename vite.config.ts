import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import preact from '@preact/preset-vite'
import { defineConfig } from 'vite-plus'

import { version } from './package.json'
import { manifest } from './src/extension/manifest'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** What Cloudflare sends with every page, so that a preview and the tests run under the same rules. */
const headers = () => {
  const rules = readFileSync(path('src/site/public/_headers'), 'utf8').match(/^\/\*\n((?: .+\n)+)/m)![1]!
  return Object.fromEntries(rules.trim().split('\n').map((rule) => rule.trim().split(/: (.*)/)))
}

const site = {
  root: path('src/site'),
  // what is not there is a 404, as Cloudflare has it because of 404.html. With the start page in its place a build would look whole to the worker
  appType: 'mpa' as const,
  build: {
    target: 'esnext',
    outDir: path('build/site'),
    emptyOutDir: true,
    rolldownOptions: {
      input: [path('src/site/index.html'), path('src/site/worker.ts')],
      output: { entryFileNames: ({ name }: { name: string }) => (name === 'worker' ? 'worker.js' : 'assets/[name]-[hash].js') },
    },
  },
  preview: { headers: headers() },
}

/** The popup, the extension's tab and the website in a normal page, for the tests, with a stand-in of FKN. */
const screens = {
  root: path('tests/browser/screens'),
  resolve: { alias: { './fkn': path('tests/browser/screens/fkn.ts') } },
  build: { target: 'esnext', outDir: path('build/screens'), emptyOutDir: true },
}

/** Runs in a web page, where a file cannot import another one, so each of these is built on its own. */
const inPage = (file: string, name: string) => ({
  consumer: 'client' as const,
  build: { emptyOutDir: false, lib: { entry: path(`src/extension/${file}`), formats: ['iife' as const], name: 'vault', fileName: () => `${name}.js` } },
})

const extension = (browser: 'chrome' | 'firefox') => ({
  root: path('src/extension'),
  base: './',
  build: { target: 'esnext', outDir: path(`build/${browser}`), modulePreload: false },
  environments: {
    client: {
      build: {
        emptyOutDir: true,
        rolldownOptions: {
          input: ['popup.html', 'tab.html', 'background.ts'].map((file) => path(`src/extension/${file}`)),
          output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js', assetFileNames: '[name][extname]' },
        },
      },
    },
    page: inPage('page/page.ts', 'page'),
    fill: inPage('page/fill.ts', 'fill'),
    carry: inPage('carry.ts', 'carry'),
  },
  // no left-over: without it only the part called client is built, and nothing says so
  builder: {},
})

export default defineConfig(({ mode }) => {
  const browser = mode === 'chrome' || mode === 'firefox' ? mode : undefined
  return {
    ...(browser ? extension(browser) : mode === 'screens' ? screens : site),
    plugins: [
      // of every library that a build has in it. Each environment writes its own, or the last one would take the place of the others
      { name: 'licenses', configEnvironment: (name) => ({ build: { license: { fileName: `licenses/${name}.txt` } } }) },
      // so that a new version is another website, also when only its headers changed
      !browser && { name: 'version', transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'version', content: version }, injectTo: 'head' }] },
      preact(),
      !browser && {
        name: 'files',
        transformIndexHtml: {
          order: 'post' as const,
          handler: (_: string, { bundle = {} }) => {
            const content = Object.keys(bundle).filter((name) => name.startsWith('assets/')).map((name) => `/${name}`).join(' ')
            return [{ tag: 'meta', attrs: { name: 'files', content }, injectTo: 'head' as const }]
          },
        },
      },
      browser && {
        name: 'manifest',
        applyToEnvironment: ({ name }) => name === 'client',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(manifest(browser), null, 2) })
        },
      },
    ],
    // a main password is slow on purpose, and a computer can have other work
    test: { root: path('.'), include: ['tests/{unit,lives,release}/**/*.test.ts'], testTimeout: 20_000 },
  }
})
