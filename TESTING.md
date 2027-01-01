# Testing Mastercoin Records

Records are attestations — who did what, when — anchored to Bitcoin so they can be
verified years later without asking any company, including us. This is testing
software on a test network. Break it, and tell us where.

## Start here

1. Install the SDK: `npm i @mastercoin/records`
2. Run the quickstart: `sdk/examples/quickstart.mjs` — attest, anchor, prove, verify,
   fully local.
3. Timestamp a record with the public calendars: `sdk/examples/timestamp.mjs`
   (OpenTimestamps mode — no coins needed).
4. Record on Signet: see `recorder/README.md`. You will need a splash of signet
   coins from a faucet (signetfaucet.com or alt.signetfaucet.com) — that part is
   manual on purpose; the faucets require a human.

Docs: `sdk/BUILDERS.md` (one page), `sdk/SCHEMAS.md` (schema registry),
`sdk/examples/dual-anchor.mjs` (one record root to Bitcoin via OTS, plus the
matching EAS payload for Base).

## What works today

- Attest / anchor / prove / verify with the SDK, zero dependencies.
- OpenTimestamps anchoring through the public calendars.
- Signet recording with the recorder (record / verify / status).
- Selective disclosure: prove one field of a record without revealing the rest.

## What is NOT live yet — read this before assuming

- Mainnet recording. Signet only.
- The Mastercoin node does not parse or index records. Anchoring is to Bitcoin
  directly (Class C payloads / OTS), not through the Mastercoin protocol layer.
- Shielded records. Records are encrypted off-chain; anchors are public hashes.

## Report breakage

Open an issue in this repo with: what you ran, what you expected, what happened,
and the smallest example that reproduces it. A failing case we can run is worth
more than a description.
