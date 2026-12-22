import { type Reach, Unreached } from '../vault/vault'

import './fkn.css'

/** FKN's library puts a frame of fkn.app into the page as soon as it is loaded, so that waits for the first sync. */
const load = () =>
  import('../fkn/calls').catch(() => {
    // no browser asks for it again until the page itself is loaded again
    throw new Unreached('silent')
  })

export const reach: Reach = async (work) => work((await load()).fkn)

/** Lets the person sign in to FKN or unlock it, whose frame shows only meanwhile. Answers whether FKN can be asked now. */
export const signIn = async () => {
  const { signIn } = await load()
  const { classList } = document.documentElement
  classList.add('fkn')
  return signIn().finally(() => classList.remove('fkn'))
}
