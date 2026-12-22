import type { Alone, Kept, Store } from './device'
import { type Bytes, toHex } from './file'

const asked = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const opened = () => {
  const request = indexedDB.open('vault', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('kept')
  return asked(request)
}

const sumOf = async (file: Bytes) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', file)))

export const store: Store = {
  read: async () => {
    const database = await opened()
    const { sum, ...kept } = (await asked<(Kept & { sum?: string }) | undefined>(database.transaction('kept').objectStore('kept').get('kept'))) ?? {}
    database.close()
    // a locked device sends its copy without opening it, and one that came back wrong would take the place of a whole one
    if (kept.file && (await sumOf(kept.file)) !== sum) throw new Error('the disk did not give back what was written')
    return kept
  },
  write: async (kept) => {
    const sum = kept.file && (await sumOf(kept.file))
    const database = await opened()
    // strict: Chrome otherwise answers before the bytes are on the disk, and a power cut could take them
    const transaction = database.transaction('kept', 'readwrite', { durability: 'strict' })
    transaction.objectStore('kept').put({ ...kept, sum }, 'kept')
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()
  },
}

export const alone: Alone = (work) => navigator.locks.request('vault', work)
