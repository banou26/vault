// Loaded into the command before it runs: sends all that it asks to the stand-ins, and lets none of its waits last

import { syncBuiltinESMExports } from 'node:module'
import timers from 'node:timers/promises'

const { fetch } = globalThis
globalThis.fetch = (url, options) => fetch(`${process.env.STAND_INS}/${url}`, options)

timers.setTimeout = async () => {}
syncBuiltinESMExports()
