import { type ComponentChild, render } from 'preact'

import { App } from '../screens/app'
import { Front } from '../screens/parts'
import { unlockWithPasskey } from '../screens/passkey'
import { background, host } from './host'
import { steps } from './steps'

const show = (screen: ComponentChild) => render(screen, document.getElementById('app')!)

// the popup sends the person here for it: Firefox shows them no question there, and Chrome closes it when they cancel
if (location.hash === '#passkey') {
  // or this tab would ask again, and close again, each time somebody reopens the tab that they closed last
  location.replace('#')
  // only the name beside the browser's question: this tab closes after it, with whatever somebody had begun here
  show(<div class="app"><Front>{null}</Front></div>)
  const opened = await unlockWithPasskey(background)
  await background.goBack((await chrome.tabs.getCurrent())!, Number(location.search.slice(1)), opened)
}
show(<App host={{ ...host, steps }} />)
