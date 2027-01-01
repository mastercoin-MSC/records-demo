# Building on Mastercoin records

One page, everything a builder — human or agent — needs. Read top to
bottom, then run the examples.

## What this is

Mastercoin is a protocol layer on Bitcoin. This SDK issues **records**:
attestations in the EAS shape (named schema, ordered fields, values)
whose contents stay off-chain and encrypted, while salted hashes of
their fields anchor into Bitcoin transactions. A record can be proven
to a third party — one field at a time — against that anchor, forever,
with no server and no company in the middle.

## Install

Zero dependencies, no build step. From this repository:

```js
import { attest, anchor, prove, verify } from "./sdk/src/index.js";
```

(Node 18+. The same code runs in browsers — it powers the live demo.)

## The four verbs

```js
import { attest, anchor, anchorBatch, prove, verify, defineSchema }
  from "@mastercoin/records";

// Attest: create a record under a schema. Values override field defaults.
const record = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  active_through: "Dec 2027",
}, { passphrase: "the owner's passphrase, 8+ chars" });

// Anchor: get the Merkle root and the Class C OP_RETURN payload (hex).
const a = anchor(record);            // or anchorBatch([r1, r2, ...])
a.merkleRoot; a.opReturnHex;

// Broadcast a.opReturnHex in a Bitcoin transaction (Signet first)
// with your own node and keys. The SDK never holds keys, never broadcasts.

// Prove: selective disclosure of exactly one field.
const proof = prove(record, "coverage_type");

// Verify: anyone, anywhere, offline. Tampering fails closed.
verify(proof);                       // { valid: true, state: "PASS", ... }
```

## Schemas

Built-ins: `home_deed`, `homeowners_policy`, `hvac_warranty_escrow` —
full field lists and uids in [SCHEMAS.md](SCHEMAS.md). Define your own:

```js
const schema = await defineSchema({ name: "inspection_report",
  fields: ["inspector", "result", "date"] });   // schema.uid is content-derived
const rec = await attest(schema, { inspector: "City", result: "pass" });
```

## Agent access

Owners can delegate narrowly scoped, expiring read access to an AI
agent. The agent answers only the questions on its token; every answer
carries a proof; anything else is denied.

```js
import { createIdentity, delegateAccess, agentQuery } from "@mastercoin/records";

const owner = await createIdentity();
const token = await delegateAccess({ signer: owner, anchor: a,
  fields: ["homeowners_policy.active_through"], ttlMinutes: 15 });
const res = await agentQuery({ token, field: "homeowners_policy.active_through",
  resolve: (f) => { /* return { value, rootHex, proofState } from prove/verify */ } });
```

Run it: `node sdk/examples/agent-access.mjs` — the allowed question
verifies; the coverage-amount question is denied, out of scope.

## Examples

- `sdk/examples/quickstart.mjs` — the four verbs end to end.
- `sdk/examples/signet-quickstart.mjs` — payload + broadcast walkthrough.
- `sdk/examples/agent-access.mjs` — scoped agent delegation.
- `sdk/test/smoke.mjs` — the executable spec (`node sdk/test/smoke.mjs`).

## Rules of the road

- Contents are the owner's: encrypted at rest, disclosed field by
  field, only by the owner (or their delegate, within its scope).
- Hashes on-chain, documents off-chain. Never put personal data in a
  field you intend to prove publicly.
- Signet first. Mainnet only when your own review says the record
  type is ready; the SDK is experimental and not audited.
