# What the stores ask

For the first version, which Chrome and Edge take only by hand. Mozilla gets the same texts from [`scripts/release.mjs`](../scripts/release.mjs).

| Field | Answer |
| --- | --- |
| Name | FKN Vault, which comes from the package |
| Publisher | Horion Corporation, admin@horionsoftware.com |
| Description | [description.txt](./description.txt) |
| Test instructions, notes for certification | [notes.txt](./notes.txt). Where there is room for little, only the part "To try it" |
| Language | English |
| Category | Chrome: Privacy & Security. Edge: Productivity |
| Website | https://vault.fkn.app |
| Support | https://github.com/horionsoftware/vault/issues |
| Privacy policy | https://vault.fkn.app/privacy/ |
| Remote code | No |
| Mature content | No |
| Who can see it, and where | Everybody, in all regions, for free |
| Search terms (Edge) | password manager, passwords, logins, one-time codes |

## Single purpose

Vault keeps a person's logins in a locked file and fills them in.

## Permissions

- **`storage`**: Keeps the settings. While the vault is open, its key is in the session storage, which is only in memory.
- **`unlimitedStorage`**: Keeps the browser from clearing the locked file when the disk is nearly full.
- **`alarms`**: Locks the vault after the time that the person chose, forgets a sign-in after five minutes when nobody saved it, and tries again to
  sync what was not sent.
- **`idle`**: Locks the vault when the computer is locked.
- **`scripting`**: Looks which login fields the page has, and fills a login into them when the person presses it.
- **`publicSuffix`**: Tells which addresses belong to the same site, so that a login is offered only there.
- **`identity`**: Opens https://vault.fkn.app/carry/ without showing a window. FKN answers only websites, so this page carries the locked file there
  when the person uses Sync.
- **`tabHide`**: Does the same as `identity` in a browser that has no such window, in a hidden tab.
- **`privacy`**, asked for later: Turns off the browser's own password saving when the person presses that in the setup.
- **`*://*/*`**, all sites: People have logins on any site. Vault looks for login fields in every page, shows its icon in them, fills them in on a
  press and offers to save what was typed.

## Data

Tick these three, and nothing else:

- **Personally identifiable information**: usernames, and the names and addresses that an import can bring.
- **Financial and payment information**: the cards that an import can bring.
- **Authentication information**: passwords and one-time codes.

Also tick the three sentences below them:

- The data is not sold or given to others, outside of the approved use cases.
- It is used for nothing but the single purpose.
- It is not used to judge whether somebody can pay, nor for lending.

It has to be declared although it is locked before it leaves the device, and also what never leaves it:
[Chrome's questions 3 and 4](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq). For Mozilla the manifest says it.

## Pictures

This makes all of them in `build/pictures`, on made-up logins:

```sh
npx playwright test --project=look -g popup && node scripts/pictures.mjs
```

| Picture | Size | For |
| --- | --- | --- |
| `icon.png`, with an empty margin | 128 x 128 | Chrome |
| `logo.png` | 300 x 300 | Edge |
| `list.png`, the logins of a site | 1280 x 800 | Chrome (one to five of them), Edge (up to six), Mozilla (if wanted) |
| `offer.png`, "Save this login?" | 1280 x 800 | the same |
| `login.png`, a login with its one-time code | 1280 x 800 | the same |
| `new.png`, a new login with a made password | 1280 x 800 | the same |

The two tiles (440 x 280 and 1400 x 560) can stay away.
