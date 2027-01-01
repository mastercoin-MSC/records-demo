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

## Timestamping instead: OpenTimestamps

If a record only needs to prove it existed by a certain Bitcoin
block — no layer transaction of your own — timestamp its anchor root
with the public OpenTimestamps calendars. They aggregate many roots
into one Merkle tree committed by a single Bitcoin transaction.
Proofs are the standard OpenTimestamps detached format and parse
with the reference tools (`ots info`), and reference proofs parse
here.

```js
import { timestamp, parseTimestamp, upgradeTimestamp, verifyTimestamp }
  from "@mastercoin/records";

const stamped = await timestamp(a);        // a = anchor(record)
stamped.proof;                             // detached proof (base64), pending
await parseTimestamp(stamped.proof);       // who attests, pending or complete
const done = await upgradeTimestamp(stamped.proof);  // retry later (~1h)
// Once done.complete is true, verify against the attested block's
// merkle root, from your own node or a trusted source:
await verifyTimestamp(done.proof, a.merkleRoot, { blockMerkleRoot });
```

The calendars never see the root itself — only `sha256(root ||
nonce)`. Pending proofs, wrong roots, and digest mismatches are
refused by `verifyTimestamp`. Run it:
`node sdk/examples/timestamp.mjs`.

## Alongside Ethereum (EAS)

A record does not have to choose a chain. The same root that anchors
to Bitcoin can also be attested on an EVM chain with EAS. The
envelope schema `nic_attestation` (see [SCHEMAS.md](SCHEMAS.md))
wraps a record's root and names the EAS schema and chain the
envelope's root is mirrored under. The Bitcoin side gives the record
an anchor in the chain with the longest history; the EAS side puts
the same root where EVM tooling already looks. Neither replaces the
other.

`sdk/examples/dual-anchor.mjs` runs the flow: attest, wrap in the
envelope, timestamp the envelope root with OpenTimestamps, and print
the exact EAS payload for the same root — the schema string
`bytes32 recordRoot` and its ABI-encoded data, built by hand with no
EAS dependency. The example prepares the payload; submitting it is
your step, with your existing EAS stack and a funded wallet.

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
- `sdk/examples/timestamp.mjs` — OpenTimestamps stamp → parse → verify-status.
- `sdk/examples/dual-anchor.mjs` — one root anchored to Bitcoin and
  prepared for EAS on Base.
- `sdk/test/smoke.mjs` — the executable spec.
- `sdk/test/ots.mjs` — OpenTimestamps format tests against a
  reference-client fixture (`node --test sdk/test/*.mjs` runs all).

## Rules of the road

- Contents are the owner's: encrypted at rest, disclosed field by
  field, only by the owner (or their delegate, within its scope).
- Hashes on-chain, documents off-chain. Never put personal data in a
  field you intend to prove publicly.
- Signet first. Mainnet only when your own review says the record
  type is ready; the SDK is experimental and not audited.
