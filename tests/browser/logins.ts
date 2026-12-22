import type { Fields } from '../../src/vault/items'

const login = (name: string, username: string, password: string, host: string, more: Fields = {}): Fields =>
  ({ name, username, password, [`site https://${host}`]: true, ...more })

/** Made up, all of them. */
export const LOGINS: Record<string, Fields> = {
  bank: login('Bank', '40291177', 'wide-Harbor-41!', 'bank.example', {
    code: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    notes: 'Hotline 0800 555 0100\nMonday to Friday',
    'line 1': { name: 'PIN', value: '9317', hidden: true },
  }),
  cinema: login('Cinema', 'ada', 'Rk3wPz8uTnv5Yb2c', 'cinema.example'),
  dentist: login('Dentist', 'ada.byron', 'hG5!vMn2pXq8', 'dentist.example'),
  electricity: login('Electricity', 'ada@mail.example', '7tRq-Lw4e-Zp9x', 'power.example'),
  forum: login('Garden forum', 'fern_and_moss', 'uV6kTe9sWb3y', 'garden.example'),
  library: login('Library', '100 482 771', 'Jd4mXc7rHq2f', 'library.example'),
  mail: login('Mail', 'ada@mail.example', 'pN8#cLk5wQz3Vt', 'mail.example'),
  music: login('Music', 'ada', 'B2yGfe6nMx9a', 'music.example'),
  phone: login('Phone', '+44 7700 900123', 'xW3qZr8tKp5d', 'phone.example'),
  shop: login('Shop', 'ada', 't7kQ2xRm9VbL!', 'shop.example', { code: 'GEZDGNBVGY3TQOJQ' }),
  work: login('Shop, work', 'ada@work.example', 'Yc5v^Nh8sTg4', 'shop.example'),
  seller: login('Shop seller', 'ada@work.example', 'e9LrUj3bPw7k', 'sell.shop.example'),
  trains: login('Trains', 'ada@mail.example', 'R4vn-pTq8zWc_Ym3hKd6', 'trains.example'),
  wifi: { name: 'Wi-Fi', notes: 'Network: attic\nPassword: seven small lamps' },
}
