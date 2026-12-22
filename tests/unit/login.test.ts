import '../weak'

import { expect, test } from 'vitest'

import { changes, newLineId, toFields, toLogin } from '../../src/vault/login'
import { account, computer } from '../fakes'

test('sites and lines that two devices add at the same time both stay, and an edit leaves alone what it did not touch', async () => {
  const mine = account()
  const [laptop, phone] = [computer().window(), computer().window()]
  await laptop.create('correct horse battery staple')
  await laptop.set('bank', { ...toFields({ name: 'Bank', password: 'first', sites: ['https://bank.example'], lines: [] }), unknown: ['kept'] })
  await laptop.sync(mine.fkn, null)
  await phone.unlockFrom(mine.fkn, 'correct horse battery staple')
  const open = async (device: typeof laptop) => toLogin((await device.list())[0]!.fields)

  const [form, other] = [await open(laptop), await open(phone)]
  const [pin, hotline] = [{ id: newLineId(), name: 'PIN', value: '9876', hidden: true }, { id: newLineId(), name: 'Hotline', value: '0800', hidden: false }]
  await phone.set('bank', changes(other, { ...other, password: 'second', sites: [...other.sites, 'https://login.bank.example'], lines: [hotline] }))
  await phone.sync(mine.fkn)
  await laptop.sync(mine.fkn)
  await laptop.set('bank', changes(form, { ...form, username: 'me', sites: ['https://my.bank.example'], lines: [pin] })) // the form was open all the time
  const { lines, sites, ...others } = await open(laptop)
  expect(others).toEqual({ name: 'Bank', username: 'me', password: 'second', unknown: ['kept'] })
  expect(sites).toEqual(['https://login.bank.example', 'https://my.bank.example'])
  expect(lines).toHaveLength(2)
  expect(lines).toEqual(expect.arrayContaining([pin, hotline]))
})
