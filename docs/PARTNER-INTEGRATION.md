# Industry Partner Integration Pack

**Status:** Signet-only pilot integration kit (`@mastercoin/records` v0.2.0, experimental and unaudited).
**Protocol fees:** Zero. Anchoring incurs only standard Bitcoin network mining fees (worthless Signet satoshis today; or zero direct fee when using public OpenTimestamps calendars for existence timestamps).
**Non-claims:** This document describes a technical evaluation path on Bitcoin Signet. There are no live mainnet partner deployments claimed here, no custody of partner funds or documents, and no legal, regulatory, title-insurance, underwriting, or statutory e-signature certification.

---

## 1. Executive Summary

Organizations in real estate, home services, and insurance exchange high-value records across companies whose software stacks change, merge, or shut down. When a vendor database disappears, downstream owners, buyers, adjusters, and auditors lose the ability to check what was attested and when.

`@mastercoin/records` separates **storage** from **verification** with zero external runtime dependencies (Node >= 18, no build step, browser-compatible):

1. **Off-chain encrypted records:** Field lists shaped like EAS attestations (named schema, ordered fields, string values) are encrypted locally with `AES-256-GCM` (key derived via `PBKDF2-SHA-256`, 100,000 iterations, random 16-byte salt and 12-byte IV). Sensitive fields never leave the owner's or partner's store.
2. **Salted Merkle commitment on Bitcoin Signet:** Each field is hashed with an independent 32-byte random salt into a binary Merkle tree. Only the 32-byte root is embedded in a 75-byte Bitcoin Class C `OP_RETURN` AnyData output (Mastercoin tx type 200, DCAN v1 envelope).
3. **Selective disclosure proofs:** An owner or partner exports a JSON proof bundle revealing exactly one field and its sibling hashes. Any verifier can check that the field commits to the anchored root offline, without contacting Mastercoin, a SaaS API, or the original issuer.
4. **Scoped, expiring auditor tokens:** Owners can sign ECDSA P-256 capability tokens (`mastercoin-agent-cap/v1`) listing the exact fields an auditor or automated agent may query. Out-of-scope, revoked, expired, missing, and tampered tokens fail closed.

### What stays off-chain vs. what goes on-chain

| Layer | Data | Visibility |
|---|---|---|
| Local / partner vault | Plaintext record, PDFs, photos, SSNs, policy numbers, adjuster notes, private contacts | Encrypted at rest under owner passphrase (`AES-256-GCM`); never broadcast |
| Shared proof bundle | One disclosed `{ index, name, value, salt_hex }`, Merkle sibling `path`, DCAN / `OP_RETURN` hex | Shared only with the specific verifier requesting that field |
| Bitcoin Signet `OP_RETURN` | 75-byte Class C `omni` + AnyData (type 200) + DCAN v1 (`epoch_seq`, `entry_count`, 32B `merkle_root`, 16B `profile_digest`) | Public, permanent, content-blind (hashes only) |

---

## 2. Architecture

```text
+--------------------+     +-------------------------------+     +------------------------+
| Partner / Issuer   |     | @mastercoin/records (zero dep)|     | Bitcoin Signet         |
| record system      | --> | attest() -> AES-256-GCM vault | --> | 75B Class C OP_RETURN  |
| (synthetic pilot)  |     | anchor() -> DCAN v1 payload   |     | (your node or recorder)|
+--------------------+     +-------------------------------+     +------------------------+
                                    |                                        |
                                    | prove(record, field)                   | raw tx script
                                    v                                        v
                           +-------------------------------+     +------------------------+
                           | Auditor / Counterparty / AI   | <-- | Independent verifier   |
                           | agentQuery() + verify()       |     | SHA-256 only (offline) |
                           +-------------------------------+     +------------------------+
```

The SDK (`sdk/src/index.js`) **never holds wallet keys and never broadcasts transactions**. Callers prepare `opReturnHex` with `anchor()` or `anchorBatch()` and broadcast it via their own Bitcoin Signet node or via `recorder/record.mjs` (which uses public mempool.space Signet endpoints with a local gitignored test wallet).

---

