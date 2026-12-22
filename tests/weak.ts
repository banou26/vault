import { createHash } from 'node:crypto'

import { vi } from 'vitest'

// tests that open thousands of files cannot wait for the real password step, which tests/unit/format.test.ts has
vi.mock('@noble/hashes/argon2.js', () => ({
  argon2id: vi.fn((password: Uint8Array, salt: Uint8Array) => createHash('sha256').update(password).update(salt).digest()),
}))
