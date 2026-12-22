import { fileURLToPath } from 'node:url'

import preact from '@preact/preset-vite'
import { defineConfig } from 'vite-plus'

import { manifest } from './src/extension/manifest'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

const site = {
  root: path('src/site'),
  build: { target: 'esnext', outDir: path('build/site'), emptyOutDir: true },
}

const extension = (browser: 'chrome' | 'firefox') => ({
  root: path('src/extension'),
  base: './',
  build: {
    target: 'esnext',
    outDir: path(`build/${browser}`),
    emptyOutDir: true,
    modulePreload: false,
    rolldownOptions: {
      input: [path('src/extension/popup.html'), path('src/extension/background.ts')],
      output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js', assetFileNames: '[name][extname]' },
    },
  },
})

export default defineConfig(({ mode }) => {
  const browser = mode === 'chrome' || mode === 'firefox' ? mode : undefined
  return {
    ...(browser ? extension(browser) : site),
    plugins: [
      preact(),
      browser && {
        name: 'manifest',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(manifest(browser), null, 2) })
        },
      },
    ],
    test: { root: path('.'), include: ['tests/{unit,lives}/**/*.test.ts'] },
  }
})
