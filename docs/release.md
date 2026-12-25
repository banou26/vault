# Releasing a version

One command on the owner's computer releases a version, on the day the owner says so. A push publishes nothing, and GitHub has no key.

## Each release

In a checkout of the newest `main`, with `git`, `npm`, `zip`, `unzip` and GitHub's `gh`, signed in. On NixOS
`nix shell nixpkgs#zip nixpkgs#unzip nixpkgs#age-plugin-yubikey nixpkgs#wl-clipboard` brings what may be missing, also for the keys below.

```sh
node scripts/release.mjs 0.1.0 --try
```

builds and checks everything, and says what would go where. This publishes it, with [the keys](#the-keys) from its standard input:

```sh
<the keys> | node scripts/release.mjs 0.1.0
```

1. It stops unless everything is committed and pushed, and GitHub's check of it is green.
2. It makes the commit `release 0.1.0`, builds from the archive that Mozilla gets, and looks through the packages.
3. It pushes the commit with the tag `v0.1.0`, and waits until GitHub has checked it.
4. It hands everything over, and then publishes: the website, Chrome, and at the end Firefox.
5. It says what is where now, and which file has to go to which page **by hand**: to Edge each time, and to any place without a key.

**Edge:** open Vault in its dashboard, change the package and press **Publish**. That works too while it still looks at the version before.

**A new format of the vault file** takes two releases. The first only reads it. The second writes it, once the first is out everywhere, stores
included.

**It stopped?** Start the same command again, after a `git pull` if it asks for that. It goes on with the commit that it made, and does nothing
twice. If GitHub's check was only cancelled, run that again first.

**That commit is at fault,** because its check is red or a store refuses the package? Repair it on `main` and release the next number. The one that
was begun stays as it is.

**Chrome still looks at the version before?** It then stops the release before anything is published: press **Cancel review** in its dashboard, or
wait.

**The version is bad?** Release a better one. Until then the website can go back (Cloudflare: **Deployments**, **Rollback to this deployment**).
Chrome and Mozilla have a **Rollback** that publishes the version before under a new number, and the next release needs a higher one.

Mozilla signs within a day, or later when a person looks at it. Edge takes up to seven working days, Chrome some days and sometimes weeks.

## Once, before the first release

For the owner. Vault gets its own account at each store: GitHub holds keys of FKN's accounts, and such a key can publish all that is in one.

The publisher is `Horion Corporation` everywhere. Make a browser profile only for these accounts, with no extension in it, since whatever reads or
drives your daily browser could publish there too. Give each account a two-step sign-in, and keep its recovery codes on paper, so that a lost phone or
YubiKey shuts nobody out.

**Website**

The project `vault` at [Cloudflare](https://dash.cloudflare.com) and its address are there. Until the first release they hold only an empty page, which
Sync goes through, also in an extension that was loaded by hand. `vault.fkn.app` has to stay in the list of the rule `App names on fkn.app` (the domain
`fkn.app` > **Rules**), or FKN takes it for the name of an app. This has to say 200 for `vault`, and 302 for the other one:

```sh
for name in vault nobody-has-this; do curl -so /dev/null -w "$name %{http_code} %{redirect_url}\n" https://$name.fkn.app/carry/; done
```

What is left is its key: **Account API tokens** > **Create token**, a custom one with **Cloudflare Pages: Edit**. It opens every Pages project of the
account. And whoever else may change the projects of this account can change Vault's website, without the YubiKey below.

**Mozilla**

1. An account at [addons.mozilla.org](https://addons.mozilla.org).
2. [Its page for keys](https://addons.mozilla.org/developers/addon/api/key/): agree, **Generate new credentials**, and confirm the mail.

**Chrome**

1. A plain Google account. One of a company often may not make the key below.
2. [The dashboard](https://chrome.google.com/webstore/devconsole): agree, and pay the fee, once.
3. **Account**: the publisher's name, an address, and whether you are a trader, as for FKN's own extension. A trader's name, address and telephone
   number are shown to everybody.

**Edge**

1. [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge): sign in and join the Microsoft Edge program as a company, for free. It lets
   a company in after days or weeks. Until then Edge can install Vault from Chrome's store.

## The first version at Chrome and Edge

They take it only by hand, after the command:

1. Chrome: **Add new item**. Edge: **Create new extension**. Both get `build/release/vault-0.1.0-chrome.zip`.
2. Fill in the pages from [answers.md](../store/answers.md), with its pictures, and send them off.
3. Make Chrome's key for the next versions: in the [Google Cloud console](https://console.cloud.google.com) make a project, enable the **Chrome Web
   Store API**, and make a **service account** with a JSON key. Add its address in the dashboard, under **Account**.
4. Take "There is nothing to install yet" out of the [README](../README.md).

Mozilla takes the first version from the command.

## The keys

One JSON, without the parts that there is no key for:

```json
{
  "cloudflare": { "account": "Account ID", "token": "" },
  "firefox": { "issuer": "JWT issuer", "secret": "JWT secret" },
  "chrome": {
    "publisher": "Publisher ID",
    "item": "Item ID",
    "account": { "the file from Google": "as it is" }
  }
}
```

The command never writes or prints it. Whatever prints it can stand before the `|`.

**With two YubiKeys:** [age](https://age-encryption.org) keeps the JSON locked in a file, and
[its plugin](https://github.com/str4d/age-plugin-yubikey) makes a key for it that never leaves the YubiKey. Each of the two opens the file, so keep
them in different places. Once, with both plugged in and the JSON copied (`ykman list` says their numbers):

```sh
mkdir -p ~/.config/vault
cd ~/.config/vault
age-plugin-yubikey --generate --serial <number> --pin-policy never --touch-policy always > one.txt
age-plugin-yubikey --generate --serial <number> --pin-policy never --touch-policy always > two.txt
pbpaste | age -e -i one.txt -i two.txt -o keys.age    # Linux: wl-paste. A terminal does not take Google's long line
```

Then delete the file from Google and any other copy of the JSON, and copy something else. A release is now

```sh
age -d -i ~/.config/vault/one.txt ~/.config/vault/keys.age | node scripts/release.mjs 0.1.0
```

It waits for a touch, so an agent can start it but not go on alone. To be asked for a PIN too, leave out `--pin-policy never`: then it has to be
started in a terminal, where age asks. `one.txt` and `two.txt` are no secrets.

**Lost one?** It opens nothing without the file on your computer, and no vault of anybody hangs on it. Lock the keys again, for the other one and a new
one, and delete `keys.age` only once `new.age` opens:

```sh
age -d -i two.txt keys.age | age -e -i two.txt -i three.txt -o new.age
```

**Lost both, or the computer with one of them?** Sign in at each store, delete its key and make a new one. Until then no version can be released, and
what is out goes on working.
