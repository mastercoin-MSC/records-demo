/* @mastercoin/records — a small records SDK for Mastercoin.
 *
 * Four verbs: attest, anchor, prove, verify.
 *
 * Records are EAS-shaped attestations (a named schema, a set of fields)
 * whose contents stay off-chain, encrypted at rest. Only salted hashes
 * are anchored, inside a Bitcoin Class C OP_RETURN payload the caller
 * broadcasts with their own node and keys. This SDK prepares payloads
 * and proofs; it never holds keys and never broadcasts.
 *
 * The cryptography is the record-vault core that powers the live demo
 * at records-demo.mastercoin.org: pure-JS SHA-256,
 * RFC 9162 Merkle proofs, AES-256-GCM, ECDSA P-256.
 */

await import(new URL("./vault.js", import.meta.url));

const V = globalThis.RecordVault;
if (!V) throw new Error("@mastercoin/records: record vault core failed to load");

export const DOMAIN = V.DOMAIN;

/** The record kinds that ship with the SDK, as EAS-shaped schemas. */
export function builtinSchemas() {
  return Object.entries(V.RECORD_TEMPLATES).map(([name, pairs]) => ({
    name,
    fields: pairs.map(([field]) => field),
  }));
}

async function schemaUid(name, fields) {
  const canonical = name + "|" + fields.join(",");
  const hex = await V.sha256Hex(new TextEncoder().encode(canonical));
  return "0x" + hex;
}

/**
 * Define an attestation schema, EAS-style: a name and an ordered field
 * list. Returns a schema object with a content-derived uid. Defining a
 * schema registers it so `attest` can issue records under it.
 */
export async function defineSchema({ name, fields }) {
  if (!name || !Array.isArray(fields) || fields.length === 0) {
    throw new Error("defineSchema: { name, fields: [..] } required");
  }
  const names = fields.map((f) => (typeof f === "string" ? f : f.name));
  if (!V.RECORD_TEMPLATES[name]) {
    V.RECORD_TEMPLATES[name] = [["record_kind", name], ...names.map((n) => [n, ""])];
  }
  return Object.freeze({ name, fields: names, uid: await schemaUid(name, names) });
}

/**
 * Attest: create a record under a schema (a built-in kind name, or a
 * schema object from defineSchema). `values` overrides field values.
 * The record is encrypted at rest under `passphrase` when given.
 * Contents stay off-chain; only hashes ever anchor.
 */
export async function attest(schema, values = {}, opts = {}) {
  const kind = typeof schema === "string" ? schema : schema.name;
  if (!V.RECORD_TEMPLATES[kind]) {
    throw new Error("attest: unknown schema '" + kind + "' — use a built-in kind or defineSchema first");
  }
  const overrides = { ...values };
  if (typeof schema !== "string") {
    for (const f of schema.fields) if (!(f in overrides)) overrides[f] = "";
  }
  // The vault core requires a passphrase (>= 8 chars). The default below
  // exists only so the quickstart runs zero-config — always pass your own.
  const passphrase = opts.passphrase || "mastercoin-records-dev-passphrase";
  return V.createLocalRecord({ kind, overrides, passphrase });
}

/**
 * Anchor: seal a record into a Merkle root and produce the Bitcoin
 * Class C OP_RETURN payload (hex) that carries it. Broadcasting that
 * payload in a transaction — on Signet or mainnet — is the caller's
 * job, with the caller's own node and keys.
 */
export function anchor(record, epochSeq = 1) {
  const a = V.sealAnchor(record, epochSeq);
  return {
    merkleRoot: a.merkle_root_hex,
    opReturnHex: a.op_return_hex,
    anchorHex: a.anchor_hex,
    entryCount: Number(a.entry_count),
    domain: a.domain,
  };
}

/** Anchor many records under one combined root (one payload, many records). */
export function anchorBatch(records, epochSeq = 1) {
  const a = V.sealCombinedVaultAnchor(records, epochSeq);
  return {
    merkleRoot: a.merkle_root_hex,
    opReturnHex: a.op_return_hex,
    anchorHex: a.anchor_hex,
    entryCount: Number(a.entry_count),
    recordCount: Number(a.record_count),
    domain: a.domain,
  };
}

/**
 * Prove: export a selective-disclosure proof for one field of an
 * anchored record. The proof reveals that field's value and shows it
 * belongs to the anchored record — nothing else is disclosed.
 */
export function prove(record, field) {
  return V.exportSelectiveProof(record, field);
}

/**
 * Verify: check a proof bundle against its anchor. Returns
 * { valid, state, ... } — valid is true only when the disclosed field
 * hashes into the anchored Merkle root.
 */
export function verify(proof) {
  return V.verifyProofBundle(proof);
}

/* --- Scoped agent access -------------------------------------------------
 * The owner can mint a signed capability token that lets an AI agent
 * answer questions about named fields only, for a limited time. Queries
 * outside the token's field list are denied; revoked and expired tokens
 * fail closed. Every allowed answer carries its selective proof.
 */

/** Create an owner signing identity (ECDSA P-256, generated locally). */
export async function createIdentity() {
  return V.generateSigningIdentity();
}

/**
 * Delegate: mint a capability token for an agent, scoped to `fields`
 * (dotted names like "homeowners_policy.active_through"), bound to an
 * anchor's Merkle root, expiring after `ttlMinutes`.
 */
export async function delegateAccess({ signer, anchor, fields, ttlMinutes = 15 }) {
  return V.mintAgentToken({
    allowedFields: fields,
    ttlMinutes,
    signer,
    vaultRootHex: anchor.merkleRoot,
  });
}

/**
 * Query as an agent. `resolve(field)` must return
 * { value, rootHex, proofState } for an allowed field — build it from
 * prove()/verify(). Out-of-scope, expired, revoked, or tampered tokens
 * return { ok: false, state, reason }.
 */
export async function agentQuery({ token, field, revoked = new Set(), resolve }) {
  return V.evaluateAgentQuery({ token, field, revokedSet: revoked, resolveField: resolve });
}

// ---------- OpenTimestamps anchor mode ----------
//
// A second way to anchor: instead of (or alongside) a Class C
// transaction of your own, submit an anchor root to the public
// OpenTimestamps calendars. They aggregate many roots into one
// Merkle tree committed by a single Bitcoin transaction, so the
// per-record cost is effectively zero. The proof says "this root
// existed by this Bitcoin block" — an existence proof, not a
// Mastercoin-layer transaction. See src/ots.js.

import { createOts } from "./ots.js";

const ots = createOts({ sha256Hex: (data) => V.sha256Hex(data) });

/** Timestamp an anchor (or batch) merkle root with the public
 *  OpenTimestamps calendars. Accepts the object returned by anchor()
 *  or a bare root hex. Proof starts pending; see upgradeTimestamp. */
export async function timestamp(anchorOrRoot, opts) {
  const rootHex =
    typeof anchorOrRoot === "string"
      ? anchorOrRoot
      : anchorOrRoot.merkleRoot || anchorOrRoot.root;
  return ots.timestampRoot(rootHex, opts);
}

/** Summarize an OpenTimestamps proof: pending vs Bitcoin-attested. */
export async function parseTimestamp(proof) {
  return ots.parseTimestamp(proof);
}

/** Ask the calendars to complete a pending proof. */
export async function upgradeTimestamp(proof, opts) {
  return ots.upgradeTimestamp(proof, opts);
}

/** Verify a completed proof against the attested block's merkle
 *  root (from your own node or a trusted source). */
export async function verifyTimestamp(proof, rootHex, opts) {
  return ots.verifyTimestamp(proof, rootHex, opts);
}

export const core = V;