## 3. Bitcoin Signet `OP_RETURN` Anchor Payload Format

`anchor(record, epochSeq)` and `anchorBatch(records, epochSeq)` emit a 75-byte (150 lowercase hex character) Bitcoin `scriptPubKey`, comfortably below the standard 83-byte `OP_RETURN` relay limit.

| Byte Offset | Length | Field | Value / Encoding |
|---:|---:|---|---|
| `0` | 1 B | `OP_RETURN` | `0x6a` |
| `1` | 1 B | Push length | `0x49` (decimal 73: 8B header + 65B DCAN v1) |
| `2..6` | 4 B | Class C prefix | `6f6d6e69` (ASCII `"omni"`) |
| `6..10` | 4 B | AnyData header | `000000c8` (tx type `200`, zero-protocol-fee data commitment) |
| `10..14` | 4 B | DCAN magic | `4443414e` (ASCII `"DCAN"`) |
| `14` | 1 B | DCAN version | `0x01` |
| `15..23` | 8 B | `epoch_seq` | Unsigned 64-bit big-endian integer (`>= 1`) |
| `23..27` | 4 B | `entry_count` | Unsigned 32-bit big-endian integer (`1..=50000`) |
| `27..59` | 32 B | `merkle_root` | Non-zero SHA-256 RFC 9162-style Merkle root |
| `59..75` | 16 B | `profile_digest` | First 16 bytes of `SHA-256("mastercoin-record-vault/v1")` = `01842a10c255586e126b01dabd5d893d` |

> **Implementation note:** The human-readable UI label in `sdk/src/vault.js` (`decodeOpReturnSegments`) describes byte `1` as `0x4b (73-byte push)`. The actual encoded byte emitted by `wrapClassC()` is `0x49` (73 decimal), which independent verifiers must check (`examples/vertical-pilots.mjs` asserts `0x49`).

### Batch and Optional Dual-Anchoring Modes

- **Single-record anchor:** `anchor(record, epochSeq)` commits the record's field leaves directly (`entry_count = record.leaves.length`).
- **Batch anchor:** `anchorBatch([r1, r2, ...], epochSeq)` hashes each record's `merkle_root_hex` as a leaf under one combined 75-byte `OP_RETURN` root (`entry_count` holds the total attribute count across all batched records). One Signet transaction can commit an entire day's records across verticals.
- **OpenTimestamps (optional):** `timestamp(anchorOrRoot)` submits `SHA-256(root || nonce)` to public OpenTimestamps calendars, which aggregate commitments onto Bitcoin mainnet blocks at zero direct transaction fee. This produces a detached existence proof (`ots`-compatible) without sending plaintext or requiring a Mastercoin layer transaction.
- **Cross-chain envelope (optional):** The published `nic_attestation` schema (`0x289ecf8a182c88bc51fb5ca5f7b8df2e29f577cd39fbc282d91cb9dc4341c4df`) wraps a record root alongside EVM/EAS metadata (see `sdk/examples/dual-anchor.mjs`).

---

## 4. Selective Disclosure Proofs

### Hashing Construction

All constants come from `sdk/src/vault.js`:

- `DOMAIN = "mastercoin-record-vault/v1"`
- `LEAF_DOMAIN = "mastercoin-record-vault/v1\x00attr\x00"`
- `MERKLE_LEAF_PREFIX = "\x00sj-chain-hash-v1\n"`

1. **Salted field hash (`chain_hash`):** Lowercase 64-char hex of:
   `SHA-256(LEAF_DOMAIN || u32be(index) || salt(32B) || u32be(len(name)) || utf8(name) || u32be(len(value)) || utf8(value))`
2. **Merkle leaf hash:**
   `SHA-256(MERKLE_LEAF_PREFIX || ascii(chain_hash))` (32 bytes)
3. **Internal node hash:**
   `SHA-256(0x01 || left(32B) || right(32B))` (32 bytes)
4. **Tree split:** Largest power of 2 strictly less than the subtree count `count` (RFC 9162 style). For `count = 1`, `path` is `[]`.

Because each attribute has its own 32-byte random salt, verifiers cannot brute-force low-entropy withheld fields (such as `"true"` or `"active"`) from sibling hashes or from the on-chain root.

