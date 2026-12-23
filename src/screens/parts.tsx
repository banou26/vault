import type { ComponentChildren } from 'preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'

import type { Bytes } from '../vault/file'
import { WORDS, wordsFor } from './here'

const ICONS = {
  back: <path d="M12 4 6 10l6 6" />,
  next: <path d="m8 4 6 6-6 6" />,
  plus: <path d="M10 4v12M4 10h12" />,
  settings: (
    <>
      <circle cx="10" cy="10" r="7.5" stroke-width="1.6" stroke-dasharray="2.62 3.27" stroke-linecap="butt" />
      <circle cx="10" cy="10" r="6" />
      <circle cx="10" cy="10" r="2.25" />
    </>
  ),
}

export const Icon = ({ of }: { of: keyof typeof ICONS }) => <svg viewBox="0 0 20 20" aria-hidden="true">{ICONS[of]}</svg>

/** The title gets the keyboard when no field took it, so that a screen reader says where the person is and Tab goes on from there. */
export const Title = ({ text }: { text: string }) => {
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (document.activeElement === document.body) title.current!.focus()
  }, [])
  return <h1 ref={title} tabIndex={-1}>{text}</h1>
}

/** Every screen has its bar at one height, with `beside` at its end. What went wrong is `said` below what scrolls, over the `foot`. */
export const Screen = ({ title, back, cancel, beside, said, foot, children }: {
  title: string
  back?: () => void
  cancel?: () => void
  beside?: ComponentChildren
  said?: string
  foot?: ComponentChildren
  children: ComponentChildren
}) => (
  <>
    <header>
      {back && <button type="button" class="icon" aria-label="Back" onClick={() => back()}><Icon of="back" /></button>}
      {cancel && <button type="button" class="quiet" onClick={cancel}>Cancel</button>}
      <Title text={title} />
      {beside}
    </header>
    <main>{children}</main>
    {(said || foot) && <footer>{said && <p class="refusal" role="alert">{said}</p>}{foot}</footer>}
  </>
)

/** The screens before the vault is open. */
export const Front = ({ children }: { children: ComponentChildren }) => <main class="front"><Title text="Vault" />{children}</main>

/** The keyboard goes there as soon as it shows. Not later, in a plain effect, when somebody may already type into another field. */
export const useKeyboard = <T extends HTMLElement>(wanted = true) => {
  const field = useRef<T>(null)
  useLayoutEffect(() => {
    if (wanted) field.current?.focus()
  }, [])
  return field
}

/**
 * One piece of work at a time. It answers what went wrong, or throws, and `said` has the words for it. `run` answers them, too, and begins at once:
 * a browser grants a permission only right after a press.
 */
export const useWork = (words = WORDS) => {
  const [busy, setBusy] = useState(false)
  const [said, say] = useState<string>()
  const run = async (work: () => Promise<string | void>) => {
    if (busy) return
    setBusy(true)
    say(undefined)
    const wrong = await work().catch((error) => wordsFor(error, words) ?? 'Not saved')
    say(wrong || undefined)
    setBusy(false)
    return wrong
  }
  return { busy, said, say, run }
}

/** Keeps its place while it is empty, so that nothing moves when it speaks. */
export const Refusal = ({ children }: { children?: string }) => <p class="refusal" role="alert">{children}</p>

export const Form = ({ button, words, work, send, children }: {
  button: string
  words?: typeof WORDS
  /** Its own, unless something beside the form speaks in the same place. */
  work?: ReturnType<typeof useWork>
  send: () => Promise<string | void>
  children: ComponentChildren
}) => {
  const own = useWork(words)
  const { busy, said, say, run } = work ?? own
  const forget = () => say(undefined)
  return (
    <form
      autocomplete="off"
      onInput={forget}
      onClick={forget}
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const wrong = await run(async () => {
          // on the website the password step holds up the page, and the button has to look pressed before that
          await new Promise((done) => setTimeout(done, 20))
          return send()
        })
        // what was wrong is typed over. Not after a later word, when somebody already types
        if (wrong) form.querySelector<HTMLInputElement>('input, textarea')?.select()
      }}
    >
      {children}
      <button class="main" aria-disabled={busy}>{button}</button>
      <Refusal>{said}</Refusal>
    </form>
  )
}

type Labelled = { label: string, beside?: ComponentChildren, value: string, set: (value: string) => void, keyboard?: boolean }

