# Releasing a version

One command on the owner's computer releases a version, on the day the owner says so. A push publishes nothing, and GitHub has no key.

## Each release

In a checkout of the newest `main`, with `git`, `npm`, `zip` and `unzip`:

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

**Texts.** Say which name and which address for questions go on the [privacy page](../src/site/public/privacy/index.html), at the two places marked
`[OWNER: ...]`. Nothing is released while one of them is left.

**Website**

1. [Cloudflare](https://dash.cloudflare.com) > **Workers & Pages** > **Create application** > **Get started** > **Drag and drop your files**. Name
   it `vault`, drop the folder `src/site/public/carry` there, which is an empty page, **Deploy site**. The first release takes its place.
2. In the domain `fkn.app`: **Rules** > `App names on fkn.app`, and add `"vault.fkn.app"` to its list. Without that, FKN takes the address for the
   name of an app.
3. In the project again: **Custom domains** > **Set up a custom domain** > `vault.fkn.app`.
4. **Account API tokens** > **Create token**, a custom one with **Cloudflare Pages: Edit**. It opens every Pages project of the account.

**Mozilla**

1. An account at [addons.mozilla.org](https://addons.mozilla.org), with two-step sign-in.
2. [Its page for keys](https://addons.mozilla.org/developers/addon/api/key/): agree, **Generate new credentials**, and confirm the mail.

**Chrome**

1. A plain Google account, with two-step sign-in. One of a company often may not make the key below.
2. [The dashboard](https://chrome.google.com/webstore/devconsole): agree, and pay the fee, once.
3. **Account**: the publisher's name, an address, and whether you are a trader. A trader's name, address and telephone number are shown to
   everybody.

**Edge**

1. [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge): sign in and join the Microsoft Edge program, for free. A person is let in
   quickly, a company after days or weeks. One cannot become the other later.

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

**With a YubiKey:** [age](https://age-encryption.org) keeps the JSON locked in a file, and
[its plugin](https://github.com/str4d/age-plugin-yubikey) makes a key for it that never leaves the YubiKey. Once, with the JSON copied:

```sh
mkdir -p ~/.config/vault
age-plugin-yubikey --generate --pin-policy never --touch-policy always > ~/.config/vault/yubikey.txt
pbpaste | age -e -i ~/.config/vault/yubikey.txt -o ~/.config/vault/keys.age    # Linux: wl-paste. A terminal does not take Google's long line
```

Then delete the file from Google and any other copy of the JSON, and copy something else. A release is now

```sh
age -d -i ~/.config/vault/yubikey.txt ~/.config/vault/keys.age | node scripts/release.mjs 0.1.0
```

It waits for a touch, so an agent can start it but not go on alone. To be asked for a PIN too, leave out `--pin-policy never`: then it has to be
started in a terminal, where age asks. `yubikey.txt` is no secret. Lock the file for a second YubiKey too, with its own `-i`, or make new keys at each
store when the first one is lost.