### Proof Bundle Format (`mastercoin-record-vault-proof/v1`)

```json
{
  "schema": "mastercoin-record-vault-proof/v1",
  "domain": "mastercoin-record-vault/v1",
  "anchor_hex": "<130 hex chars (65B DCAN v1)>",
  "op_return_hex": "<150 hex chars (75B Class C OP_RETURN)>",
  "count": 6,
  "path": ["<64-char lowercase hex sibling>", "..."],
  "legal_hold": false,
  "hold_id": "",
  "vault_status": "active",
  "disclosed": {
    "index": 3,
    "name": "title_status",
    "value": "clear-for-closing",
    "salt_hex": "<64-char lowercase hex (32B non-zero salt)>"
  }
}
```

### Verification Rules (Fail-Closed)

`verify(proof)` validates:

- `op_return_hex` is <= 83 bytes, push length matches total length, starts with `0x6a`, carries `omni` + `0x000000c8`, and decodes as valid 65-byte DCAN v1.
- `epoch_seq >= 1`, `1 <= entry_count <= 50000`, `merkle_root` non-zero, `profile_digest` non-zero and equals `SHA-256(domain)[0..16]`.
- `bundle.count === decoded.entry_count`.
- `disclosed.salt_hex` is 32 non-zero bytes.
- Recomputing the salted leaf and folding `bundle.path` matches the embedded 32-byte `merkle_root`.

Return states:
- `{ valid: true, state: "PASS" }` — proof matches the embedded anchor root.
- `{ valid: true, state: "LEGAL-HOLD", hold_id }` — proof matches the anchor root and carries a legal-hold flag.
- `{ valid: false, state: "TAMPERED", error }` — any structural, domain, salt, count, or hash mismatch.

---

## 5. Scoped Auditor Capability Tokens

Owners and issuing partners can delegate time-bounded, field-scoped read access via `createIdentity()`, `delegateAccess()`, and `agentQuery()`:

```json
{
  "schema": "mastercoin-agent-cap/v1",
  "token_id": "cap_<16 hex chars>",
  "vault_root": "<64-char hex merkle_root>",
  "allowed_fields": ["home_deed.parcel_id", "home_deed.title_status"],
  "issued_at": 1798871300000,
  "expires_at": 1798872200000
}
```

The payload is signed over `JSON.stringify(payload)` with ECDSA P-256 / SHA-256. `agentQuery()` checks in strict order and fails closed on every error:

1. Missing token -> `{ ok: false, state: "DENIED" }`
2. `token_id` present in `revoked` `Set` -> `{ ok: false, state: "REVOKED" }`
3. `Date.now() > expires_at` -> `{ ok: false, state: "EXPIRED" }`
4. Invalid ECDSA P-256 signature -> `{ ok: false, state: "TAMPERED" }`
5. Requested `field` not an exact match in `allowed_fields` -> `{ ok: false, state: "DENIED" }`
6. Otherwise calls `resolve(field)` and returns `{ ok: true, state: "VERIFIED", value, proofRootHex, proofState }`.

**Production integration requirement:** In v0.2.0, `evaluateAgentQuery` reads the public key from `token.signer`. A relying-party verifier MUST additionally (a) pin the owner's expected public key (`signer.pubHex` / `fingerprint`) out-of-band, (b) verify `proofRootHex === token.payload.vault_root`, (c) confirm `vault_root` appears in the confirmed Signet transaction output, and (d) reject any `proofState` other than `"PASS"` (or `"LEGAL-HOLD"` when explicitly permitted by policy).

---

## 6. Target Vertical Integration Profiles

Schema UIDs follow `defineSchema`: `"0x" + SHA-256(name + "|" + fields.join(","))`. When `defineSchema` registers a custom schema locally, it automatically prepends `record_kind` as leaf index `0` in stored records (so a custom schema with `N` fields produces `N + 1` Merkle leaves). Built-in schemas are published in `sdk/SCHEMAS.md`. Custom schemas remain local until submitted via pull request to `sdk/SCHEMAS.md`.

