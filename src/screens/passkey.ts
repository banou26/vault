import type { Passkey } from '../vault/device'
import { type Bytes, random } from '../vault/file'
import type { Host } from './host'

/** The website that a passkey belongs to. The extension names ours, which its permission for all sites allows. */
const SITE = location.protocol.startsWith('http') ? location.hostname : 'vault.fkn.app'
/** Without it Firefox waits for 30 seconds, and Chrome for 20 hours. */
const timeout = 120_000

/**
 * Asks its question and the one for the next time, both with one touch. Throws when there is no answer. Whether somebody cancelled, the passkey is gone or it
 * took too long looks the same in every browser.
 */
const ask = async ({ id, transports, question }: Passkey) => {
  const next = random(32)
  const used = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      timeout,
      rpId: SITE,
      allowCredentials: [{ type: 'public-key', id, transports }],
      // always, also when it is made: without a PIN or a finger a security key gives other answers
      userVerification: 'required',
      extensions: { prf: { eval: { first: question, second: next } } },
    },
  })) as PublicKeyCredential
  const answers = used.getClientExtensionResults().prf?.results as { first: ArrayBuffer, second?: ArrayBuffer } | undefined
  if (!answers?.second) throw new Error('a passkey without answers')
  return { answer: new Uint8Array(answers.first), next: { question: next, answer: new Uint8Array(answers.second) } }
}

/** So that no entry without a use stays in the person's password manager. Not every browser can be told, and nobody waits for it. */
export const forgetPasskey = (id: Bytes) =>
  void PublicKeyCredential.signalUnknownCredential?.({ rpId: SITE, credentialId: id.toBase64({ alphabet: 'base64url', omitPadding: true }) }).catch(() => {})

/** For `keepPasskey` of a device. Nothing when somebody cancelled, and `cannot` when it was made but gives no answer. */
export const makePasskey = async () => {
  const options: PublicKeyCredentialCreationOptions = {
    challenge: random(32),
    timeout,
    rp: { id: SITE, name: 'Vault' },
    user: { id: random(16), name: 'Vault', displayName: 'Vault' },
    // ES256 and RS256: every kind of passkey has one of them, and nobody checks what it signs
    pubKeyCredParams: [-7, -257].map((alg) => ({ type: 'public-key', alg })),
    authenticatorSelection: {
      // the device keeps the id, so a security key does not have to find room for it. But on Android only a stored one gives answers in Chrome (149).
      // Every browser there calls the platform `Linux armv81` or the like, also on a tablet, whose user agent is that of a computer
      residentKey: navigator.platform.startsWith('Linux a') ? 'required' : 'discouraged',
      userVerification: 'required',
    },
    extensions: { prf: {} },
  }
  const made = (await navigator.credentials.create({ publicKey: options }).catch((error) => {
    // somebody said no. Firefox on Android has the second name for it
    if (!['NotAllowedError', 'AbortError'].includes(error.name)) throw error
  })) as PublicKeyCredential | undefined
  if (!made) return undefined
  const transports = (made.response as AuthenticatorAttestationResponse).getTransports() as AuthenticatorTransport[]
  const passkey: Passkey = { id: new Uint8Array(made.rawId), transports, question: random(32) }
  // Safari (27.2) refuses until the page has the focus back, about 0.6 s after its window for a security key has closed
  if (!document.hasFocus()) await new Promise((done) => addEventListener('focus', done, { once: true }))
  // used once before it is kept, whatever it said when it was made: Samsung Pass promises nothing and answers, Edge's own manager the other way round
  const answered = await ask(passkey).catch(() => undefined)
  if (answered) return { ...passkey, answer: answered.answer }
  forgetPasskey(passkey.id)
  return 'cannot'
}

/** Answers whether the vault is open now. */
export const unlockWithPasskey = async (vault: Pick<Host['vault'], 'status' | 'unlockWith'>) => {
  try {
    // read only now, since each use, also in another window, leaves another question
    const { passkey } = await vault.status()
    const { answer, next } = await ask(passkey!)
    await vault.unlockWith(answer, next)
    return true
  } catch {
    return false
  }
}
