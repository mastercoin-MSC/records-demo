# Mastercoin Records

Records that outlive companies: attestations in the shape builders
already know from EAS — a named schema, an ordered field list, values —
with the contents kept off-chain, encrypted under the owner's
passphrase, and only salted hashes anchored to Bitcoin. A record made
here can be proven decades from now against the one ledger no company
can switch off.

Live demo: https://records-demo.mastercoin.org

## The pieces

- **`sdk/` — `@mastercoin/records` on npm** (v0.2.0). The library:
  four verbs — `attest`, `anchor`, `prove`, `verify` — plus
  OpenTimestamps calendar anchoring (`timestamp`, `parseTimestamp`,
  `upgradeTimestamp`, `verifyTimestamp`). Zero dependencies, Node ≥18,
  no build step, never broadcasts by itself.
  Start with [sdk/README.md](sdk/README.md), then
  [sdk/BUILDERS.md](sdk/BUILDERS.md) for the API, the agent-access
  pattern, and the rules of the road. Published schemas live in
  [sdk/SCHEMAS.md](sdk/SCHEMAS.md).
- **`recorder/` — the Signet recorder.** One command puts a NIC proof,
  a record, or any file onto Bitcoin Signet as a Mastercoin Class C
  payload, with `verify` and `status` alongside. See
  [recorder/README.md](recorder/README.md). Its wallet needs a splash
  of (worthless) signet coins from a faucet before the first run.
- **The demo site** (this repo's root) — the Record Vault in the
  browser: create, encrypt, anchor, and prove records client-side.

## Quickstart

```sh
npm i @mastercoin/records
node sdk/examples/quickstart.mjs          # attest → anchor → prove → verify
node sdk/examples/dual-anchor.mjs         # the same root to Bitcoin (OTS) and EAS on Base
node recorder/record.mjs <file>           # record a file on Signet
```

## 3-Minute Partner Quickstart (Title, Warranty, Insurance & MLS)

Run the local Record Vault demo and verify your first industry attestation
(zero external dependencies, Node ≥18 or Python 3):

```sh
# 1. Self-check SDK + recorder tests and start the local demo on http://127.0.0.1:8787
./scripts/dev.sh

# 2. Run the partner walkthrough (create, hash/seal, sign scoped token, prove & verify)
node examples/first-attestation.mjs
node examples/first-attestation.mjs --self-test

# 3. Optional: anchor any record or file on Bitcoin Signet
node recorder/status.mjs                  # show your local Signet test wallet address
node recorder/record.mjs <file>           # broadcast Class C OP_RETURN anchor on Signet
node recorder/verify.mjs <file>           # verify the file against the Signet tx
```

**Signet-only & zero protocol fees:** everything in this repo runs on
**Bitcoin Signet** (worthless test coins from public faucets) or via public
OpenTimestamps calendars. Mastercoin charges **zero protocol fees** —
anchoring pays only the standard Bitcoin network miner fee (roughly 200 sats
of Signet test coins per recording), and private record contents stay
encrypted off-chain.

## Networks

Signet is the working network today: free, public, and safe to break
things on. OpenTimestamps anchoring is the exception — the public
calendars anchor to Bitcoin **mainnet**, so an OTS-stamped record is
already sealed by real Bitcoin blocks at no cost. Class C anchoring
of your own runs on Signet until the Mastercoin 24.1 release is
signed and published.

## For agents

[AGENTS.md](AGENTS.md) is the machine-readable briefing: layout,
verbs, test commands, and the contribution rules.