### 6.1 Title & Escrow

- **Built-in schema:** `home_deed`
- **UID:** `0xb98a9e9efae734fc3829e21f5f1c050cc6755d00a6cbbfaaa76ac3cee3825a11`
- **Fields (6 leaves):** `record_kind`, `property_address`, `parcel_id`, `title_status`, `owner_verified`, `owner_ssn`
- **Typical selective disclosure (auditor / lender / closing table):** `parcel_id`, `title_status` (optionally `owner_verified`).
- **Always withheld / encrypted locally:** `owner_ssn` (and any unredacted settlement statements stored off-chain by SHA-256 digest).
- **Transfer & legal hold:** `core.transferRecordBundle()` models closing handoff via ephemeral ECDH P-256 key re-wrap (`AES-256-GCM`) and chains a new DCAN v1 transfer anchor at `epoch_seq + 1` signed by the owner. Setting `legalHold: true` hard-vetoes transfer (`state: "VETOED"`) and surfaces `state: "LEGAL-HOLD"` on exported proofs.
- **Pilot note:** Anchors do **not** replace county land records, title searches, notarization, or title insurance.

### 6.2 Home-Services Warranties

- **Built-in schema:** `hvac_warranty_escrow`
- **UID:** `0x09d53254bd40409e69a72702014efdd500d2138d84e48796176c27b6aadc8a98`
- **Fields (9 leaves):** `record_kind`, `provider`, `coverage_type`, `coverage_years`, `coverage_start`, `coverage_end`, `escrow_usd`, `milestone_count`, `escrow_security`
- **Typical selective disclosure (home buyer / inspector / dispatcher):** `coverage_years`, `coverage_end` (optionally `provider`, `coverage_type`).
- **Always withheld / encrypted locally:** `escrow_usd` (and invoice or contract pricing).
- **Lifecycle:** Attach the warranty record to a property transfer bundle so a subsequent buyer can verify remaining coverage without relying on the original installer's portal remaining online.
- **Pilot note:** `escrow_security` is descriptive metadata only; any real escrow settlement is out of scope for the Records SDK.

### 6.3 Insurance Claims

- **Paired built-in policy schema:** `homeowners_policy`
  - **UID:** `0x87a19fb398f8a0c2dcdcedc0a753781daa0fa34f7be08b8c3ab600c39bef2019`
  - **Fields (8 leaves):** `record_kind`, `insurer`, `policy_number`, `insured`, `coverage_type`, `coverage_usd`, `active_from`, `active_through`
- **Pilot claim receipt schema (local via `defineSchema`, not yet published in `sdk/SCHEMAS.md`):** `insurance_claim_receipt`
  - **UID:** `0x8afe11429a04e136e20e0812bb43f5bde8df3484454a408e936743d174b74e16`
  - **Declared fields (8 leaves including auto-prepended `record_kind`):** `claim_id`, `policy_ref`, `loss_date`, `claim_status`, `payout_usd`, `adjuster_note`, `receipt_sha256`
- **Typical selective disclosure (lender / buyer / reinsurer audit):** `claim_status`, `receipt_sha256` (hash of the off-chain PDF/photo evidence archive).
- **Always withheld / encrypted locally:** `payout_usd`, `adjuster_note`, `policy_number`.
- **Pilot note:** Proves integrity and timestamping of claim artifacts as of the anchor block; does **not** certify coverage validity or claims compliance.

### 6.4 Real-Estate MLS

- **Pilot property dossier schema (local via `defineSchema`, not yet published in `sdk/SCHEMAS.md`):** `mls_property_dossier`
  - **UID:** `0x533d190dafb6fd38cdfe6fe09873f081d58eece10683b85cde7aa248985d0792`
  - **Declared fields (9 leaves including auto-prepended `record_kind`):** `mls_number`, `property_address`, `list_status`, `year_built`, `sqft`, `inspection_status`, `seller_disclosure_sha256`, `seller_contact_private`
