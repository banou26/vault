import { type Status, WORDS } from './here'

type Does = 'sync' | 'sign in' | 'replace' | 'first' | 'other'

/** The line under the list: how the vault stands with FKN, and the one button that does something about it. */
export const lineOf = ({ shared, unsent, last }: Status, now?: 'runs' | 'failed'): { text: string, button?: string, does?: Does } => {
  if (now === 'failed') return { text: 'Not saved', button: 'Try again', does: 'sync' }
  const text = WORDS[last?.state ?? '']!
  switch (last?.state) {
    case 'empty': return { text: '', button: `Sync with ${last.account}`, does: 'replace' }
    case 'other': return { text, button: 'Open it', does: 'other' }
    case 'newer': return { text }
    case 'damaged': return { text, button: 'Replace it', does: 'replace' }
  }
  const failed = last && ['silent', 'busy', 'locked'].includes(last.state)
  if (!shared && !failed) return { text: 'Only on this device', button: 'Sync', does: 'first' }
  if (last?.state === 'signed out') return { text, button: 'Sign in', does: 'sign in' }
  if (last?.state === 'shut') return { text, button: 'Unlock', does: 'sign in' }
  if (!failed && !unsent) return { text: 'Synced' }
  return now === 'runs' ? { text: 'Not synced yet' } : { text: 'Not synced yet', button: 'Try again', does: 'sync' }
}
