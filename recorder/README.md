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

- https://mempool.space/signet (faucet link on the page; needs a
  mempool.space account)
- https://signetfaucet.com — the canonical faucet; dispenses
  0.00001–0.01 sBTC per request
- https://alt.signetfaucet.com — a mirror of the same faucet, useful
  when the primary is drained, down, or rate-limiting you. "Alt" is
  the faucet, not a different network: the coins land on the same
  public Signet as everything else here. Further mirrors of the same
  faucet: https://signetfaucet.bublina.eu.org and
  https://signet25.bublina.eu.org

The web faucets have captchas, so this step needs a human at a
browser — it takes about a minute. (Automated requests get refused;
that is the captcha doing its job.) Send a small amount to the wallet
address, wait for the next Signet block (about ten minutes), and
record away. You can watch the coins land on the address page:
https://mempool.space/signet/address/<your-wallet-address>. If you
try to record with an empty wallet, the tool stops and tells you
exactly this — it never fails with a cryptic error.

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
