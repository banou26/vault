// Stands in for the background: keeps what the pages say.
import type { Message } from '../../../../src/extension/page/page'

let turn = Promise.resolve()

chrome.runtime.onMessage.addListener((message: Message, { origin }) => {
  if ('wake' in message) return
  turn = turn.then(async () => {
    const { heard = [] } = await chrome.storage.session.get<{ heard?: object[] }>('heard')
    await chrome.storage.session.set({ heard: [...heard, { origin, ...message }] })
  })
})
