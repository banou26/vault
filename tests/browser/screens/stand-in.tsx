import { render } from 'preact'

import { App } from '../../../src/screens/app'
import type { Draft, Host, Page, Settings } from '../../../src/screens/host'
import { alone, store } from '../../../src/vault/disk'
import { type Reach, startVault, Unreached } from '../../../src/vault/vault'
import { account, computer } from '../../fakes'

/** The extension's side of the screens in a normal page: `?popup` or `?tab`. A test changes what is beside it through `standIn`. */
const mine = account()
const standIn = {
  /** The FKN account, and another device of somebody. */
  mine,
  computer: () => computer().window(),
  /** Whose account it is. */
  name: 'Ben',
  /** Why FKN cannot be asked, or nothing when it can. */
  why: 'signed out' as Unreached['why'] | undefined,
  /** What `signIn` makes of it. */
  whyThen: undefined as Unreached['why'] | undefined,
  /** FKN answers after this. */
  wait: Promise.resolve(),
  /** Has the screens look again, as after a change in another window. */
  tell: () => {},
  /** Every call that leaves the screens. */
  calls: [] as unknown[][],
  fills: true,
  steps: ["Turn off Chrome's password saving", 'Pin Vault'],
  vault: undefined as unknown as Host['vault'],
}
type StandIn = typeof standIn
declare global {
  var standIn: StandIn
}
globalThis.standIn = standIn
globalThis.close = () => void standIn.calls.push(['close'])

const reach: Reach = async (work) => {
  await standIn.wait
  if (standIn.why) throw new Unreached(standIn.why)
  return work({ ...mine.fkn, name: async () => standIn.name })
}
const session = <T,>(name: string) => ({
  read: async () => JSON.parse(sessionStorage.getItem(name) ?? 'null') as T | null,
  write: async (value?: T) => sessionStorage.setItem(name, JSON.stringify(value ?? null)),
})

const vault = (standIn.vault = startVault(store, alone, reach))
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
  fill: async (fields) => {
    standIn.calls.push(['fill', fields])
    return standIn.fills
  },
  decline: async (never) => void standIn.calls.push(['decline', never]),
  ...(asked.has('offer') && { offer: asked.get('offer') ?
    { id: asked.get('offer')!, fields: { password: 'q8Xw-new-3Lm!' } } :
    { id: 'offered', fields: { name: new URL(origin).host, username: 'ada', password: 'q8Xw-new-3Lm!', [`site ${origin}`]: true } } }),
}

const host: Host = {
  vault,
  listen: (heard) => {
    standIn.tell = heard
    return () => {}
  },
  signIn: async () => {
    standIn.calls.push(['signIn'])
    await standIn.wait
    // where FKN does not answer, nobody can be asked
    if (standIn.whyThen === 'silent') throw new Unreached('silent')
    standIn.why = standIn.whyThen
    return !standIn.why
  },
  settings: {
    read: async () => ({ ...DEFAULT, ...(await settings.read()) }),
    write: async (change) => settings.write({ ...DEFAULT, ...(await settings.read()), ...change }),
  },
  draft: { read: async () => (await draft.read()) ?? undefined, write: draft.write },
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
}

// as the extension does it: open until the browser closes
const last = await key.read()
if (last) await vault.unlock(Uint8Array.fromHex(last))
addEventListener('pagehide', () => key.write(vault.key()?.toHex()))

render(<App host={host} />, document.getElementById('app')!)
