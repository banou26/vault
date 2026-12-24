# Vault

A password manager that keeps one locked file on each of your devices. Your main password opens it, or a passkey on a device where you switched that on,
and nothing else does.

- An extension for Chrome, Edge and Firefox, and the same vault as a website.
- It works with no network and with no account.
- With an [FKN](https://fkn.app) account, the locked file travels between your devices. FKN cannot open it.

**It is being built. There is nothing to install yet.**

## Work on it

Node 26 and npm.

```sh
npm ci
npm run dev      # the website, on http://localhost:4568
npm run build    # build/site, build/chrome (Edge too) and build/firefox
npm test         # what takes seconds

npm run test:browser -- --project=firefox tests/browser/site    # some of the tests in browsers
```

GitHub runs [all of them](./.github/workflows/check.yml) for a pull request, side by side, so run only what your change can reach. One is not among
them, since it needs a copy of FKN on your computer: [two devices with one account](./tests/signed-in/signed-in.spec.ts).

With `FIREFOX=<the program>` the extension is checked in that Firefox, as GitHub does it, and else in the one that comes with Playwright.
`npm run test:browser -- --project=look` leaves a picture of every screen in `test-results/pictures`.

To try the extension, run `npm run build`. In Chrome, open `chrome://extensions`, turn on Developer mode and load `build/chrome`. In Firefox, open
`about:debugging#/runtime/this-firefox` and load `build/firefox/manifest.json`.

[The vault file](./docs/format.md) is described for other programs.

Nothing here is published by a push. [One command](./docs/release.md) releases a version.

## License

[MIT](./LICENSE). Two lists come from others:

- [`words.txt`](./src/vault/words.txt) is [EFF's large word list](https://www.eff.org/dice) by the Electronic Frontier Foundation, without its dice
  numbers, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [`common.txt`](./src/vault/common.txt) is made from [Pwdb-Public](https://github.com/ignis-sec/Pwdb-Public), MIT, Copyright (c) 2020 Ata Hakçıl.
