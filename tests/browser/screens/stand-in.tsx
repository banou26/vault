// The screens in a normal page: `?popup` or `?tab` with a stand-in of the extension's side, else with the website's own. FKN is a stand-in in all
import { render } from 'preact'

import { App } from '../../../src/screens/app'
import type { Draft, Host, Page, Settings } from '../../../src/screens/host'
import { alone, store } from '../../../src/vault/disk'
import { startVault, type Vault } from '../../../src/vault/vault'
import { reach, signIn } from './fkn'

globalThis.close = () => void standIn.calls.push(['close'])

const session = <T,>(name: string) => ({
  read: async () => JSON.parse(sessionStorage.getItem(name) ?? 'null') as T | null,
  write: async (value?: T) => sessionStorage.setItem(name, JSON.stringify(value ?? null)),
})

const key = session<string>('key')
const settings = session<Settings>('settings')
const draft = session<Draft>('draft')
const DEFAULT: Settings = { icon: true, offers: true, never: ['https://news.example'] }

const asked = new URLSearchParams(location.search)
const origin = asked.get('page') ?? 'https://shop.example'
const owner = (address: string) => new URL(address).host.split('.').slice(-2).join('.')
const page: Page = {
  origin,
  kinds: (asked.get('kinds') ?? 'username password').split(' ').filter(Boolean) as Page['kinds'],
  isNear: (address) => owner(address) === owner(origin),
  fill: async (...given) => {
    standIn.calls.push(['fill', ...given])
    return standIn.fills
  },
  decline: async (never) => void standIn.calls.push(['decline', never]),
  ...(asked.has('offer') && { offer: asked.get('offer') ?
    { id: asked.get('offer')!, fields: { password: 'q8Xw-new-3Lm!' } } :
    { id: 'offered', fields: { name: new URL(origin).host, username: 'ada', password: 'q8Xw-new-3Lm!', [`site ${origin}`]: true } } }),
}

const extension = (): Host => ({
  vault: startVault(store, alone, reach),
  listen: (heard) => {
    standIn.tell = heard
    return () => {}
  },
  signIn,
  settings: {
    read: async () => ({ ...DEFAULT, ...(await settings.read()) }),
    write: async (change) => settings.write({ ...DEFAULT, ...(await settings.read()), ...change }),
  },
  draft: { read: async () => (vault.key() && (await draft.read())) || undefined, write: draft.write },
  ...(asked.has('popup') && { page: asked.has('alone') ? undefined : page, openTab: async (place) => void standIn.calls.push(['openTab', place]) }),
  ...(asked.has('tab') && {
    steps: async () => standIn.steps.map((name) => ({
      name,
      ...(name !== 'Pin Vault' && { start: async () => {
        // a browser grants a permission only inside of the press
        if (event?.type === 'click') standIn.steps = standIn.steps.filter((other) => other !== name)
      } }),
    })),
  }),
})

// it has listeners and timers, so it is loaded only where it is used
const host = asked.has('popup') || asked.has('tab') ? extension() : (await import('../../../src/site/host')).host
const vault = (standIn.vault = host.vault as Vault)

// as the extension does it: open until the browser closes
const last = await key.read()
if (last) await vault.unlock(Uint8Array.fromHex(last))
addEventListener('pagehide', () => key.write(vault.key()?.toHex()))

render(<App host={host} />, document.getElementById('app')!)
