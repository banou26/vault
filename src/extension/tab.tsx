import { render } from 'preact'

import { App } from '../screens/app'
import { unlockWithPasskey } from '../screens/passkey'
import { background, host } from './host'
import { steps } from './steps'

render(<App host={{ ...host, steps }} />, document.getElementById('app')!)

// the popup sends the person here for it: Firefox shows them no question there, and Chrome closes it when they cancel
if (location.hash === '#passkey') {
  const opened = await unlockWithPasskey(background)
  // in Firefox they can type the main password meanwhile, and go on here
  if (location.hash === '#passkey') await background.goBack((await chrome.tabs.getCurrent())!, Number(location.search.slice(1)), opened)
}
