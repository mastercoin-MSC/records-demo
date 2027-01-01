# @mastercoin/records

A small records SDK for Mastercoin. **Attest, anchor, prove, verify** —
four verbs, zero dependencies, no build step.

Records are attestations in the shape builders already know from EAS:
a named schema, an ordered field list, values. What differs is where
they live. Contents stay off-chain, encrypted at rest under the owner's
passphrase. Only salted hashes are anchored — inside a Bitcoin Class C
OP_RETURN payload — so a record can be proven decades from now against
the one ledger no company can switch off.

**Builders: start with [BUILDERS.md](BUILDERS.md)** — one page with the
API, the agent-access pattern, and the rules of the road.
**Schemas: [SCHEMAS.md](SCHEMAS.md)** — the published registry.
More runnable examples: `examples/signet-quickstart.mjs` (payload +
broadcast walkthrough) and `examples/agent-access.mjs` (scoped,
expiring delegation to an AI agent — allowed questions verify,
everything else is denied).

## Quickstart

```sh
node sdk/examples/quickstart.mjs
```

```js
import { attest, anchor, prove, verify } from "@mastercoin/records";

const record = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  coverage_usd: "$850,000",
  active_through: "Dec 2027",
});

const a = anchor(record);        // Merkle root + OP_RETURN payload (hex)
// Broadcast a.opReturnHex in a Bitcoin transaction — Signet first —
// with your own node and keys. The SDK never holds keys, never broadcasts.

const proof = prove(record, "coverage_type");  // disclose one field only
verify(proof).valid;                            // true
```

## The four verbs

- `attest(schema, values, opts)` — create a record under a built-in
  schema (`home_deed`, `homeowners_policy`, `hvac_warranty_escrow`) or
  one you define. Encrypted at rest; contents never go on-chain.
- `defineSchema({ name, fields })` — define your own EAS-shaped schema;
  returns a schema object with a content-derived `uid`.
- `anchor(record)` / `anchorBatch(records)` — seal records into a
  Merkle root and produce the Class C OP_RETURN payload that carries it.
- `prove(record, field)` — a selective-disclosure proof for one field:
  the value, and evidence it belongs to the anchored record. Nothing
  else is revealed.
- `verify(proof)` — check a proof against its anchor. Tampered
  disclosures fail closed.

Access is the owner's: records are encrypted under the owner's
passphrase, proofs disclose field by field, and grants are the owner's
to give, delegate, and revoke. Backup is the owner's choice too — an
encrypted copy can be held by any third party, who stores bytes they
cannot read.

## Status

Experimental, Signet-first, not audited. The cryptography is the
record-vault core that powers the live demo at
records-demo.mastercoin.org (`../vault.js`): pure-JS SHA-256, RFC 9162
Merkle proofs, AES-256-GCM record encryption, ECDSA P-256 signing.
`attest` falls back to a development passphrase when none is passed so
the quickstart runs zero-config — always pass your own `passphrase`
for real records.

Run the smoke test:

```sh
node sdk/test/smoke.mjs
```

## Package layout

This package is self-contained: the record-vault core is vendored at
`src/vault.js` (source of truth: `vault.js` at the records-demo repo root;
keep the two in sync). Nothing outside this directory is required at runtime.