export const Field = ({ label, beside, value, set, keyboard = false, type = 'text', ...others }: Labelled & {
  type?: 'text' | 'password'
  autocomplete?: 'current-password' | 'new-password'
  inputmode?: 'url'
  autocapitalize?: 'off'
}) => {
  const id = useId()
  const field = useKeyboard<HTMLInputElement>(keyboard)
  return (
    <div>
      <div class="label"><label for={id}>{label}</label>{beside}</div>
      <input {...others} type={type as 'text'} id={id} ref={field} value={value} onInput={({ currentTarget }) => set(currentTarget.value)} />
    </div>
  )
}

/** Digits and signs apart from letters, so that nobody takes a 0 for an O. */
export const Coloured = ({ text }: { text: string }) => (
  <>{text.split(/(\d+|[^\p{L}\p{M}\d\s]+)/u).map((part, at) => (at % 2 ? <i class={/\d/.test(part) ? 'digit' : 'sign'}>{part}</i> : part))}</>
)

/**
 * A field as high as its text, for what is longer than a line. The text stands behind it once more: there it gets its height, and as a `secret` its
 * colours. Only a note has line breaks.
 */
export const Text = ({ label, beside, value, set, keyboard = false, secret = false }: Labelled & { secret?: boolean }) => {
  const id = useId()
  const field = useKeyboard<HTMLTextAreaElement>(keyboard)
  return (
    <div>
      <div class="label"><label for={id}>{label}</label>{beside}</div>
      <div class={secret ? 'text secret' : 'text'}>
        {/* the end keeps the last line open, also when it is empty */}
        <div aria-hidden="true">{secret ? <Coloured text={value} /> : value}{'\u200b'}</div>
        <textarea
          id={id}
          ref={field}
          rows={1}
          // Firefox 159 goes by this and not by the form when it writes what stands in a field to the disk, to go on with it after a restart
          autocomplete="off"
          autocapitalize={secret ? 'off' : undefined}
          autocorrect={secret ? 'off' : undefined}
          value={value}
          onKeyDown={(event) => {
            if (!secret || event.key !== 'Enter' || event.isComposing) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }}
          onInput={({ currentTarget }) => {
            if (secret) currentTarget.value = currentTarget.value.replace(/[\r\n]/g, '')
            set(currentTarget.value)
          }}
        />
      </div>
    </div>
  )
}

/** Shows the first or the second of two words, and has room for both. */
export const Either = ({ words: [first, second], other }: { words: [string, string], other: boolean }) => (
  <span class="either"><span class={other ? 'away' : ''}>{first}</span><span class={other ? '' : 'away'}>{second}</span></span>
)

/** `of` is what it copies, for those who only hear the button. */
export const Copy = ({ text, of }: { text: string, of: string }) => {
  const [said, say] = useState<'Copied' | 'Not copied'>()
  useEffect(() => {
    const timer = said && setTimeout(say, 1500)
    return () => clearTimeout(timer)
  }, [said])
  const copy = () => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Not copied'))
  return (
    <button type="button" class="quiet" aria-live="polite" onClick={copy}>
      {said === 'Not copied' ? said : <Either words={['Copy', 'Copied']} other={!!said} />}<span class="unseen"> {of}</span>
    </button>
  )
}

/** One sentence before what cannot be taken back. The keyboard is on the way out. */
export const Ask = ({ text, button, isReady = true, act, close }: {
  text: string
  button: string
  isReady?: boolean
  act: () => Promise<unknown>
  close: () => void
}) => {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const { busy, said, run } = useWork()
  useLayoutEffect(() => dialog.current!.showModal(), [])
  return (
    <dialog ref={dialog} aria-labelledby={id} onClose={close}>
      <p id={id} class={said && 'refusal'} aria-live="polite">{said ?? text}</p>
      <div class="two">
        <button type="button" autofocus onClick={() => dialog.current!.close()}>Cancel</button>
        <button
          type="button"
          class="main"
          aria-disabled={busy || !isReady}
          onClick={() =>
            isReady && run(async () => {
              await act()
              dialog.current?.close()
            })}
        >
          {button}
        </button>
      </div>
    </dialog>
  )
}

/** A button that opens a file. */
export const Choose = ({ button, take }: { button: string, take: (file: Bytes) => void }) => (
  <label class="button">
    {button}
    <input
      type="file"
      class="unseen"
      onChange={async ({ currentTarget }) => {
        const file = currentTarget.files?.[0]
        // one that cannot be read is refused as an empty one is
        if (file) take(await file.bytes().catch(() => new Uint8Array()))
        currentTarget.value = '' // the same file can be chosen again
      }}
    />
  </label>
)

export const download = (name: string, content: BlobPart) => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content]))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
