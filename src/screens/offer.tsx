import { toLogin } from '../vault/login'
import { hostOf } from '../vault/tidy'
import { useHere } from './here'
import { Refusal, Title, useWork } from './parts'

/** Somebody signed in with what the vault does not have. `done` goes on to the list, for a popup that does not close. */
export const Offer = ({ done }: { done: () => void }) => {
  const { host, items, refresh } = useHere()
  const { busy, said, run } = useWork()
  const page = host.page!
  const { id, fields } = page.offer!
  const item = items.find((item) => item.id === id)
  const all = item ? fields : { name: hostOf(page.origin), [`site ${page.origin}`]: true, ...fields }
  const { name, username } = toLogin({ ...item?.fields, ...all })

  const answer = async (never: boolean) => {
    await page.decline(never)
    done()
    window.close()
  }
  const save = async () => {
    await host.vault.set(id, all)
    await refresh()
    await answer(false)
  }
  return (
    <main class="offer">
      <Title text={item ? 'Update the password?' : 'Save this login?'} />
      <div class="row"><b>{name}</b><span>{username}</span></div>
      <button type="button" class="main" aria-disabled={busy} onClick={() => run(save)}>{item ? 'Update' : 'Save'}</button>
      <button type="button" onClick={() => run(() => answer(false))}>Not now</button>
      {!item && <button type="button" onClick={() => run(() => answer(true))}>Never here</button>}
      <Refusal>{said}</Refusal>
    </main>
  )
}
