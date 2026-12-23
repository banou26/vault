import { useEffect, useState } from 'preact/hooks'

import { type Bytes, read } from '../vault/file'
import { sixWords, weakness } from '../vault/maker'
import { FILE_WORDS, type Status, useHere, whyOf, WORDS, wordsFor } from './here'
import { Ask, Choose, Field, Form, Front, Refusal, Screen, Text, useWork } from './parts'
import { forgetPasskey, unlockWithPasskey } from './passkey'
import { back } from './place'

/** Chrome's store wants this said in the extension itself, with a yes to it, before it handles anything. */
export const Agree = ({ agree }: { agree: () => void }) => (
  <Front>
    <p>Vault looks for login fields on the pages you visit, to fill them in and to offer to save what you type.</p>
    <p>Your logins stay in a locked file on this device, and in your FKN account when you sync.</p>
    <button type="button" class="main" onClick={agree}>Agree</button>
    <a class="quiet" href="https://vault.fkn.app/privacy/" target="_blank" rel="noreferrer">Privacy</a>
  </Front>
)

export const Start = () => {
  const { go } = useHere()
  return (
    <Front>
      <button type="button" class="main" onClick={() => go('create')}>Create a vault</button>
      <button type="button" onClick={() => go('open')}>Open my vault</button>
    </Front>
  )
}

/** Asks for a new main password. */
export const NewPassword = ({ button, save }: { button: string, save: (password: string) => Promise<unknown> }) => {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [made, setMade] = useState(false)
  const suggest = async () => {
    setPassword(await sixWords())
    setMade(true)
  }
  const field = {
    label: 'Main password',
    beside: <button type="button" class="quiet" onClick={suggest}>Suggest</button>,
    value: password,
    set: setPassword,
  }
  return (
    <Form
      button={button}
      send={async () => {
        const weak = await weakness(password)
        if (weak) return weak === 'short' ? 'At least 12 characters' : 'Too common'
        if (again !== password) return 'Not the same'
        await save(password)
      }}
    >
      {/* the six words have to be read, to be written down */}
      {made ? <Text {...field} secret /> : <Field {...field} type="password" autocomplete="new-password" keyboard />}
      <Field label="Again" type="password" autocomplete="new-password" value={again} set={setAgain} />
      <p>Nobody can reset it.</p>
    </Form>
  )
}

export const Create = () => {
  const { host, refresh, go } = useHere()
  return (
    <Screen title="Create a vault" back={back}>
      <NewPassword
        button="Create"
        save={async (password) => {
          await host.vault.create(password)
          await refresh()
          go(host.steps ? 'ready' : 'sync', true)
        }}
      />
    </Screen>
  )
}

export const Open = () => {
  const { host, refresh, go } = useHere()
  const { vault } = host
  const [from, setFrom] = useState<'FKN' | Bytes>()
  const [password, setPassword] = useState('')
  const { busy, said, run } = useWork(FILE_WORDS)

  const signIn = async () => {
    if (!(await host.signIn())) return
    // a device without a vault takes nothing in by itself, and says `locked` when there is one
    const { state } = await vault.sync()
    if (state !== 'locked') return WORDS[state]
    setFrom('FKN')
  }

  if (!from) return (
    <Screen title="Open my vault" back={back}>
      <div class="stack">
        <button type="button" class="main" aria-disabled={busy} onClick={() => run(signIn)}>Sign in to FKN</button>
        <Choose
          button="Open a backup"
          take={(file) =>
            run(async () => {
              read(file)
              setFrom(file)
            })}
        />
        <Refusal>{said}</Refusal>
      </div>
    </Screen>
  )
  return (
    <Screen title="Open my vault" back={() => setFrom(undefined)}>
      <Form
        button="Open"
        words={from === 'FKN' ? WORDS : FILE_WORDS}
        send={async () => {
          await (from === 'FKN' ? vault.unlockFrom(password) : vault.startFrom(from, password))
          await refresh()
          go(host.steps ? 'ready' : '', true)
        }}
      >
        <Field label="Main password" type="password" autocomplete="current-password" value={password} set={setPassword} keyboard />
      </Form>
    </Screen>
  )
}