- **Typical selective disclosure (syndication portal / buyer agent):** `list_status`, `inspection_status`, `seller_disclosure_sha256`.
- **Always withheld / encrypted locally:** `seller_contact_private` (and unredacted inspection photos or appraisal files referenced off-chain by hash).
- **Batching advantage:** An MLS board can commit updates across hundreds of listings per epoch into a single 75-byte `OP_RETURN` root via `anchorBatch()` (keeping per-record on-chain bytes minimal).

---

## 7. Zero Vendor Lock-In & Verifier Independence

Partners and their customers do **not** depend on Mastercoin servers, API keys, or commercial licenses to verify anchored records:

- **Standard primitives only:** SHA-256, `AES-256-GCM`, `PBKDF2-SHA-256`, `ECDSA/ECDH P-256`, and a standard Bitcoin `OP_RETURN` output.
- **Minimal independent verifier:** Re-implementing verification from raw `OP_RETURN` bytes requires ~40 lines of standard SHA-256 code. `examples/vertical-pilots.mjs` includes `verifyIndependently()`, which imports only `node:crypto` (zero imports from `sdk/`) and verifies every disclosed proof against the embedded root in bytes `27..59` of the 75-byte script.
- **Independent chain lookup:** Fetch the anchoring transaction from your own Bitcoin Signet node (`getrawtransaction`), Electrum server, or public explorer API, confirm the `OP_RETURN` hex matches the proof bundle, and verify offline with `node recorder/verify.mjs <file> <txid>` or your own verifier.
- **Data portability:** Plaintext records remain in partner/owner storage as standard JSON encrypted with WebCrypto/Node `AES-256-GCM`. Exiting the SDK preserves full access to both the data and its on-chain proofs.

---

## 8. Security Caveats & Explicit Non-Claims

1. **Signet-only Class C anchoring today:** Class C `OP_RETURN` anchoring targets Bitcoin **Signet** until Mastercoin 24.1 mainnet release binaries are signed and published. Signet coins are worthless test tokens and Signet blocks do not carry mainnet economic finality.
2. **OpenTimestamps distinction:** Public OpenTimestamps calendars anchor to Bitcoin mainnet blocks as existence proofs (`"this root existed by block H"`), not as Mastercoin consensus transactions.
3. **Zero custody & zero protocol fees:** `@mastercoin/records` holds no keys, transmits no data, and collects no protocol fees. Partners pay only standard Bitcoin network miner fees when broadcasting their own Signet transactions.
4. **No live mainnet partner deployments or legal certification:** Nothing in this pack represents a live production deployment, legal opinion, title guarantee, insurance policy backing, SOC 2 / ISO audit, or statutory e-signature compliance (ESIGN / UETA / eIDAS).
5. **Experimental, unaudited code:** `@mastercoin/records` v0.2.0 has not undergone an external cryptographic audit. Do not store real customer PII, SSNs, financial account numbers, or production secrets during pilot evaluation — use synthetic data only.
6. **Public-field hygiene:** Never place personally identifiable information in a field intended for public disclosure. Remember that even hashes anchored with weak salts could be guessed; always use the SDK's 32-byte random CSPRNG salts.
7. **Passphrase discipline:** The SDK fallback passphrase (`"mastercoin-records-dev-passphrase"`) exists only for zero-config demos. Always supply an explicit high-entropy passphrase (or envelope key) in partner code.
8. **Capability-token pinning:** As noted in Section 5, relying parties must pin the owner's expected public key out-of-band and cross-check `vault_root` against the confirmed Signet transaction output.
9. **Synthetic address labels:** `msc1q...` strings returned by `createIdentity()` / `generateBuyerIdentity()` are SHA-256 display labels formatted with a bech32 alphabet — they are **not** valid Bitcoin spendable addresses.
10. **Canonical JSON signing:** `signObject()` / `verifyObject()` serialize via `JSON.stringify(obj)`, which depends on JavaScript property insertion order. Cross-language verifiers must preserve exact key order or adopt a canonical JSON scheme (e.g., RFC 8785) before production use.

---

## 9. 30-Day Pilot Checklist (Signet-Only)

All steps use synthetic data and Bitcoin Signet only.

