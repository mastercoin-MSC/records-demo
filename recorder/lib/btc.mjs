/* Bitcoin helpers for Signet: addresses (P2WPKH / bech32), transaction
 * building, BIP 143 signing, and transaction parsing. Zero dependencies
 * (hashes come from Node's built-in crypto).
 */
import { createHash } from "node:crypto";
import { pubkeyFromPriv, signHash, derEncodeSig, bytesToInt } from "./secp256k1.mjs";

export const sha256 = (data) => createHash("sha256").update(data).digest();
export const hash256 = (data) => sha256(sha256(data));
export const hash160 = (data) =>
  createHash("ripemd160").update(sha256(data)).digest();

export const SIGNET_HRP = "tb"; // Signet uses the testnet bech32 prefix.

/* --- bech32 (BIP 173) ---------------------------------------------------- */
const BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function bech32Polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
function hrpExpand(hrp) {
  const out = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}
function convertBits(data, from, to, pad) {
  let acc = 0, bits = 0;
  const out = [];
  const maxv = (1 << to) - 1;
  for (const b of data) {
    acc = (acc << from) | b;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv)) {
    throw new Error("invalid incomplete group");
  }
  return out;
}
export function bech32Encode(hrp, witver, program) {
  const data = [witver, ...convertBits(program, 8, 5, true)];
  const values = [...hrpExpand(hrp), ...data];
  const polymod = bech32Polymod([...values, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [];
  for (let i = 0; i < 6; i++) checksum.push((polymod >> (5 * (5 - i))) & 31);
  return hrp + "1" + [...data, ...checksum].map((v) => BECH32[v]).join("");
}

/* --- addresses & scripts --------------------------------------------------- */
export function addressFromPriv(privBytes) {
  const pub = pubkeyFromPriv(privBytes);
  return bech32Encode(SIGNET_HRP, 0, hash160(pub));
}
export function p2wpkhScript(pubkeyHash) {
  return Buffer.concat([Buffer.from([0x00, 0x14]), pubkeyHash]);
}
export function scriptForAddress(privBytes) {
  const pub = pubkeyFromPriv(privBytes);
  return p2wpkhScript(hash160(pub));
}

/* --- transaction building -------------------------------------------------- */
export function varint(n) {
  if (n < 0xfd) return Buffer.from([n]);
  if (n <= 0xffff) {
    const b = Buffer.alloc(3); b[0] = 0xfd; b.writeUInt16LE(n, 1); return b;
  }
  if (n <= 0xffffffff) {
    const b = Buffer.alloc(5); b[0] = 0xfe; b.writeUInt32LE(n, 1); return b;
  }
  const b = Buffer.alloc(9); b[0] = 0xff; b.writeBigUInt64LE(BigInt(n), 1); return b;
}
const u32le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64le = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64le = u64le;

/** Serialize an output: value (sats, number or bigint) + script Buffer. */
function serializeOutput({ value, script }) {
  return Buffer.concat([i64le(value), varint(script.length), script]);
}

/**
 * BIP 143 sighash for one P2WPKH input.
 * tx: { version, inputs: [{txid (display hex), vout, sequence?}], outputs,
 *       locktime }
 */
export function bip143Sighash(tx, inputIndex, scriptCode, amount) {
  const hashPrevouts = hash256(Buffer.concat(tx.inputs.map((i) =>
    Buffer.concat([Buffer.from(i.txid, "hex").reverse(), u32le(i.vout)]))));
  const hashSequence = hash256(Buffer.concat(tx.inputs.map((i) =>
    u32le(i.sequence ?? 0xffffffff))));
  const hashOutputs = hash256(Buffer.concat(tx.outputs.map(serializeOutput)));
  const input = tx.inputs[inputIndex];
  const preimage = Buffer.concat([
    u32le(tx.version ?? 2),
    hashPrevouts,
    hashSequence,
    Buffer.from(input.txid, "hex").reverse(),
    u32le(input.vout),
    varint(scriptCode.length), scriptCode,
    u64le(amount),
    u32le(input.sequence ?? 0xffffffff),
    hashOutputs,
    u32le(tx.locktime ?? 0),
    u32le(1), // SIGHASH_ALL
  ]);
  return hash256(preimage);
}

/**
 * Estimate virtual size for a tx with `nIn` P2WPKH inputs and the given
 * output scripts. Witness sizes: 72-byte sig (worst case) + 33-byte pubkey.
 */
export function estimateVbytes(nIn, outputScripts) {
  let stripped = 4; // version
  stripped += varint(nIn).length;
  stripped += nIn * (32 + 4 + 1 + 4); // outpoint + empty scriptSig + sequence
  stripped += varint(outputScripts.length).length;
  for (const s of outputScripts) stripped += 8 + varint(s.length).length + s.length;
  stripped += 4; // locktime
  const witness = 2 + nIn * (1 + (1 + 72) + (1 + 33)); // marker+flag; per input: count + sig item + pubkey item
  return Math.ceil(stripped + witness / 4);
}

/**
 * Build and sign a Signet tx spending `utxos` ([{txid, vout, value}]) to
 * outputs: one OP_RETURN output (0 sats) + change back to the wallet.
 * Pass `feeRate` (sat/vB) or an explicit absolute `fee`. Returns
 * { hex, txid, fee, change }.
 */
export function buildRecordingTx({ utxos, privBytes, opReturnScript, feeRate = 1, fee = null }) {
  const pub = pubkeyFromPriv(privBytes);
  const ownScript = p2wpkhScript(hash160(pub));
  // BIP 143 scriptCode for P2WPKH = the P2PKH script (no length prefix;
  // bip143Sighash adds the varint length itself).
  const scriptCode = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), hash160(pub), Buffer.from([0x88, 0xac])]);

  const sorted = [...utxos].sort((a, b) => b.value - a.value);
  const selected = [];
  let total = 0;
  let useFee = fee;
  for (const u of sorted) {
    selected.push(u);
    total += u.value;
    if (useFee === null) {
      useFee = Math.ceil(estimateVbytes(selected.length, [opReturnScript, ownScript]) * feeRate);
    }
    if (total > useFee) break; // need at least a dust-free change or exact spend
  }
  if (useFee === null) useFee = 0;
  const change = total - useFee;
  if (change < 0) throw new Error("insufficient funds");
  const outputs = [{ value: 0, script: opReturnScript }];
  // Keep change only if it is above the P2WPKH dust threshold (294 sats);
  // otherwise fold it into the fee.
  let finalFee = useFee;
  if (change >= 294) {
    outputs.push({ value: change, script: ownScript });
  } else {
    finalFee = total;
  }

  const tx = {
    version: 2,
    inputs: selected.map((u) => ({ txid: u.txid, vout: u.vout, sequence: 0xffffffff })),
    outputs,
    locktime: 0,
  };
  const witnesses = tx.inputs.map((input, idx) => {
    const sighash = bip143Sighash(tx, idx, scriptCode, selected[idx].value);
    const sig = Buffer.concat([derEncodeSig(signHash(sighash, privBytes)), Buffer.from([0x01])]);
    return Buffer.concat([varint(2), varint(sig.length), sig, varint(pub.length), pub]);
  });

  const raw = Buffer.concat([
    u32le(tx.version),
    Buffer.from([0x00, 0x01]), // segwit marker + flag
    varint(tx.inputs.length),
    ...tx.inputs.map((i) => Buffer.concat([
      Buffer.from(i.txid, "hex").reverse(), u32le(i.vout), varint(0), u32le(i.sequence),
    ])),
    varint(tx.outputs.length),
    ...tx.outputs.map(serializeOutput),
    ...witnesses,
    u32le(tx.locktime),
  ]);
  // The txid is the double-SHA256 of the witness-stripped serialization.
  const stripped = Buffer.concat([
    u32le(tx.version),
    varint(tx.inputs.length),
    ...tx.inputs.map((i) => Buffer.concat([
      Buffer.from(i.txid, "hex").reverse(), u32le(i.vout), varint(0), u32le(i.sequence),
    ])),
    varint(tx.outputs.length),
    ...tx.outputs.map(serializeOutput),
    u32le(tx.locktime),
  ]);
  const txid = Buffer.from(hash256(stripped)).reverse().toString("hex");
  return { hex: raw.toString("hex"), txid, fee: finalFee, change: change >= 294 ? change : 0, inputs: selected };
}

/* --- transaction parsing (for verify) ------------------------------------- */
export function findOpReturnScript(txJson) {
  for (const vout of txJson.vout || []) {
    const s = vout.scriptpubkey || "";
    if (s.startsWith("6a")) return s;
  }
  return null;
}
export { bytesToInt };
