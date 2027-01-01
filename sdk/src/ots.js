/**
 * @mastercoin/records — OpenTimestamps anchor mode.
 *
 * Implements the OpenTimestamps detached-proof format (the same wire
 * format as the reference implementation, opentimestamps v1) and the
 * public calendar protocol, so a records anchor root can be
 * timestamped by the public OpenTimestamps calendars: many roots are
 * aggregated into one Merkle tree and committed by a single Bitcoin
 * transaction, which makes the per-record cost effectively zero.
 *
 * What this proves: the root existed no later than the attested
 * Bitcoin block. What it does not do: it is not a Mastercoin-layer
 * transaction and carries no asset semantics — use the Class C anchor
 * (anchor()) when a record must live in the layer, and this mode when
 * a record only needs a cheap, universal existence proof.
 *
 * Verification of a completed proof needs the merkle root of the
 * attested Bitcoin block header, which the caller supplies from their
 * own node or a trusted source — the same external input the
 * reference tools require.
 */

const HEADER_MAGIC = new Uint8Array([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61,
  0x6d, 0x70, 0x73, 0x00, 0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf,
  0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]); // "\0OpenTimestamps\0\0Proof\0" + bf89e2e884e89294
const MAJOR_VERSION = 1;

const TAG_PENDING = "83dfe30d2ef90c8e";
const TAG_BITCOIN = "0588960d73d71901";
const TAG_LITECOIN = "06860d73d71901d7"; // parsed, not verified by this module

const OP_SHA256 = 0x08;
const OP_APPEND = 0xf0;
const OP_PREPEND = 0xf1;

export const DEFAULT_CALENDARS = [
  "https://alice.btc.calendar.opentimestamps.org",
  "https://bob.btc.calendar.opentimestamps.org",
  "https://finney.calendar.eternitywall.com",
];

// ---------- byte helpers ----------

