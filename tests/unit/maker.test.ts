import { expect, test, vi } from 'vitest'

import { newPassword, sixWords, weakness } from '../../src/vault/maker'

test('a new password has every kind of letter, and no letter comes more often than another of its kind', () => {
  const made = Array.from({ length: 4000 }, () => newPassword())
  for (const password of made) expect(password).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[a-zA-Z\d!@#$%^&*]{20}$/)
  const counts = Map.groupBy(made.join(''), (letter) => letter)
  expect([...counts.keys()].sort().join('')).toBe('!#$%&*23456789@ABCDEFGHJKLMNPQRSTUVWXYZ^abcdefghijkmnopqrstuvwxyz')
  for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /\W/]) {
    const sizes = [...counts].filter(([letter]) => kind.test(letter)).map(([, all]) => all.length)
    expect(Math.min(...sizes) / Math.max(...sizes), `${kind}`).toBeGreaterThan(0.75) // about 1,200 of each
  }
})

test('its length and signs can be chosen, and no length is too short to end', () => {
  expect(newPassword(12, false)).toMatch(/^[a-zA-Z2-9]{12}$/)
  expect([4, 1, 0, NaN].map((length) => newPassword(length).length)).toEqual([4, 4, 4, 4])
})

test('six words, each as likely as the others', async () => {
  const [one, other] = [await sixWords(), await sixWords()]
  expect(one).toMatch(/^([a-z-]{3,9} ){5}[a-z-]{3,9}$/)
  expect(one).not.toBe(other)
  // 2 ** 32 is no multiple of 7,776, so the numbers at its end would favour the first words
  const numbers = [2 ** 32 - 1, 0, 1, 2, 7775, 7776, 2 ** 32 - 2561]
  const drawn = vi.spyOn(crypto, 'getRandomValues').mockImplementation((into) => (into as unknown as Uint32Array).fill(numbers.shift()!) as unknown as typeof into)
  expect(await sixWords()).toBe('abacus abdomen abdominal zoom abacus zoom')
  drawn.mockRestore()
})

test('a main password is long and not a common one', async () => {
  expect(await weakness('elevenchars')).toBe('short')
  expect(await weakness('🐴'.repeat(11)), 'one letter for a person is one letter').toBe('short')
  for (const common of ['qwerty123456', 'Password1234', 'ＱＷＥＲＴＹ123456']) expect(await weakness(common), common).toBe('common')
  for (const fine of ['correct horse battery staple', await sixWords()]) expect(await weakness(fine), fine).toBeUndefined()
})
