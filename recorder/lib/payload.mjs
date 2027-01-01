/* DCAN payload building/parsing for the recorder.
 * All hashing and DCAN/Class C encoding comes from the records SDK's
 * vault core (sdk/src) — imported, never copied. This module only
 * adapts files and SDK records to that core.
 */
import { anchor, core } from "../../sdk/src/index.js";

const V = core;

/** SHA-256 hex of arbitrary bytes, via the SDK core. */
export function contentHash(bytes) {
  return V.sha256Hex(bytes);
}

function profileDigest() {
  return V.sha256Bytes(new TextEncoder().encode(V.DOMAIN)).subarray(0, 16);
}

/**
 * Build the Class C OP_RETURN script for raw content bytes.
 * The content's SHA-256 becomes the DCAN Merkle root (a one-leaf tree:
 * entry_count = 1), so anyone can recompute it from the file alone.
 * Returns { hash, merkleRoot, opReturnHex }.
 */
export function payloadForBytes(bytes) {
  const hash = contentHash(bytes);
  const dcan = V.encodeDcan({
    epochSeq: 1,
    entryCount: 1,
    merkleRoot: V.hexToBytes(hash),
    profileDigest: profileDigest(),
  });
  const script = V.wrapClassC(dcan);
  return { hash, merkleRoot: hash, opReturnHex: V.bytesToHex(script) };
}

/** True if a parsed JSON value looks like an SDK record (from attest()). */
export function isSdkRecord(obj) {
  return !!obj && typeof obj === "object" && Array.isArray(obj.leaves) && typeof obj.kind === "string";
}

/**
 * Build the payload for an SDK record, using the SDK's own anchor()
 * (the record's salted Merkle root is its hash). Returns
 * { hash, merkleRoot, opReturnHex } where hash == the record's root.
 */
export function payloadForRecord(record) {
  const a = anchor(record, 1);
  return { hash: a.merkleRoot, merkleRoot: a.merkleRoot, opReturnHex: a.opReturnHex };
}

/**
 * Parse a Class C OP_RETURN script (hex, as found in a tx output) back
 * to its DCAN fields, via the SDK core. Returns { merkleRootHex, ... }.
 */
export function parseOpReturn(opReturnHex) {
  const decoded = V.decodeOpReturnSegments(opReturnHex);
  return {
    merkleRoot: decoded.merkleRootHex,
    epochSeq: decoded.epochSeq,
    entryCount: decoded.entryCount,
    profileDigest: decoded.profileDigestHex,
  };
}

/**
 * Decide what a file's payload should be:
 * - a `.json` file holding an SDK record -> the record's anchor root
 * - anything else -> SHA-256 of the raw bytes
 * Returns { mode: 'record'|'file', hash, merkleRoot, opReturnHex }.
 */
export function payloadForFile(bytes, filename = "") {
  if (filename.toLowerCase().endsWith(".json")) {
    try {
      const obj = JSON.parse(new TextDecoder().decode(bytes));
      if (isSdkRecord(obj)) return { mode: "record", ...payloadForRecord(obj) };
    } catch {
      /* not JSON — fall through to raw-file mode */
    }
  }
  return { mode: "file", ...payloadForBytes(bytes) };
}

/** Recompute the expected on-chain root for a file (used by verify). */
export function expectedRootForFile(bytes, filename = "") {
  return payloadForFile(bytes, filename).merkleRoot;
}