export function hexToBytes(hex) {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function concatBytes(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function cmpBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function varuintBytes(value) {
  const out = [];
  let v = value;
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return new Uint8Array(out);
}

class Writer {
  constructor() {
    this.parts = [];
  }
  bytes(b) {
    this.parts.push(b);
  }
  byte(b) {
    this.parts.push(new Uint8Array([b]));
  }
  varuint(v) {
    this.parts.push(varuintBytes(v));
  }
  varbytes(b) {
    this.varuint(b.length);
    this.parts.push(b);
  }
  result() {
    return concatBytes(this.parts);
  }
}

class Reader {
  constructor(bytes) {
    this.buf = bytes;
    this.off = 0;
  }
  byte() {
    if (this.off >= this.buf.length) throw new Error("ots: truncated proof");
    return this.buf[this.off++];
  }
  bytes(n) {
    if (this.off + n > this.buf.length)
      throw new Error("ots: truncated proof");
    const out = this.buf.subarray(this.off, this.off + n);
    this.off += n;
    return out;
  }
  varuint() {
    let v = 0;
    let shift = 1;
    for (;;) {
      const b = this.byte();
      v += (b & 0x7f) * shift;
      if (!(b & 0x80)) return v;
      shift *= 128;
      if (shift > 2 ** 56) throw new Error("ots: varuint too large");
    }
  }
  varbytes(max = 100000) {
    const len = this.varuint();
    if (len > max) throw new Error("ots: varbytes too long");
    return this.bytes(len);
  }
  get done() {
    return this.off === this.buf.length;
  }
}

// ---------- ops ----------

function opKey(op) {
  return op.tag + ":" + (op.arg ? bytesToHex(op.arg) : "");
}

function serializeOp(w, op) {
  w.byte(op.tag);
  if (op.tag === OP_APPEND || op.tag === OP_PREPEND) w.varbytes(op.arg);
}

function deserializeOp(r, tag) {
  if (tag === OP_SHA256) return { tag };
  if (tag === OP_APPEND || tag === OP_PREPEND)
    return { tag, arg: r.varbytes(65536) };
  throw new Error("ots: unsupported op tag 0x" + tag.toString(16));
}

function cmpOp(a, b) {
  if (a.tag !== b.tag) return a.tag - b.tag;
  return cmpBytes(a.arg || new Uint8Array(), b.arg || new Uint8Array());
}

// ---------- attestations ----------

function attestationPayload(att) {
  const w = new Writer();
  if (att.kind === "pending") w.varbytes(new TextEncoder().encode(att.uri));
  else if (att.kind === "bitcoin" || att.kind === "litecoin")
    w.varuint(att.height);
  else return hexToBytes(att.payloadHex);
  return w.result();
}

function serializeAttestation(w, att) {
  const tag =
    att.kind === "pending"
      ? TAG_PENDING
      : att.kind === "bitcoin"
        ? TAG_BITCOIN
        : att.kind === "litecoin"
          ? TAG_LITECOIN
          : att.tagHex;
  w.bytes(hexToBytes(tag));
  w.varbytes(attestationPayload(att));
}

function deserializeAttestation(r) {
  const tagHex = bytesToHex(r.bytes(8));
  const payload = r.varbytes(100000);
  const pr = new Reader(payload);
  if (tagHex === TAG_PENDING)
    return { kind: "pending", uri: new TextDecoder().decode(pr.varbytes()) };
  if (tagHex === TAG_BITCOIN) return { kind: "bitcoin", height: pr.varuint() };
  if (tagHex === TAG_LITECOIN)
    return { kind: "litecoin", height: pr.varuint() };
  return { kind: "unknown", tagHex, payloadHex: bytesToHex(payload) };
}

function cmpAttestation(a, b) {
  const ka =
    (a.kind === "pending"
      ? TAG_PENDING
      : a.kind === "bitcoin"
        ? TAG_BITCOIN
        : a.kind === "litecoin"
          ? TAG_LITECOIN
          : a.tagHex) + bytesToHex(attestationPayload(a));
  const kb =
    (b.kind === "pending"
      ? TAG_PENDING
      : b.kind === "bitcoin"
        ? TAG_BITCOIN
        : b.kind === "litecoin"
          ? TAG_LITECOIN
          : b.tagHex) + bytesToHex(attestationPayload(b));
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

// ---------- timestamp tree ----------
// Node: { msg: Uint8Array, attestations: [att], ops: [{op, stamp}] }

function serializeTimestamp(w, node) {
  const atts = [...node.attestations].sort(cmpAttestation);
  if (!atts.length && !node.ops.length)
    throw new Error("ots: empty timestamp node");
  if (atts.length > 1)
    for (const att of atts.slice(0, -1)) {
      w.bytes(new Uint8Array([0xff, 0x00]));
      serializeAttestation(w, att);
    }
  if (!node.ops.length) {
    w.byte(0x00);
    serializeAttestation(w, atts[atts.length - 1]);
    return;
  }
  if (atts.length) {
    w.bytes(new Uint8Array([0xff, 0x00]));
    serializeAttestation(w, atts[atts.length - 1]);
  }
  const ops = [...node.ops].sort((x, y) => cmpOp(x.op, y.op));
  for (const entry of ops.slice(0, -1)) {
    w.byte(0xff);
    serializeOp(w, entry.op);
    serializeTimestamp(w, entry.stamp);
  }
  const last = ops[ops.length - 1];
  serializeOp(w, last.op);
  serializeTimestamp(w, last.stamp);
}

export function createOts({ sha256Hex }) {
  if (typeof sha256Hex !== "function")
    throw new Error("ots: a sha256Hex function is required");

  async function sha256(bytes) {
    return hexToBytes(await sha256Hex(bytes));
  }

  async function applyOp(op, msg) {
    if (op.tag === OP_APPEND) return concatBytes([msg, op.arg]);
    if (op.tag === OP_PREPEND) return concatBytes([op.arg, msg]);
    if (op.tag === OP_SHA256) return sha256(msg);
    throw new Error("ots: unsupported op");
  }

  async function deserializeTimestamp(r, initialMsg) {
    const node = { msg: initialMsg, attestations: [], ops: [] };
    const doTag = async (tag) => {
      if (tag === 0x00) {
        node.attestations.push(deserializeAttestation(r));
      } else {
        const op = deserializeOp(r, tag);
        const result = await applyOp(op, node.msg);
        const stamp = await deserializeTimestamp(r, result);
        node.ops.push({ op, stamp });
      }
    };
    let tag = r.byte();
    while (tag === 0xff) {
      await doTag(r.byte());
      tag = r.byte();
    }
    await doTag(tag);
    return node;
  }

  function mergeInto(target, source) {
    for (const att of source.attestations) {
      const key = cmpAttestationKey(att);
      if (!target.attestations.some((a) => cmpAttestationKey(a) === key))
        target.attestations.push(att);
    }
    for (const entry of source.ops) {
      const existing = target.ops.find(
        (e) => opKey(e.op) === opKey(entry.op),
      );
      if (existing) mergeInto(existing.stamp, entry.stamp);
      else target.ops.push(entry);
    }
  }

  function cmpAttestationKey(att) {
    return (
      (att.kind === "pending"
        ? TAG_PENDING
        : att.kind === "bitcoin"
          ? TAG_BITCOIN
          : att.kind === "litecoin"
            ? TAG_LITECOIN
            : att.tagHex) +
      ":" +
      bytesToHex(attestationPayload(att))
    );
  }

  function serializeDetached(fileDigest, tree) {
    const w = new Writer();
    w.bytes(HEADER_MAGIC);
    w.byte(MAJOR_VERSION);
    w.byte(OP_SHA256);
    w.bytes(fileDigest);
    serializeTimestamp(w, tree);
    return w.result();
  }

  async function parseDetached(proofBytes) {
    const r = new Reader(proofBytes);
    const magic = r.bytes(HEADER_MAGIC.length);
    if (cmpBytes(magic, HEADER_MAGIC) !== 0)
      throw new Error("ots: bad magic — not an OpenTimestamps proof");
    const major = r.byte();
    if (major !== MAJOR_VERSION)
      throw new Error("ots: unsupported proof version " + major);
    const hashOp = r.byte();
    if (hashOp !== OP_SHA256)
      throw new Error("ots: unsupported file hash op 0x" + hashOp.toString(16));
    const fileDigest = r.bytes(32);
    const tree = await deserializeTimestamp(r, fileDigest);
    if (!r.done) throw new Error("ots: trailing bytes in proof");
    return { fileDigest, tree };
  }

  function collectAttestations(node, out = []) {
    for (const att of node.attestations) out.push({ att, msg: node.msg });
    for (const entry of node.ops) collectAttestations(entry.stamp, out);
    return out;
  }

  // ---------- public API ----------

  /**
   * Timestamp a 32-byte anchor root with the public calendars.
   * Returns a detached proof (base64) whose attestations start as
   * "pending" and complete once a calendar's aggregation is anchored
   * in a Bitcoin block — call upgradeTimestamp() later to complete it.
   */
  async function timestampRoot(rootHex, opts = {}) {
    const calendars = opts.calendars || DEFAULT_CALENDARS;
    const fetchImpl = opts.fetchImpl || fetch;
    const root = hexToBytes(rootHex);
    if (root.length !== 32) throw new Error("ots: root must be 32 bytes");

    // Privacy nonce, as in the reference client: the calendars only
    // ever see sha256(root || nonce), never the root itself.
    const nonce = new Uint8Array(16);
    crypto.getRandomValues(nonce);
    const appended = concatBytes([root, nonce]);
    const submitted = await sha256(appended);

    const combined = { msg: submitted, attestations: [], ops: [] };
    const answered = [];
    const errors = [];
    for (const calendar of calendars) {
      try {
        const res = await fetchImpl(calendar.replace(/\/$/, "") + "/digest", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            Accept: "application/vnd.opentimestamps.v1",
          },
          body: submitted,
        });
        if (!res.ok) throw new Error("calendar HTTP " + res.status);
        const body = new Uint8Array(await res.arrayBuffer());
        const tree = await deserializeTimestamp(new Reader(body), submitted);
        mergeInto(combined, tree);
        answered.push(calendar);
      } catch (e) {
        errors.push(calendar + ": " + e.message);
      }
    }
    if (!answered.length)
      throw new Error(
        "ots: no calendar accepted the submission (" + errors.join("; ") + ")",
      );

    const tree = {
      msg: root,
      attestations: [],
      ops: [
        {
          op: { tag: OP_APPEND, arg: nonce },
          stamp: {
            msg: appended,
            attestations: [],
            ops: [{ op: { tag: OP_SHA256 }, stamp: combined }],
          },
        },
      ],
    };
    const proof = serializeDetached(root, tree);
    return {
      proof: bytesToB64(proof),
      submittedDigest: bytesToHex(submitted),
      calendars: answered,
    };
  }

  /** Summarize a detached proof: which attestations it carries. */
  async function parseTimestamp(proofB64) {
    const { fileDigest, tree } = await parseDetached(b64ToBytes(proofB64));
    const found = collectAttestations(tree).map(({ att, msg }) => ({
      ...att,
      atDigest: bytesToHex(msg),
    }));
    return {
      root: bytesToHex(fileDigest),
      attestations: found,
      complete: found.some((a) => a.kind === "bitcoin"),
      pending: found.filter((a) => a.kind === "pending").length,
    };
  }

  /**
   * Ask the calendars to complete pending attestations. Returns the
   * (possibly unchanged) proof plus whether any Bitcoin attestation
   * is now present.
   */
  async function upgradeTimestamp(proofB64, opts = {}) {
    const fetchImpl = opts.fetchImpl || fetch;
    const { fileDigest, tree } = await parseDetached(b64ToBytes(proofB64));
    const pendings = [];
    (function walk(node) {
      for (const att of node.attestations)
        if (att.kind === "pending") pendings.push({ node, att });
      for (const entry of node.ops) walk(entry.stamp);
    })(tree);
    let upgraded = 0;
    for (const { node, att } of pendings) {
      try {
        const url =
          att.uri.replace(/\/$/, "") + "/timestamp/" + bytesToHex(node.msg);
        const res = await fetchImpl(url, {
          headers: { Accept: "application/vnd.opentimestamps.v1" },
        });
        if (!res.ok) continue;
        const body = new Uint8Array(await res.arrayBuffer());
        const newer = await deserializeTimestamp(new Reader(body), node.msg);
        const before = node.attestations.length + node.ops.length;
        mergeInto(node, newer);
        if (node.attestations.length + node.ops.length !== before) upgraded++;
      } catch {
        /* calendar unreachable or not yet anchored — stays pending */
      }
    }
    const proof = serializeDetached(fileDigest, tree);
    const summary = await parseTimestamp(bytesToB64(proof));
    return { proof: bytesToB64(proof), upgraded, ...summary };
  }

  /**
   * Verify a completed proof for a root against the merkle root of
   * the attested Bitcoin block header (caller-supplied, from their
   * own node or a trusted source).
   */
  async function verifyTimestamp(proofB64, rootHex, opts = {}) {
    const { fileDigest, tree } = await parseDetached(b64ToBytes(proofB64));
    if (bytesToHex(fileDigest) !== bytesToHex(hexToBytes(rootHex)))
      return { valid: false, reason: "proof is for a different root" };
    const found = collectAttestations(tree);
    const bitcoin = found.filter((f) => f.att.kind === "bitcoin");
    if (!bitcoin.length)
      return {
        valid: false,
        pending: true,
        reason: "no Bitcoin attestation yet — proof still pending",
      };
    if (!opts.blockMerkleRoot)
      return {
        valid: false,
        reason:
          "a blockMerkleRoot for height " +
          bitcoin[0].att.height +
          " is required to verify",
        height: bitcoin[0].att.height,
      };
    const expected = bytesToHex(hexToBytes(opts.blockMerkleRoot));
    for (const f of bitcoin) {
      if (bytesToHex(f.msg) === expected)
        return { valid: true, height: f.att.height };
    }
    return {
      valid: false,
      reason: "attested digest does not match the block merkle root",
      height: bitcoin[0].att.height,
    };
  }

  return {
    timestampRoot,
    parseTimestamp,
    upgradeTimestamp,
    verifyTimestamp,
    _internals: {
      serializeDetached,
      parseDetached,
      collectAttestations,
      hexToBytes,
      bytesToHex,
    },
  };
}

// ---------- base64 ----------

function bytesToB64(bytes) {
  if (typeof Buffer !== "undefined")
    return Buffer.from(bytes).toString("base64");
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64ToBytes(b64) {
  if (typeof Buffer !== "undefined")
    return new Uint8Array(Buffer.from(b64, "base64"));
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