const lossOf = ({ shared, unsent, last }: Status) => {
  const state = last?.state ?? 'silent'
  if (!shared || ['empty', 'other', 'damaged'].includes(state)) return 'The vault is only on this device. It will be gone.'
  // the copy at FKN may be gone by now, with the account or for another vault
  if (['signed out', 'shut', 'silent'].includes(state)) return `${WORDS[state]}. This may be the only copy.`
  return unsent ? 'The last changes are only on this device. They will be gone.' : 'The vault stays at FKN.'
}

/** Sends what waits here first, so that it says what is really lost. `next` is the place to go on from. */
export const Remove = ({ text, next = '', close }: { text?: string, next?: string, close: () => void }) => {
  const { host: { vault }, status, refresh, go } = useHere()
  const [isKnown, setKnown] = useState(!status.shared)
  useEffect(() => {
    if (!isKnown) vault.sync().then(refresh).catch(() => {}).finally(() => setKnown(true))
  }, [])
  const forget = async () => {
    await vault.forget()
    if (status.passkey) forgetPasskey(status.passkey.id)
    await refresh()
    go(next, true)
  }
  return <Ask text={text ?? (isKnown ? lossOf(status) : 'Not synced yet')} button="Remove" isReady={isKnown} act={forget} close={close} />
}

export const Unlock = () => {
  const { host: { vault, openTab, signIn }, status, refresh, go } = useHere()
  const work = useWork()
  const [password, setPassword] = useState('')
  /** FKN may know a newer main password, and answers only after a sign-in. */
  const [isAway, setAway] = useState(false)
  const [removes, setRemoves] = useState(false)

  const goOn = async () => {
    await refresh()
    // the list does it by itself, but the person may be at a login
    if (status.shared) vault.sync().then(refresh, () => {})
  }

  /** It may be a new one that this device has not heard of. */
  const askFkn = async () => {
    try {
      await vault.unlockFrom(password)
      await refresh()
    } catch (error) {
      const why = whyOf(error)
      setAway(why === 'signed out' || why === 'shut')
      const known = wordsFor(error)
      return why === 'password' ? known : [WORDS.password, known].filter(Boolean).join('. ')
    }
  }
  const unlock = async () => {
    try {
      await vault.unlock(password)
    } catch (error) {
      if (whyOf(error) !== 'password' || !status.shared) return wordsFor(error, FILE_WORDS) ?? 'Try again'
      // it can answer at once, and still speaks after the word below
      setTimeout(async () => work.say(await askFkn()))
      return WORDS.password
    }
    await goOn()
  }
  const connect = async () => {
    if (await signIn()) return askFkn()
  }
  const askPasskey = async () => {
    if (await unlockWithPasskey(vault)) await goOn()
  }

  return (
    <Front>
      <Form button="Unlock" work={work} send={unlock}>
        <Field label="Main password" type="password" autocomplete="current-password" value={password} set={setPassword} keyboard />
      </Form>
      {isAway && <button type="button" aria-disabled={work.busy} onClick={() => work.run(connect)}>Sign in to FKN</button>}
      {status.passkey && <button type="button" onClick={() => (openTab ? go('passkey') : askPasskey())}>Use a passkey</button>}
      <button type="button" class="quiet" onClick={() => setRemoves(true)}>Remove from this device</button>
      {removes && <Remove close={() => setRemoves(false)} />}
    </Front>
  )
}

/** The disk gave back something else than was written. */
export const Damaged = () => {
  const [removes, setRemoves] = useState(false)
  return (
    <Front>
      <p>This device's copy is damaged</p>
      <button type="button" class="main" onClick={() => setRemoves(true)}>Remove from this device</button>
      {removes && <Remove text="This cannot be undone." next="open" close={() => setRemoves(false)} />}
    </Front>
  )
}
