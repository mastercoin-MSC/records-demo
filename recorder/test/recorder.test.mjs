/* Recorder tests. The cryptographic vectors below come from published
 * references and from an independent implementation (bitcoinjs-lib +
 * tiny-secp256k1), generated once and pinned here — the recorder itself
 * has zero dependencies and must reproduce them byte-for-byte.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { pubkeyFromPriv, signHash, verifySig } from "../lib/secp256k1.mjs";
import { addressFromPriv, hash160, buildRecordingTx } from "../lib/btc.mjs";
import { payloadForBytes, payloadForRecord, parseOpReturn, contentHash } from "../lib/payload.mjs";
import { attest } from "../../sdk/src/index.js";

test("(a) private key 1 -> known pubkey, hash160, and Signet address", () => {
  // Widely published vector (Bitcoin wiki / Mastering Bitcoin): the
  // generator point, its hash160, and its bech32 address. Signet uses
  // the testnet prefix "tb".
  const priv = Buffer.alloc(32);
  priv[31] = 1;
  const pub = pubkeyFromPriv(priv);
  assert.equal(pub.toString("hex"),
    "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798");
  assert.equal(hash160(pub).toString("hex"),
    "751e76e8199196d454941c45d1b3a323f1433bd6");
  assert.equal(addressFromPriv(priv), "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx");
});

test("(b) fixed inputs + key -> exact signed tx (bitcoinjs-lib reference)", () => {
  // Generated with bitcoinjs-lib 6 + tiny-secp256k1 (an independent
  // implementation): same key, same UTXO, same OP_RETURN payload, same
  // 500-sat fee must give this exact transaction, byte for byte —
  // including the RFC 6979 deterministic signature.
  const priv = Buffer.from("22".repeat(32), "hex");
  const opReturnScript = Buffer.from(
    "6a496f6d6e69000000c84443414e01000000000000000100000001" +
    "deb859f2d5b8940d2fd771405a3e5b62ec7a784c8c35b0d13d37ffe0186fcf29" +
    "01842a10c255586e126b01dabd5d893d", "hex");
  const built = buildRecordingTx({
    utxos: [{ txid: "aa".repeat(32), vout: 1, value: 100000 }],
    privBytes: priv,
    opReturnScript,
    fee: 500,
  });
  assert.equal(built.hex,
    "02000000000101aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" +
    "0100000000ffffffff0200000000000000004b6a496f6d6e69000000c84443414e010000000000000001" +
    "00000001deb859f2d5b8940d2fd771405a3e5b62ec7a784c8c35b0d13d37ffe0186fcf2901842a10c25" +
    "5586e126b01dabd5d893dac84010000000000160014531260aa2a199e228c537dfa42c82bea2c7c1f4d" +
    "02483045022100e95b070cbd760ea4c317dd8a2b6b65fd66b071178e7ea6d0555667137d24231702207e" +
    "31e766a0aad785ffb3f465679f9a53e4a96221878a6a1e61d96726f4ee870c012102466d7fcae563e5cb" +
    "09a0d1870bb580344804617879a14949cf22285f1bae3f2700000000");
  assert.equal(built.txid, "9dd885889dd772ab7d37511e09316380d82773a1eaa476a1cfa56072155a6a97");
});

test("(b2) signatures verify, and fail for a different hash", () => {
  const priv = Buffer.from("22".repeat(32), "hex");
  const pub = pubkeyFromPriv(priv);
  const hash = Buffer.from(contentHash(new TextEncoder().encode("nic")), "hex");
  const sig = signHash(hash, priv);
  assert.equal(verifySig(hash, sig, pub), true);
  const other = Buffer.from(contentHash(new TextEncoder().encode("nic!")), "hex");
  assert.equal(verifySig(other, sig, pub), false);
});

test("(c) payload round-trip: build -> parse -> same root (raw file)", () => {
  const bytes = new TextEncoder().encode("NIC proof — 412 Oakwood Ave, policy ACM-412-98412");
  const payload = payloadForBytes(bytes);
  assert.equal(payload.merkleRoot, contentHash(bytes));
  const parsed = parseOpReturn(payload.opReturnHex);
  assert.equal(parsed.merkleRoot, payload.merkleRoot);
  assert.equal(parsed.entryCount, 1);
  // A one-byte change must change the root.
  const tampered = new Uint8Array(bytes);
  tampered[0] ^= 1;
  assert.notEqual(payloadForBytes(tampered).merkleRoot, payload.merkleRoot);
});

test("(c2) payload round-trip: SDK record -> anchor payload -> same root", async () => {
  const record = await attest("homeowners_policy", { coverage_usd: "$850,000" });
  const payload = payloadForRecord(record);
  const parsed = parseOpReturn(payload.opReturnHex);
  assert.equal(parsed.merkleRoot, payload.merkleRoot);
  assert.equal(parsed.entryCount, record.leaves.length);
});
