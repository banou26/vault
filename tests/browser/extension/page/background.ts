// Stands in for the background: keeps what the pages say, and joins the two halves of a sign-in that is spread over two pages.
import type { Message } from '../../../../src/extension/page/page'

let turn = Promise.resolve()

chrome.runtime.onMessage.addListener((message: Message, { origin, tab }) => {
  if ('wake' in message) return
  turn = turn.then(async () => {
    const { heard = [], [`typed ${tab!.id}`]: before } = await chrome.storage.session.get<Record<string, any>>()
    const now = 'typed' in message && { site: origin, ...(before?.site === origin && { username: before.username }), ...message.typed }
    await chrome.storage.session.set({ heard: [...heard, { origin, ...message }], ...(now && { [`typed ${tab!.id}`]: now }) })
  })
})
