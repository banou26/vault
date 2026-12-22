# Vault

A password manager that keeps one locked file on each of your devices. Your main password opens it, and nothing else does.

- An extension for Chrome, Edge and Firefox, and the same vault as a website.
- It works with no network and with no account.
- With an [FKN](https://fkn.app) account, the locked file travels between your devices. FKN cannot open it.

**It is being built. There is nothing to install yet.**

## Work on it

Node 24 and npm.

```sh
npm ci
npm run dev      # the website, on http://localhost:4568
npm run build    # build/site, build/chrome (Edge too) and build/firefox
npm run gate     # every check, what GitHub runs
```

To try the extension, run `npm run build`. In Chrome, open `chrome://extensions`, turn on Developer mode and load `build/chrome`. In Firefox, open
`about:debugging#/runtime/this-firefox` and load `build/firefox/manifest.json`.

[The vault file](./docs/format.md) is described for other programs.

Nothing here is published by a push.

## License

[MIT](./LICENSE)
