/* Dual-anchor pieces shared by sdk/examples/dual-anchor.mjs and its
 * test: the EAS submission artifact for a record root, built by hand.
 *
 * No EAS or ethers dependency. The two things an EAS client needs are
 * a schema string and the ABI encoding of the attestation data. For a
 * single `bytes32` field the ABI encoding is the 32 bytes themselves —
 * one word, no offset, no length. The schema UID follows the EAS
 * SchemaRegistry rule: keccak256(abi.encodePacked(schema, resolver,
 * revocable)). Keccak-256 is implemented here in pure JS (BigInt
 * lanes) and pinned by published test vectors in the test file.
 */

/* --- bytes32 ------------------------------------------------------------ */

function bytes32ToHex(value) {
  if (value instanceof Uint8Array) {
    if (value.length !== 32)
      throw new Error("bytes32: expected 32 bytes, got " + value.length);
    return [...value].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  const hex = String(value).toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(hex))
    throw new Error("bytes32: expected 64 hex chars, got '" + value + "'");
  return hex;
}

/** ABI-encode a single bytes32 value: the 32 bytes, 0x-prefixed. */
export function encodeBytes32(value) {
  return "0x" + bytes32ToHex(value);
}

/* --- Keccak-256 (not SHA3-256: Keccak's original 0x01 padding) -------- */

const MASK64 = (1n << 64n) - 1n;
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
// Rotation offsets r[x][y].
const KECCAK_ROT = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

function rotl64(v, n) {
  if (n === 0) return v;
  const s = BigInt(n);
  return ((v << s) | (v >> (64n - s))) & MASK64;
}

function keccakF1600(state) {
  const C = new BigUint64Array(5);
  const B = new BigUint64Array(25);
  for (let round = 0; round < 24; round++) {
    // theta
    for (let x = 0; x < 5; x++)
      C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    for (let x = 0; x < 5; x++) {
      const d = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y++) state[x + 5 * y] ^= d;
    }
    // rho + pi
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++)
        B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(state[x + 5 * y], KECCAK_ROT[x][y]);
    // chi
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) {
        const i = x + 5 * y;
        state[i] = B[i] ^ (~B[((x + 1) % 5) + 5 * y] & B[((x + 2) % 5) + 5 * y]);
      }
    // iota
    state[0] ^= KECCAK_RC[round];
  }
}

const KECCAK256_RATE = 136; // bytes; capacity 512 for a 256-bit digest

/** Keccak-256 digest of a Uint8Array (or UTF-8 string), as bytes. */
export function keccak256(data) {
  const msg = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const state = new BigUint64Array(25);
  const absorb = (block, offset, len) => {
    for (let i = 0; i < len; i++) {
      const lane = (i / 8) | 0;
      state[lane] ^= BigInt(block[offset + i]) << BigInt(8 * (i % 8));
    }
  };
  let offset = 0;
  while (offset + KECCAK256_RATE <= msg.length) {
    absorb(msg, offset, KECCAK256_RATE);
    keccakF1600(state);
    offset += KECCAK256_RATE;
  }
  // pad10*1 with Keccak's 0x01 domain byte.
  const tail = new Uint8Array(KECCAK256_RATE);
  tail.set(msg.subarray(offset));
  tail[msg.length - offset] = 0x01;
  tail[KECCAK256_RATE - 1] |= 0x80;
  absorb(tail, 0, KECCAK256_RATE);
  keccakF1600(state);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++)
    out[i] = Number((state[(i / 8) | 0] >> BigInt(8 * (i % 8))) & 0xffn);
  return out;
}

export function keccak256Hex(data) {
  return [...keccak256(data)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* --- The EAS artifact --------------------------------------------------- */

/** The minimal EAS schema: one field carrying a record root. */
export const EAS_SCHEMA_STRING = "bytes32 recordRoot";

export const EAS_ZERO_RESOLVER = "0x0000000000000000000000000000000000000000";

/**
 * The UID the schema string registers to in the EAS SchemaRegistry:
 * keccak256(abi.encodePacked(schema, resolver, revocable)). Same on
 * every chain for the same schema, resolver, and revocable flag.
 * Defaults: no resolver, revocable — the registration the example
 * assumes on Base.
 */
export function easSchemaUid(schema = EAS_SCHEMA_STRING, resolver = EAS_ZERO_RESOLVER, revocable = true) {
  const resolverHex = String(resolver).toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(resolverHex))
    throw new Error("easSchemaUid: resolver must be a 20-byte address");
  const packed = new Uint8Array([
    ...new TextEncoder().encode(schema),
    ...resolverHex.match(/../g).map((h) => parseInt(h, 16)),
    revocable ? 0x01 : 0x00,
  ]);
  return "0x" + keccak256Hex(packed);
}

/**
 * Everything an EAS client on Base needs to attest a record root:
 * the schema string, its registry UID, and the ABI-encoded data.
 * Preparing this is all this SDK does on the Ethereum side — the
 * submission itself is the caller's, with their EAS stack and wallet.
 */
export function buildEasArtifact(rootHex) {
  return {
    chain: "base",
    schema: EAS_SCHEMA_STRING,
    schemaUid: easSchemaUid(),
    data: encodeBytes32(rootHex),
  };
}

/* --- The NIC envelope schema ---------------------------------------------
 * The record being dual-anchored is an envelope in this schema: it
 * wraps an inner record's root and names the chain and EAS schema
 * the envelope's own root is mirrored under. NIC is Alex Gibson's
 * records concept; this schema is its dual-anchor envelope.
 */
export const NIC_ENVELOPE_SCHEMA = Object.freeze({
  name: "nic_attestation",
  fields: Object.freeze([
    "record_kind",
    "record_root",
    "eas_chain",
    "eas_schema_uid",
    "note",
  ]),
});
