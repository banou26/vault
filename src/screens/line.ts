import type { Status } from './here'

type Does = 'sync' | 'sign in' | 'replace' | 'first' | 'other'

/** The line under the list: how the vault stands with FKN, and the one button that does something about it. */
export const lineOf = ({ shared, unsent, last }: Status, now?: 'runs' | 'failed'): { text: string, button?: string, does?: Does } => {
  if (now === 'failed') return { text: 'Not saved', button: 'Try again', does: 'sync' }
  switch (last?.state) {
    case 'empty': return { text: '', button: `Sync with ${last.account}`, does: 'replace' }
    case 'other': return { text: 'Another vault in this account', button: 'Open it', does: 'other' }
    case 'newer': return { text: 'Update Vault to sync' }
    case 'damaged': return { text: 'The copy at FKN does not open', button: 'Replace it', does: 'replace' }
  }
  const failed = last && ['silent', 'busy', 'locked'].includes(last.state)
  if (!shared && !failed) return { text: 'Only on this device', button: 'Sync', does: 'first' }
  if (last?.state === 'signed out') return { text: 'Signed out of FKN', button: 'Sign in', does: 'sign in' }
  if (last?.state === 'shut') return { text: 'FKN is locked', button: 'Unlock', does: 'sign in' }
  if (!failed && !unsent) return { text: 'Synced' }
  return now === 'runs' ? { text: 'Not synced yet' } : { text: 'Not synced yet', button: 'Try again', does: 'sync' }
}
