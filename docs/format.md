# The vault file, format 1

One file holds a whole vault. This page is all another program needs to read it. [`example.vault`](./example.vault) is a real one, and
[`example.json`](./example.json) has its main password, its key and what is inside.

## The file

```
<header, one line of JSON>\n<locked body>
```

- **The header line** is UTF-8 JSON without line breaks, at most 4096 bytes with its `\n`.
- **The locked body** is everything after it, up to the end of the file.

Bytes inside JSON are written as lower case hexadecimal text.

## Locking

There is one way to lock something: a **key** of 32 bytes, some **text**, and some **extra** bytes that stay readable. The result is

```
12 random bytes (the nonce) | the text under AES-256-GCM | its 16 byte tag
```

with `extra` as the additional data of AES-GCM. Opening it needs the same key and the same extra bytes.

## The header

```json
{ "format": 1, "vault": "<name>", "password": { "stamp": [1766400000000, "<writer>"], "salt": "<16 bytes>", "locked": "<60 bytes>" } }
```

- **`format`**: a higher number is a newer format. A program that does not know it says so, and never writes over that file.
- **`vault`**: the vault's name, the first 16 bytes of the SHA-256 of its key. Two files with the same name are copies of one vault.
- **`password`**: the vault's key, locked with a key that is made from the main password, without extra bytes. The [stamp](#stamps) says when
  that password was set.

**From the main password to a key:** the password in Unicode form NFKC, as UTF-8, not trimmed. Then Argon2id, version 1.3, with this
`salt`, 64 MiB of memory (65536 blocks of 1 KiB), 3 passes, 1 lane, and 32 bytes out. These numbers belong to format 1.

**The vault's key** is 32 random bytes, made once. A new main password locks that same key again, with a new salt and a new stamp.

## The body

The body is locked with the vault's key. Its extra bytes are the header line, `\n` included. The text is UTF-8 JSON, and spaces after it fill it
up to a multiple of 4096 bytes, so that the size of the file says little.

```json
{
  "items": {
    "<id>": {
      "fields": { "password": [["the newest", [1766400000000, "<writer>"]], ["the one before", [1766300000000, "<writer>"]]] },
      "gone": { "password": [1766400000000, "<writer>"] },
      "erased": { "password": [1766200000000, "<writer>"] }
    }
  }
}
```

- **`items`**: every login and note, by an id that never changes.
- **`fields`**: each field has its last ten values, the newest first, and each value comes with its stamp. `null` as the newest value means that
  the field was taken away. A field without values is left out, and an item without fields is shown nowhere.
- **`gone`** and **`erased`** can be missing. They hold one stamp per field, see [below](#merging-two-copies).

| Field | Value |
| --- | --- |
| `name`, `username`, `password`, `notes`, `folder` | text |
| `code` | the secret of the one-time codes: Base32 text or a whole `otpauth://totp/` address |
| `favourite` | `true` |
| `site <address>` | `true`, one field for each web address |
| `line <id>` | `{ "name", "value", "hidden" }`, one field for each further line, also those of a card or an identity, in the order of their ids |

What a login can have several of is one field for each, so that two devices can add one at the same time and both stay.

A program keeps what it does not know: any other field, and any item with a field `kind`, which is no login and is not shown. Everything else that
is new, such as another name in the header or beside `fields`, needs a new format number.

## Stamps

A stamp is a number and a writer. They are ordered by the number, then by the text of the writer.

- **The number** is the clock in milliseconds since 1970, or one more than the highest one in the vault if that is higher, `gone` and `erased`
  included. So a clock that is behind never makes an old value win. For the main password it is one more than the stamp before.
- **The writer** is a random text of 8 hexadecimal digits, which a program draws anew for every change. So no two changes ever have the same
  stamp, and it says nothing about a person's devices.

## Merging two copies

1. The `password` with the higher stamp stays.
2. For each item, take the higher stamp of each name in `gone`, and the same in `erased`.
3. For each field, put both lists together. Drop what is there twice, and every value whose stamp is not above the field's stamp in `erased`.
   Order by stamp, the newest first, and keep ten.

If the result says the same as one of the two files, that file stays as it is. Two programs that each wrote their own would write over each other
for ever.

An item is **deleted** when the newest value of every field has a stamp that is not above the field's stamp in `gone`. So a change that the
deleting device did not see brings the item back. Deleting writes the newest stamps into `gone`. Erasing for good writes them into `erased`.
Restoring writes the newest values again, with a new stamp.
