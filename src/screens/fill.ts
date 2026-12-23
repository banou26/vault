import type { Fields } from '../vault/items'
import type { Login } from '../vault/login'
import { groupOf } from '../vault/site'
import { useHere } from './here'

/** What can be done with a login on the web page beside the popup. */
export const useFill = () => {
  const { host: { page, vault } } = useHere()
  const group = ({ sites }: Login) => (page ? groupOf(sites, page) : 'other')
  return {
    group,
    /** Only where the login belongs, and where there is something to fill. */
    fits: (login: Login) => !!page?.kinds.length && group(login) !== 'other',
    /** The person asked for it, so from now on it belongs to this very address too. Answers whether it was filled, and then the popup is closed. */
    fill: async (id: string, login: Login, fields: Fields, before?: string) => {
      if (group(login) === 'near') await vault.set(id, { [`site ${page!.origin}`]: true }).catch(() => {})
      return page!.fill(fields, before).catch(() => false)
    },
  }
}
