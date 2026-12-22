import { expect, test } from 'vitest'

import { code } from '../../src/vault/code'

test('one-time codes as RFC 6238 has them', async () => {
  const secret = (size: number) => 'GEZDGNBVGY3TQOJQ'.repeat(8).slice(0, Math.ceil((size * 8) / 5))
  for (const [algorithm, size, seconds, expected] of [
    ['SHA1', 20, 59, '94287082'],
    ['SHA256', 32, 1111111109, '68084774'],
    ['SHA512', 64, 20000000000, '47863826'],
  ] as const) {
    expect((await code(`otpauth://totp/x?secret=${secret(size)}&digits=8&algorithm=${algorithm}`, seconds)).code).toBe(expected)
  }
  expect(await code('gezd gnbv gy3t qojq gezd gnbv gy3t qojq', 59)).toEqual({ code: '287082', left: 1 })
  expect((await code('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&period=60', 59)).left).toBe(1)
})

test('no code for what is no secret', async () => {
  const address = 'otpauth://totp/x?secret=GEZDGNBV'
  for (const nonsense of ['', 'no secret!', 'otpauth://totp/x', `${address}&algorithm=MD5`, `${address}&digits=`, `${address}&period=x`, address.replace('totp', 'hotp')]) {
    await expect(code(nonsense), nonsense).rejects.toThrow()
  }
})
