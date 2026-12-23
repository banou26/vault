import { type Device, type Fkn, type Kept, type Passkey, startDevice } from '../src/vault/device'
import { type Bytes, join, random, Refused } from '../src/vault/file'

/** One account's file. `race` runs once, just before the next write. */
export const account = (name = 'mine') => {
  const there = { file: undefined as Bytes | undefined, version: 0, writes: 0, unreadable: false, race: undefined as (() => Promise<unknown>) | undefined }
  const version = () => (there.file ? `${name} ${there.version}` : null)
  const put = (file: Bytes) => Object.assign(there, { file, version: there.version + 1, unreadable: false })
  const fkn: Fkn = {
    look: async () => version(),
    read: async () => there.file ? { version: version()!, ...(!there.unreadable && { file: there.file }) } : null,
    write: async (file, over) => {
      const { race } = there
      there.race = undefined
      await race?.()
      if (version() !== over) return null
      put(file)
      there.writes += 1
      return version()
    },
  }
  return Object.assign(there, { fkn, put })
}

/** The windows of one device. */
export const computer = (kept: Kept = {}) => {
  let turn: Promise<unknown> = Promise.resolve()
  const disk = { kept }
  const alone = <T>(work: () => Promise<T>) => {
    const mine = turn.then(work)
    turn = mine.catch(() => {})
    return mine
  }
  const store = { read: async () => disk.kept, write: async (next: Kept) => void (disk.kept = next) }
  return { disk, store, alone, window: () => startDevice(store, alone) }
}

/** What a passkey says: always the same to the same question, and no other passkey says that. */
export const answerOf = async ({ id }: Pick<Passkey, 'id'>, question: Bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', join(id, question)))

/** Somebody makes a passkey for the open vault. */
export const makePasskey = async (device: Device) => {
  const passkey: Passkey = { id: random(16), transports: ['usb'], question: random(32) }
  await device.keepPasskey({ ...passkey, answer: await answerOf(passkey, passkey.question) })
}

/** Somebody touches the passkey of this device. The vault opens only with what comes back, so that something else can happen first. */
export const touch = async (device: Device) => {
  const { passkey } = await device.status()
  if (!passkey) throw new Refused('password')
  const question = random(32)
  const [answer, later] = [await answerOf(passkey, passkey.question), await answerOf(passkey, question)]
  return { answer, later, unlock: () => device.unlockWith(answer, { question, answer: later }) }
}
