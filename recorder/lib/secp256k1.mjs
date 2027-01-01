/* Pure-JS secp256k1 ECDSA with RFC 6979 deterministic nonces (BigInt).
 * Zero dependencies. Correctness is pinned by test vectors in
 * recorder/test/ — including a full signed-transaction vector produced
 * by an independent reference implementation (bitcoinjs-lib).
 */
import { createHash, createHmac } from "node:crypto";

export const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
export const G = {
  x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
};

export const sha256 = (data) => createHash("sha256").update(data).digest();
export const sha256Hex = (data) => sha256(data).toString("hex");

export function bytesToInt(bytes) {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

export function intToBytes(v, len = 32) {
  const out = Buffer.alloc(len);
  let x = v;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  if (x !== 0n) throw new Error("integer does not fit in " + len + " bytes");
  return out;
}

const mod = (a, m = P) => ((a % m) + m) % m;

function modInv(a, m = P) {
  // Extended Euclidean algorithm.
  let [oldR, r] = [mod(a, m), m];
  let [oldS, s] = [1n, 0n];
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  if (oldR !== 1n) throw new Error("no modular inverse");
  return mod(oldS, m);
}

export function pointAdd(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  let lambda;
  if (a.x === b.x) {
    if (mod(a.y + b.y) === 0n) return null; // a = -b
    lambda = mod(3n * a.x * a.x * modInv(2n * a.y));
  } else {
    lambda = mod((b.y - a.y) * modInv(b.x - a.x));
  }
  const x = mod(lambda * lambda - a.x - b.x);
  const y = mod(lambda * (a.x - x) - a.y);
  return { x, y };
}

export function pointMul(k, point = G) {
  let scalar = mod(k, N);
  let result = null;
  let addend = point;
  while (scalar > 0n) {
    if (scalar & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    scalar >>= 1n;
  }
  return result;
}

export function pubkeyFromPriv(privBytes) {
  const d = bytesToInt(privBytes);
  if (d === 0n || d >= N) throw new Error("invalid private key");
  const pt = pointMul(d);
  const prefix = pt.y % 2n === 0n ? 0x02 : 0x03;
  return Buffer.concat([Buffer.from([prefix]), intToBytes(pt.x)]);
}

/* RFC 6979 deterministic nonce generation (HMAC-SHA256), section 3.2.
 * `hash` is the 32-byte message hash; bits2octets reduces it mod n. */
export function rfc6979Nonce(privBytes, hash) {
  const x = Buffer.from(privBytes);
  let h1 = intToBytes(mod(bytesToInt(hash), N));
  let v = Buffer.alloc(32, 0x01);
  let k = Buffer.alloc(32, 0x00);
  const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
  k = hmac(k, Buffer.concat([v, Buffer.from([0x00]), x, h1]));
  v = hmac(k, v);
  k = hmac(k, Buffer.concat([v, Buffer.from([0x01]), x, h1]));
  v = hmac(k, v);
  for (;;) {
    v = hmac(k, v);
    const candidate = bytesToInt(v);
    if (candidate >= 1n && candidate < N) return candidate;
    k = hmac(k, Buffer.concat([v, Buffer.from([0x00])]));
    v = hmac(k, v);
  }
}

/** Sign a 32-byte hash. Returns { r, s } with s low-S normalized (BIP 62). */
export function signHash(hash, privBytes) {
  const d = bytesToInt(privBytes);
  if (d === 0n || d >= N) throw new Error("invalid private key");
  const z = mod(bytesToInt(hash), N);
  const k = rfc6979Nonce(privBytes, hash);
  const rPoint = pointMul(k);
  const r = mod(rPoint.x, N);
  if (r === 0n) throw new Error("degenerate signature (r = 0)");
  let s = mod(modInv(k, N) * (z + r * d), N);
  if (s === 0n) throw new Error("degenerate signature (s = 0)");
  if (s > N / 2n) s = N - s;
  return { r, s };
}

export function verifySig(hash, sig, pubkeyCompressed) {
  const pub = decompress(pubkeyCompressed);
  const z = mod(bytesToInt(hash), N);
  const w = modInv(sig.s, N);
  const u1 = mod(z * w, N);
  const u2 = mod(sig.r * w, N);
  const pt = pointAdd(pointMul(u1), pointMul(u2, pub));
  if (pt === null) return false;
  return mod(pt.x, N) === sig.r;
}

export function decompress(pubkeyCompressed) {
  const bytes = Buffer.from(pubkeyCompressed);
  if (bytes.length !== 33 || (bytes[0] !== 0x02 && bytes[0] !== 0x03)) {
    throw new Error("expected 33-byte compressed public key");
  }
  const x = bytesToInt(bytes.subarray(1));
  // y^2 = x^3 + 7 (mod p); p % 4 == 3, so y = (x^3+7)^((p+1)/4)
  const ySq = mod(x * x * x + 7n);
  let y = modPow(ySq, (P + 1n) / 4n, P);
  if (mod(y * y) !== ySq) throw new Error("invalid public key point");
  if (Number(y % 2n) !== (bytes[0] & 1)) y = P - y;
  return { x, y };
}

function modPow(base, exp, m) {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

export function derEncodeSig({ r, s }) {
  const enc = (v) => {
    let b = intToBytes(v, Math.max(1, Math.ceil(v.toString(16).length / 2)));
    // Trim leading zeros, then re-pad if the top bit would imply negative.
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    b = b.subarray(i);
    if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
    return Buffer.concat([Buffer.from([0x02, b.length]), b]);
  };
  const body = Buffer.concat([enc(r), enc(s)]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}
