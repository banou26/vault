import { fileURLToPath } from 'node:url'

import preact from '@preact/preset-vite'
import { defineConfig } from 'vite-plus'

import { manifest } from './src/extension/manifest'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

const site = {
  root: path('src/site'),
  build: { target: 'esnext', outDir: path('build/site'), emptyOutDir: true },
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
          input: [path('src/extension/popup.html'), path('src/extension/background.ts')],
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
    ...(browser ? extension(browser) : site),
    plugins: [
      preact(),
      browser && {
        name: 'manifest',
        applyToEnvironment: ({ name }) => name === 'client',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(manifest(browser), null, 2) })
        },
      },
    ],
    test: { root: path('.'), include: ['tests/{unit,lives}/**/*.test.ts'] },
  }
})
