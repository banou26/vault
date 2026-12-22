import type { Host } from '../screens/host'
import { background } from './host'

const isFirefox = import.meta.env.MODE === 'firefox'
const browserName = isFirefox ? 'Firefox' : navigator.userAgent.includes(' Edg/') ? 'Edge' : 'Chrome'

const privacy = { permissions: ['privacy' as const] }
const asksToSave = async () => !(await chrome.permissions.contains(privacy)) || !!(await chrome.privacy.services.passwordSavingEnabled.get({})).value
const askNoMore = async () => {
  // the first thing after the press, or Firefox does not ask the person
  if (await chrome.permissions.request(privacy)) await chrome.privacy.services.passwordSavingEnabled.set({ value: false })
}

/** Firefox tells about hidden tabs once, when the first one is hidden: the one that a sync needs. */
const hasHidden = async () => (await chrome.tabs.query({ url: 'https://vault.fkn.app/carry/*' })).some((tab) => 'hidden' in tab && tab.hidden)

/** What is left to do in this browser. */
export const steps: NonNullable<Host['steps']> = async () => [
  ...((await asksToSave()) ? [{ name: `Turn off ${browserName}'s password saving`, start: askNoMore }] : []),
  ...((await chrome.action.getUserSettings()).isOnToolbar ? [] : [{ name: 'Pin Vault' }]),
  ...(isFirefox && !(await hasHidden()) ? [{ name: 'Press Keep Tabs Hidden', start: async () => void (await background.sync()) }] : []),
]
