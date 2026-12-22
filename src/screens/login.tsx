import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import { code } from '../vault/code'
import type { Line } from '../vault/login'
import type { Vault } from '../vault/vault'
import { useFill } from './fill'
import { dayOf, type Item, useHere } from './here'
import { Coloured, Copy, Either, Icon, Refusal, Screen, useWork } from './parts'
import { back } from './place'

/** `shows` is how it reads where that is not what Copy takes. What is `hidden` shows only when somebody asks. */
const Value = ({ label, text, shows = text, hidden = false, isCode = false, more }: {
  label: string
  text: string
  shows?: string
  hidden?: boolean
  isCode?: boolean
  more?: ComponentChildren
}) => {
  const [isOpen, setOpen] = useState(false)
  return (
    <div class="value">
      <div>
        <span class="label">{label}</span>
        {!hidden && <span class={isCode ? 'secret' : ''}>{shows}</span>}
        {hidden && <span class="secret">{isOpen ? <Coloured text={text} /> : <span aria-hidden="true">••••••••••••</span>}</span>}
      </div>
      {hidden && (
        <button type="button" class="quiet" onClick={() => setOpen(!isOpen)}><Either words={['Show', 'Hide']} other={isOpen} /><span class="unseen"> {label}</span></button>
      )}
      {more}
      <Copy text={text} of={label} />
    </div>
  )
}

const Code = ({ secret }: { secret: string }) => {
  const [now, setNow] = useState<Awaited<ReturnType<typeof code>> | 'none'>()
  useEffect(() => {
    const tick = () => code(secret).then(setNow, () => setNow('none'))
    tick()
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [secret])
  // another program may have had something else there
  if (now === 'none') return <Value label="Code" text={secret} hidden />
  const half = (now?.code.length ?? 0) / 2
  const shows = now ? `${now.code.slice(0, half)} ${now.code.slice(half)}` : ' '
  return <Value label="Code" text={now?.code ?? ''} shows={shows} isCode more={<span class="left">{now && `${now.left} s`}</span>} />
}

const shortOf = (address: string) => address.replace(/^https:\/\//, '').replace(/^([^/]+)\/$/, '$1')

const LABELS: Record<string, string> = { name: 'Name', username: 'Username', password: 'Password', code: 'Code', notes: 'Note' }

const Before = ({ field, value, at }: Awaited<ReturnType<Vault['earlier']>>[number]) => {
  const line = field.startsWith('line ') && (value as Line)
  // what came from a file has a small number for its time
  const label = [line ? line.name : LABELS[field], at > 1e12 && dayOf(at)].filter(Boolean).join(', ')
  return line ? <Value label={label} text={line.value} hidden={line.hidden} /> : <Value label={label} text={value as string} hidden={['password', 'code'].includes(field)} />
}

export const Login = ({ item }: { item: Item }) => {
  const { host: { vault }, refresh, go } = useHere()
  const { fits, fill } = useFill()
  const { said, run } = useWork()
  const [earlier, setEarlier] = useState<Awaited<ReturnType<Vault['earlier']>>>([])
  const { id, name, login, fields } = item
  useEffect(() => {
    vault.earlier(id).then((all) => setEarlier(all.filter(({ field }) => field in LABELS || field.startsWith('line '))), () => {})
  }, [item])

  const remove = async () => {
    await vault.remove(id)
    await refresh()
    back()
  }

  return (
    <Screen
      title={name}
      back={back}
      beside={<button type="button" class="quiet" onClick={() => go(`edit/${id}`)}>Edit</button>}
      foot={fits(login) && (
        <button type="button" class="main" onClick={() => run(async () => ((await fill(id, login, fields)) ? undefined : 'Not filled'))}>Fill</button>
      )}
    >
      <div class="values">
        {login.username && <Value label="Username" text={login.username} />}
        {login.password && <Value label="Password" text={login.password} hidden />}
        {login.code && <Code secret={login.code} />}
        {login.sites.map((site) => (
          <Value
            key={site}
            label="Website"
            text={site}
            shows={shortOf(site)}
            // any other kind of address could run something
            more={/^https?:\/\//.test(site) && <a class="quiet" href={site} target="_blank" rel="noreferrer">Open</a>}
          />
        ))}
        {login.notes && <Value label="Note" text={login.notes} />}
        {login.lines.map(({ id, name, value, hidden }) => <Value key={id} label={name} text={value} hidden={hidden} />)}
      </div>
      {earlier.length > 0 && (
        <details>
          <summary>Earlier<span>{earlier.length}</span><Icon of="next" /></summary>
          <div class="values">{earlier.map((before) => <Before key={`${before.field} ${before.at}`} {...before} />)}</div>
        </details>
      )}
      <Refusal>{said}</Refusal>
      <button type="button" class="quiet delete" onClick={() => run(remove)}>Delete</button>
    </Screen>
  )
}
