import { type Status, WORDS } from './here'

type Line = { text: string, button?: string, does?: 'sync' | 'sign in' | 'replace' | 'first' | 'other' }

/** The line under the list: how the vault stands with FKN, and the one button that does something about it. `erases` is what the host says. */
export const lineOf = ({ shared, unsent, last }: Status, runs = false, erases = false): Line => {
  const text = WORDS[last?.state ?? '']!
  switch (last?.state) {
    case 'empty': return { text: '', button: `Sync with ${last.account}`, does: 'replace' }
    case 'other': return { text, button: 'Open it', does: 'other' }
    case 'newer': return { text }
    case 'damaged': return { text, button: 'Replace it', does: 'replace' }
  }
  const failed = last && ['silent', 'busy', 'locked'].includes(last.state)
  if (!shared && !failed) return { text: erases ? 'The vault is gone after a week without a visit' : 'Only on this device', button: 'Sync', does: 'first' }
  if (last?.state === 'signed out') return { text, button: 'Sign in', does: 'sign in' }
  if (last?.state === 'shut') return { text, button: 'Unlock', does: 'sign in' }
  if (!failed && !unsent) return { text: 'Synced' }
  return runs ? { text: 'Not synced yet' } : { text: 'Not synced yet', button: 'Try again', does: 'sync' }
}
