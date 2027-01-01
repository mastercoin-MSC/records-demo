# NIC Recorder — record anything on Bitcoin Signet in one command

This tool puts a permanent, checkable fingerprint of a file — a NIC
proof, a record, a photo, anything — onto **Bitcoin Signet** (the test
version of Bitcoin), inside a Mastercoin Class C transaction. Anyone
can later check that the file hasn't changed by comparing it against
what's on the chain.

Signet is a test network. Its coins are **worthless** and free from
faucets. Nothing here touches real bitcoin or mainnet.

## The three commands

### 1. Record a file

```
node recorder/record.mjs my-proof.pdf
```

It prints a transaction ID and a link to view it, and saves a receipt
next to your file (`my-proof.pdf.receipt.json`). That's it — the file
itself never leaves your computer; only its fingerprint goes on chain.

Works with any file. If the file is a records-SDK record (a `.json`
made by `@mastercoin/records`), it records that record's own anchor
root instead of the raw file hash.

### 2. Check a recording later

```
node recorder/verify.mjs my-proof.pdf
```

(the transaction ID is read from the receipt; or pass it directly:
`node recorder/verify.mjs my-proof.pdf <txid>`)

It prints **MATCH** if the file is exactly what was recorded, or
**MISMATCH** if even one byte changed.

### 3. Check the wallet

```
node recorder/status.mjs
```

Shows the recording wallet's address and balance.

## First time only: get test coins

The recorder keeps its own wallet in `recorder/.wallet.json` (created
automatically the first time you run it; it's gitignored — and since
Signet coins are worthless, it's a test key, never use it for real
bitcoin).

Before your first recording, the wallet needs a few test coins to pay
the tiny network fee (about 200 sats per recording). Run
`node recorder/status.mjs` to see the address, then get free coins
from any Signet faucet:

- https://mempool.space/signet (faucet link on the page)
- https://signetfaucet.com
- https://alt.signetfaucet.com

Send a small amount to the wallet address, wait a minute or two, and
record away. If you try to record with an empty wallet, the tool stops
and tells you exactly this — it never fails with a cryptic error.

## How it works (one paragraph)

The file's SHA-256 fingerprint becomes the root of a Mastercoin DCAN
v1 payload, wrapped in a Bitcoin Class C OP_RETURN output — the same
format the records SDK (`sdk/`) builds. The recorder signs a Signet
transaction carrying that payload with its own wallet and broadcasts
it through the public mempool.space Signet API; no local node is
needed. Verification reads the transaction back from the same API and
recomputes the fingerprint from your file.

## Tests

```
node --test recorder/test/*.mjs
```

The signing code is pinned against published vectors and a transaction
produced by an independent implementation (bitcoinjs-lib), byte for
byte.
