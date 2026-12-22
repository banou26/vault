import { sha256 } from '@noble/hashes/sha2.js'

/** The real one takes a quarter of a second, and its own tests have it. */
export const argon2id = (password: Uint8Array, salt: Uint8Array) => sha256(new Uint8Array([...password, ...salt]))