### Week 1 — Setup & Schema Alignment (Days 1–7)
- [ ] Clone `mastercoin-MSC/records-demo` and confirm Node `>= 18` is available.
- [ ] Run baseline tests: `node --test sdk/test/*.mjs recorder/test/*.mjs` (expect 100% pass).
- [ ] Run the 4-vertical walkthrough: `node examples/vertical-pilots.mjs --self-test` (expect exit `0`).
- [ ] Select 1 target vertical and freeze the pilot schema fields (separate `discloseable` vs `always-private` fields).
- [ ] Sign off written pilot scope confirming: synthetic data only, Signet-only, zero protocol fees, no customer PII.
- **Artifact:** Signed 1-page pilot scope + schema JSON with computed `uid`.

### Week 2 — Local SDK Integration & Negative Testing (Days 8–14)
- [ ] Wire `attest()`, `anchor()` (or `anchorBatch()`), `prove()`, and `verify()` into a staging adapter using a partner-supplied passphrase (not the dev default).
- [ ] Verify encrypted record blobs contain no plaintext secret markers (`AES-256-GCM`, `PBKDF2-SHA-256`, 100,000 iterations).
- [ ] Build automated negative tests matching `examples/vertical-pilots.mjs`: mutated value, mutated salt, mutated sibling hash, altered `OP_RETURN` root, mismatched `entry_count`, wrong domain — all must return `valid: false, state: "TAMPERED"`.
- [ ] Implement out-of-band owner public-key pinning and `vault_root` matching in the relying-party verifier wrapper around `agentQuery()`.
- **Artifact:** Passing staging integration test report covering happy path + tamper + capability negative cases.

### Week 3 — Live Signet Anchoring & Independent Verification (Days 15–21)
- [ ] Generate a dedicated Signet test wallet (`node recorder/status.mjs`; keep `recorder/.wallet.json` gitignored) and fund it from a public Signet faucet with worthless test coins.
- [ ] Anchor 5–10 synthetic pilot records (single and batch) onto Bitcoin Signet via `recorder/record.mjs` or the partner's Signet node.
- [ ] Wait for Signet confirmations (~10 min/block) and record the `txid`s alongside each `.receipt.json`.
- [ ] Independently verify every anchored record using a **separate** environment (no shared storage): run `node recorder/verify.mjs <file> <txid>` and re-check one selective proof with an independent SHA-256 verifier (matching `verifyIndependently()`).
- [ ] Optional: run `node sdk/examples/timestamp.mjs` on one batch root to evaluate zero-direct-fee OpenTimestamps calendar anchoring.
- **Artifact:** Table of confirmed Signet `txid`s, proof bundles, and independent verifier logs.

### Week 4 — Auditor Delegation, Exit Drill & Go/No-Go Memo (Days 22–30)
- [ ] Issue scoped 15-minute auditor capability tokens for an internal reviewer; verify allowed queries return `VERIFIED` and out-of-scope, expired, revoked, tampered, and rogue-signer queries all fail closed.
- [ ] Run a **vendor-exit drill**: disconnect from the issuer adapter and verify an archived proof bundle solely from local JSON + raw Signet `OP_RETURN` hex.
- [ ] For Title & Escrow or Warranty pilots, execute one `transferRecordBundle()` drill and one `legalHold: true` veto drill.
- [ ] Review findings against security caveats (Section 8): confirm no PII leakage, document schema PR candidates for `sdk/SCHEMAS.md`, and decide whether to continue on Signet or await signed mainnet binaries and external cryptographic audit.
- **Artifact:** Pilot Go/No-Go memo citing exact Signet `txid`s, test counts, open audit items, and proposed schema PRs.

---

## 10. Quick Verification Commands

```sh
# 4-vertical end-to-end walkthrough (Title & Escrow, HVAC Warranty, Insurance Claim, MLS)
node examples/vertical-pilots.mjs
node examples/vertical-pilots.mjs --self-test

# Full repository SDK + Signet recorder test suite (no live network calls)
node --test sdk/test/*.mjs recorder/test/*.mjs

# Optional live Signet CLI (requires worthless Signet faucet coins first)
node recorder/status.mjs
node recorder/record.mjs <file-or-record.json>
node recorder/verify.mjs <file-or-record.json> <txid>
```
