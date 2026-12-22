import { encode, nameOf } from './file'

/** Without the letters that look alike. */
const KINDS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*']

/** None is more likely than another: a number past the last whole round is drawn again. */
const pick = (from: ArrayLike<string>): string => {
  const number = crypto.getRandomValues(new Uint32Array(1))[0]!
  return number < 2 ** 32 - (2 ** 32 % from.length) ? from[number % from.length]! : pick(from)
}

/** Has a letter of each kind, and every password that does is as likely as any other. */
export const newPassword = (length = 20, signs = true): string => {
  const kinds = signs ? KINDS : KINDS.slice(0, 3)
  // the length of an emptied field is NaN, which is not above anything
  const made = Array.from({ length: length > kinds.length ? length : kinds.length }, () => pick(kinds.join('')))
  return kinds.every((kind) => made.some((letter) => kind.includes(letter))) ? made.join('') : newPassword(length, signs)
}

/** The first line of a list says where it comes from. */
const linesOf = (list: string) => list.trim().split('\n').slice(1)

/** For a main password: six words out of 7,776. */
export const sixWords = async () => {
  const words = linesOf((await import('./words.txt?raw')).default)
  return Array.from({ length: 6 }, () => pick(words)).join(' ')
}

/** Why a main password will not do: under 12 letters, or one of the 2,000 most common ones that are long enough. */
export const weakness = async (password: string): Promise<'short' | 'common' | undefined> => {
  const typed = password.normalize('NFKC').toLowerCase()
  if ([...typed].length < 12) return 'short'
  const common = linesOf((await import('./common.txt?raw')).default)
  return common.includes((await nameOf(encode(typed))).slice(0, 8)) ? 'common' : undefined
}
