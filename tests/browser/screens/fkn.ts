import { type Reach, Unreached, type Vault } from '../../../src/vault/vault'
import { account, computer } from '../../fakes'

/** A test changes what is beside the screens through this. */
const standIn = {
  /** The FKN account, and another device of somebody. */
  mine: account(),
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
  vault: undefined as unknown as Vault,
}
type StandIn = typeof standIn
declare global {
  var standIn: StandIn
}
globalThis.standIn = standIn

export const reach: Reach = async (work) => {
  await standIn.wait
  if (standIn.why) throw new Unreached(standIn.why)
  return work({ ...standIn.mine.fkn, name: async () => standIn.name })
}

export const signIn = async () => {
  standIn.calls.push(['signIn'])
  await standIn.wait
  // where FKN does not answer, nobody can be asked
  if (standIn.whyThen === 'silent') throw new Unreached('silent')
  standIn.why = standIn.whyThen
  return !standIn.why
}
