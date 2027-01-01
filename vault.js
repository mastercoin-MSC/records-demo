/* Mastercoin — real in-browser cryptography (zero build step, zero network).
 * Pure-JS SHA-256 + RFC 9162 Merkle proofs + DCAN v1 (65B) inside Bitcoin Class C OP_RETURN (75B)
 * + WebCrypto AES-256-GCM, ECDSA P-256 signing, and ECDH P-256 key re-wrapping.
 */
(function (root) {
  "use strict";

  const DOMAIN = "mastercoin-record-vault/v1";
  const LEAF_DOMAIN = "mastercoin-record-vault/v1\x00attr\x00";
  const MERKLE_LEAF_PREFIX = "\x00sj-chain-hash-v1\n";
  const MAX_WINDOW = 50000;
  const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const te = new TextEncoder();

  const RECORD_TEMPLATES = {
    home_deed: [
      ["record_kind", "home_deed"],
      ["property_address", "412 Oakwood Ave"],
      ["parcel_id", "OAK-412-8831"],
      ["title_status", "clear"],
      ["owner_verified", "true"],
      ["owner_ssn", "XXX-XX-4821 (Local Encrypted Only)"],
    ],
    homeowners_policy: [
      ["record_kind", "homeowners_policy"],
      ["insurer", "Acme Home Insurance"],
      ["policy_number", "ACM-412-98412 (Private)"],
      ["insured", "true"],
      ["coverage_type", "Dwelling & liability — replacement cost"],
      ["coverage_usd", "$850,000"],
      ["active_from", "Dec 2025"],
      ["active_through", "Dec 2027"],
    ],
    hvac_warranty_escrow: [
      ["record_kind", "hvac_warranty_escrow"],
      ["provider", "Premier Home Services"],
      ["coverage_type", "Parts & labor — full system"],
      ["coverage_years", "10-year transferable"],
      ["coverage_start", "Nov 12, 2026"],
      ["coverage_end", "Nov 12, 2036"],
      ["escrow_usd", "$14,500"],
      ["milestone_count", "3"],
      ["escrow_security", "2-of-3 non-custodial + certified arbiter surety bond"],
    ],
  };

  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    const clean = String(hex || "").trim().toLowerCase().replace(/^0x/, "");
    if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
      throw new Error("invalid hex");
    }
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function concatBytes(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  function u32be(n) {
    return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
  }

  function u64be(n) {
    const v = BigInt(n);
    const out = new Uint8Array(8);
    for (let i = 7; i >= 0; i--) {
      out[i] = Number((v >> BigInt((7 - i) * 8)) & 0xffn);
    }
    return out;
  }

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Bytes(data) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ]);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const bitLen = bytes.length * 8;
    const withPad = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    withPad.set(bytes);
    withPad[bytes.length] = 0x80;
    const view = new DataView(withPad.buffer);
    view.setUint32(withPad.length - 4, bitLen >>> 0, false);
    view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000), false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    for (let i = 0; i < withPad.length; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => ov.setUint32(idx * 4, val, false));
    return out;
  }

  function sha256Hex(data) {
    const bytes = typeof data === "string" ? te.encode(data) : data;
    return bytesToHex(sha256Bytes(bytes));
  }

  function isCanonicalHex64(s) {
    return typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
  }

  function ductorMerkleSplit(count) {
    let n = count - 1;
    let bitLen = 0;
    while (n > 0) {
      bitLen++;
      n >>= 1;
    }
    return 1 << (bitLen - 1);
  }

  function ductorMerkleLeaf(chainHash) {
    if (!isCanonicalHex64(chainHash)) {
      throw new Error("chain_hash must be 64 lowercase hex characters");
    }
    return sha256Bytes(concatBytes([te.encode(MERKLE_LEAF_PREFIX), te.encode(chainHash)]));
  }

  function ductorMerkleNode(left, right) {
    return sha256Bytes(concatBytes([new Uint8Array([0x01]), left, right]));
  }

  function merkleRootFromLeaves(leaves) {
    if (leaves.length === 1) return leaves[0];
    const k = ductorMerkleSplit(leaves.length);
    return ductorMerkleNode(
      merkleRootFromLeaves(leaves.slice(0, k)),
      merkleRootFromLeaves(leaves.slice(k))
    );
  }

  function merklePathFromLeaves(leaves, index) {
    if (leaves.length === 1) return [];
    const k = ductorMerkleSplit(leaves.length);
    if (index < k) {
      const p = merklePathFromLeaves(leaves.slice(0, k), index);
      p.push(bytesToHex(merkleRootFromLeaves(leaves.slice(k))));
      return p;
    }
    const p = merklePathFromLeaves(leaves.slice(k), index - k);
    p.push(bytesToHex(merkleRootFromLeaves(leaves.slice(0, k))));
    return p;
  }

  function merklePathRoot(index, count, leaf, path) {
    if (count === 0 || count > MAX_WINDOW) throw new Error("invalid witness window count");
    if (index >= count) throw new Error("leaf is outside the witness window");
    if (count === 1 && path.length === 0) return leaf;
    if (count === 1 || path.length === 0) throw new Error("invalid receipt Merkle path length");
    const last = path.length - 1;
    const sibHex = path[last];
    if (!isCanonicalHex64(sibHex)) throw new Error("invalid receipt Merkle sibling hash");
    const sibling = hexToBytes(sibHex);
    const k = ductorMerkleSplit(count);
    if (index < k) {
      const inner = merklePathRoot(index, k, leaf, path.slice(0, last));
      return ductorMerkleNode(inner, sibling);
    }
    const inner = merklePathRoot(index - k, count - k, leaf, path.slice(0, last));
    return ductorMerkleNode(sibling, inner);
  }

  function profileDigest(domain) {
    return sha256Bytes(te.encode(domain)).subarray(0, 16);
  }

  function saltedChainHash(index, salt, name, value) {
    const nameBytes = te.encode(name);
    const valueBytes = te.encode(value);
    return sha256Hex(concatBytes([
      te.encode(LEAF_DOMAIN),
      u32be(index),
      salt,
      u32be(nameBytes.length),
      nameBytes,
      u32be(valueBytes.length),
      valueBytes,
    ]));
  }

  function encodeDcan(anchor) {
    const out = new Uint8Array(65);
    out.set([0x44, 0x43, 0x41, 0x4e, 0x01], 0);
    out.set(u64be(anchor.epochSeq), 5);
    out.set(u32be(anchor.entryCount), 13);
    out.set(anchor.merkleRoot, 17);
    out.set(anchor.profileDigest, 49);
    return out;
  }

  function decodeDcan(bytes) {
    if (bytes.length !== 65) throw new Error("expected 65-byte DCAN payload");
    if (bytes[0] !== 0x44 || bytes[1] !== 0x43 || bytes[2] !== 0x41 || bytes[3] !== 0x4e) {
      throw new Error("invalid DCAN magic");
    }
    if (bytes[4] !== 1) throw new Error("unsupported DCAN version " + bytes[4]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const epochSeq = view.getBigUint64(5, false);
    const entryCount = view.getUint32(13, false);
    const merkleRoot = bytes.subarray(17, 49);
    const profile = bytes.subarray(49, 65);
    if (epochSeq === 0n) throw new Error("DCAN epoch_seq must be >= 1");
    if (entryCount === 0 || entryCount > MAX_WINDOW) {
      throw new Error("DCAN entry_count outside 1..=50000");
    }
    if (merkleRoot.every((b) => b === 0)) throw new Error("DCAN merkle_root must be non-zero");
    if (profile.every((b) => b === 0)) throw new Error("DCAN profile_digest must be non-zero");
    return { epochSeq, entryCount, merkleRoot, profileDigest: profile };
  }

  function wrapClassC(dcanBytes) {
    const pushed = new Uint8Array(8 + dcanBytes.length);
    pushed.set([0x6f, 0x6d, 0x6e, 0x69, 0x00, 0x00, 0x00, 0xc8], 0);
    pushed.set(dcanBytes, 8);
    const script = new Uint8Array(2 + pushed.length);
    script[0] = 0x6a;
    script[1] = pushed.length;
    script.set(pushed, 2);
    return script;
  }

  function unwrapAnchorHex(anchorHex) {
    let bytes = hexToBytes(anchorHex);
    if (bytes.length >= 10 && bytes[0] === 0x6a) {
      if (bytes.length > 83) throw new Error("OP_RETURN exceeds 83-byte relay limit");
      const pushLen = bytes[1];
      if (2 + pushLen !== bytes.length) throw new Error("OP_RETURN push length mismatch");
      const pushed = bytes.subarray(2);
      if (pushed.length < 8 || pushed[0] !== 0x6f || pushed[1] !== 0x6d || pushed[2] !== 0x6e || pushed[3] !== 0x69) {
        throw new Error("OP_RETURN missing omni Class C prefix");
      }
      if (pushed[4] !== 0 || pushed[5] !== 0 || pushed[6] !== 0 || pushed[7] !== 0xc8) {
        throw new Error("expected Omni AnyData header");
      }
      bytes = pushed.subarray(8);
    }
    return decodeDcan(bytes);
  }

  function decodeOpReturnSegments(opReturnHex) {
    const decoded = unwrapAnchorHex(opReturnHex);
    const h = String(opReturnHex).toLowerCase();
    return {
      totalBytes: h.length / 2,
      epochSeq: decoded.epochSeq.toString(),
      entryCount: decoded.entryCount,
      merkleRootHex: bytesToHex(decoded.merkleRoot),
      profileDigestHex: bytesToHex(decoded.profileDigest),
      segments: [
        { id: "op", label: "OP_RETURN + Push (2B)", short: "OP_RETURN", hex: h.slice(0, 4), color: "seg-op", detail: "Bitcoin scriptPubKey: 0x6a (OP_RETURN) + 0x4b (73-byte push)." },
        { id: "omni", label: "Omni / MSC Class C (4B)", short: "Omni/MSC", hex: h.slice(4, 12), color: "seg-omni", detail: "ASCII 'omni' (6f6d6e69) — Mastercoin Class C Bitcoin L1 prefix." },
        { id: "hdr", label: "AnyData Header (4B)", short: "AnyData", hex: h.slice(12, 20), color: "seg-hdr", detail: "Tx type 200 (0x000000c8) — zero-toll Mastercoin data commitment." },
        { id: "dcan", label: "DCAN Magic (4B)", short: "DCAN", hex: h.slice(20, 28), color: "seg-dcan", detail: "ASCII 'DCAN' (4443414e) — Ductor Anchor commitment envelope." },
        { id: "ver", label: "Version (1B)", short: "v1", hex: h.slice(28, 30), color: "seg-ver", detail: "DCAN format version 0x01." },
        { id: "meta", label: "Epoch + Count (12B)", short: "Epoch/Cnt", hex: h.slice(30, 54), color: "seg-meta", detail: "epoch_seq=" + decoded.epochSeq.toString() + " (8B u64be) + entry_count=" + decoded.entryCount + " (4B u32be)." },
        { id: "root", label: "SHA-256 Record Root (32B)", short: "32B Merkle Root", hex: h.slice(54, 118), color: "seg-root", detail: "RFC 9162 salted SHA-256 Merkle root committing all encrypted record attributes." },
        { id: "prof", label: "Vault Commitment (16B)", short: "16B Profile", hex: h.slice(118, 150), color: "seg-prof", detail: "Domain commitment: SHA-256('mastercoin-record-vault/v1')[0..16]." },
      ],
    };
  }

  function randomBytes(n) {
    const out = new Uint8Array(n);
    crypto.getRandomValues(out);
    return out;
  }

  async function deriveAesKey(passphrase, salt) {
    const base = await crypto.subtle.importKey(
      "raw",
      te.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptRecord(plaintextObj, passphrase) {
    if (!passphrase || passphrase.length < 8) {
      throw new Error("passphrase must be at least 8 characters");
    }
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveAesKey(passphrase, salt);
    const pt = te.encode(JSON.stringify(plaintextObj));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt));
    return {
      alg: "AES-256-GCM",
      kdf: "PBKDF2-SHA-256",
      iterations: 100000,
      salt_hex: bytesToHex(salt),
      iv_hex: bytesToHex(iv),
      ciphertext_hex: bytesToHex(ct),
    };
  }

  function defaultAttributes(kind, overrides) {
    const base = RECORD_TEMPLATES[kind];
    if (!base) throw new Error("unknown record kind");
    return base.map(([name, value]) => {
      const over = overrides && overrides[name] != null ? String(overrides[name]) : value;
      return { name, value: over };
    });
  }

  async function createLocalRecord(opts) {
    const kind = opts.kind || "homeowners_policy";
    const attrs = defaultAttributes(kind, opts.overrides || {});
    const salts = attrs.map(() => randomBytes(32));
    const leaves = attrs.map((a, i) => ({
      index: i,
      name: a.name,
      value: a.value,
      salt: salts[i],
      salt_hex: bytesToHex(salts[i]),
      chain_hash: saltedChainHash(i, salts[i], a.name, a.value),
    }));
    const encrypted = await encryptRecord(
      { kind, attributes: attrs, note: "synthetic-demo-record" },
      opts.passphrase
    );
    return {
      kind,
      attributes: attrs,
      leaves,
      encrypted,
      legalHold: false,
      holdId: "",
      vaultStatus: "active",
    };
  }

  function sealAnchor(record, epochSeq) {
    const hashes = record.leaves.map((l) => l.chain_hash);
    const leafHashes = hashes.map(ductorMerkleLeaf);
    const root = merkleRootFromLeaves(leafHashes);
    const digest = profileDigest(DOMAIN);
    const anchor = {
      epochSeq: epochSeq || 1,
      entryCount: hashes.length,
      merkleRoot: root,
      profileDigest: digest,
    };
    const dcan = encodeDcan(anchor);
    const script = wrapClassC(dcan);
    record.anchor = {
      domain: DOMAIN,
      epoch_seq: String(anchor.epochSeq),
      entry_count: anchor.entryCount,
      merkle_root_hex: bytesToHex(root),
      profile_digest_hex: bytesToHex(digest),
      anchor_hex: bytesToHex(dcan),
      op_return_hex: bytesToHex(script),
      property_vault: {
        status: record.vaultStatus,
        legal_hold: record.legalHold,
        hold_id: record.holdId || "",
      },
    };
    record.paths = hashes.map((_, i) => merklePathFromLeaves(leafHashes, i));
    return record.anchor;
  }

  function sealCombinedVaultAnchor(recordList, epochSeq) {
    const roots = recordList.map((r) => {
      if (!r.anchor) sealAnchor(r, epochSeq);
      return r.anchor.merkle_root_hex;
    });
    const leafHashes = roots.map(ductorMerkleLeaf);
    const combinedRoot = merkleRootFromLeaves(leafHashes);
    const digest = profileDigest(DOMAIN);
    const anchor = {
      epochSeq: epochSeq || 1,
      entryCount: recordList.reduce((acc, r) => acc + r.leaves.length, 0),
      merkleRoot: combinedRoot,
      profileDigest: digest,
    };
    const dcan = encodeDcan(anchor);
    const script = wrapClassC(dcan);
    return {
      domain: DOMAIN,
      epoch_seq: String(anchor.epochSeq),
      entry_count: anchor.entryCount,
      record_count: recordList.length,
      merkle_root_hex: bytesToHex(combinedRoot),
      profile_digest_hex: bytesToHex(digest),
      anchor_hex: bytesToHex(dcan),
      op_return_hex: bytesToHex(script),
    };
  }

  function exportSelectiveProof(record, attributeName) {
    if (!record.anchor) throw new Error("seal the vault before exporting a proof");
    const leaf = record.leaves.find((l) => l.name === attributeName);
    if (!leaf) throw new Error("unknown attribute for selective disclosure: " + attributeName);
    return {
      schema: "mastercoin-record-vault-proof/v1",
      domain: DOMAIN,
      anchor_hex: record.anchor.anchor_hex,
      op_return_hex: record.anchor.op_return_hex,
      count: record.leaves.length,
      path: record.paths[leaf.index].slice(),
      legal_hold: !!record.legalHold,
      hold_id: record.holdId || "",
      vault_status: record.vaultStatus,
      disclosed: {
        index: leaf.index,
        name: leaf.name,
        value: leaf.value,
        salt_hex: leaf.salt_hex,
      },
    };
  }

  function verifyProofBundle(bundle) {
    const fail = (state, error, extra) => Object.assign({
      state,
      valid: false,
      domain: bundle && bundle.domain ? bundle.domain : "",
      root_hex: "",
      error,
    }, extra || {});
    try {
      if (!bundle || typeof bundle !== "object") return fail("TAMPERED", "missing proof bundle");
      const domain = String(bundle.domain || DOMAIN);
      const anchorHex = bundle.op_return_hex || bundle.anchor_hex;
      const decoded = unwrapAnchorHex(anchorHex);
      const rootHex = bytesToHex(decoded.merkleRoot);
      const expectedProf = bytesToHex(profileDigest(domain));
      if (bytesToHex(decoded.profileDigest) !== expectedProf) {
        return fail("TAMPERED", "DCAN profile_digest mismatch", { domain, root_hex: rootHex });
      }
      const disclosed = bundle.disclosed;
      if (!disclosed || typeof disclosed !== "object") {
        return fail("TAMPERED", "missing disclosed attribute", { domain, root_hex: rootHex });
      }
      const index = Number(disclosed.index);
      const count = Number(bundle.count);
      if (count !== decoded.entryCount) {
        return fail("TAMPERED", "proof count does not match DCAN entry_count", { domain, root_hex: rootHex });
      }
      const salt = hexToBytes(disclosed.salt_hex);
      if (salt.length !== 32 || salt.every((b) => b === 0)) {
        return fail("TAMPERED", "salt_hex must be 32 non-zero bytes", { domain, root_hex: rootHex });
      }
      const chain = saltedChainHash(index, salt, String(disclosed.name), String(disclosed.value));
      const leaf = ductorMerkleLeaf(chain);
      const computed = merklePathRoot(index, count, leaf, bundle.path || []);
      if (bytesToHex(computed) !== rootHex) {
        return fail("TAMPERED", "RFC 9162 Merkle root mismatch", { domain, root_hex: rootHex });
      }
      if (bundle.legal_hold) {
        return {
          state: "LEGAL-HOLD",
          valid: true,
          domain,
          root_hex: rootHex,
          error: "",
          hold_id: bundle.hold_id || "",
        };
      }
      return { state: "PASS", valid: true, domain, root_hex: rootHex, error: "" };
    } catch (err) {
      return fail("TAMPERED", err && err.message ? err.message : String(err));
    }
  }

  /* --- WebCrypto ECDSA P-256 & ECDH P-256 Extensions --- */

  function hashToMsc1Address(bytes) {
    const h = sha256Bytes(bytes);
    let body = "msc1q";
    for (let i = 0; i < 38; i++) {
      body += BECH32_CHARSET[h[i % h.length] & 31];
    }
    return body;
  }

  async function generateSigningIdentity() {
    const kp = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"]
    );
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    return {
      keyPair: kp,
      pubHex: bytesToHex(rawPub),
      fingerprint: sha256Hex(rawPub).slice(0, 16),
      address: hashToMsc1Address(rawPub),
    };
  }

  async function generateBuyerIdentity() {
    const kp = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveKey"]
    );
    const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    return {
      keyPair: kp,
      pubHex: bytesToHex(rawPub),
      fingerprint: sha256Hex(rawPub).slice(0, 16),
      address: hashToMsc1Address(rawPub),
    };
  }

  async function signObject(identity, obj) {
    const canonical = JSON.stringify(obj);
    const sig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, identity.keyPair.privateKey, te.encode(canonical))
    );
    return { canonical, sigHex: bytesToHex(sig) };
  }

  async function verifyObject(identity, obj, sigHex) {
    const canonical = JSON.stringify(obj);
    return crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      identity.keyPair.publicKey,
      hexToBytes(sigHex),
      te.encode(canonical)
    );
  }

  async function transferRecordBundle(opts) {
    const { records, legalHold, holdId, buyer, ownerSigner, prevEpochSeq } = opts;
    if (legalHold) {
      return {
        ok: false,
        state: "VETOED",
        reason: "Legal Hold Fence Active (" + (holdId || "LH-412") + ") — bundle key re-wrap and ownership transfer hard-vetoed.",
      };
    }
    // Generate ephemeral ECDH P-256 keypair and derive AES-256-GCM wrapping key to Buyer's public key
    const ephem = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const wrapKey = await crypto.subtle.deriveKey(
      { name: "ECDH", public: buyer.keyPair.publicKey },
      ephem.privateKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"]
    );
    const bundleKey = randomBytes(32);
    const iv = randomBytes(12);
    const wrappedKey = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, bundleKey));
    const ephemPub = new Uint8Array(await crypto.subtle.exportKey("raw", ephem.publicKey));

    // Chain new DCAN v1 transfer anchor committing previous root + buyer address + wrapped key hash
    const nextEpoch = (prevEpochSeq || 1) + 1;
    const transferCommitment = sha256Bytes(concatBytes([
      te.encode("mastercoin-record-vault/transfer/v1\x00"),
      te.encode(buyer.address),
      wrappedKey,
      te.encode(records.map((r) => r.anchor.merkle_root_hex).join(":")),
    ]));
    const dcan = encodeDcan({
      epochSeq: nextEpoch,
      entryCount: records.length,
      merkleRoot: transferCommitment,
      profileDigest: profileDigest(DOMAIN),
    });
    const opReturn = wrapClassC(dcan);
    const receiptPayload = {
      schema: "mastercoin-transfer-bundle/v1",
      buyer_address: buyer.address,
      epoch_seq: nextEpoch,
      wrapped_key_sha256: sha256Hex(wrappedKey),
      op_return_hex: bytesToHex(opReturn),
    };
    const signed = await signObject(ownerSigner, receiptPayload);

    return {
      ok: true,
      state: "TRANSFERRED",
      epochSeq: nextEpoch,
      buyerAddress: buyer.address,
      ephemPubHex: bytesToHex(ephemPub),
      wrappedKeyHex: bytesToHex(wrappedKey),
      ivHex: bytesToHex(iv),
      opReturnHex: bytesToHex(opReturn),
      transferRootHex: bytesToHex(transferCommitment),
      signatureHex: signed.sigHex,
    };
  }

  async function mintAgentToken(opts) {
    const { allowedFields, ttlMinutes, signer, vaultRootHex } = opts;
    const now = Date.now();
    const exp = now + (ttlMinutes || 15) * 60 * 1000;
    const tokenId = "cap_" + bytesToHex(randomBytes(8));
    const payload = {
      schema: "mastercoin-agent-cap/v1",
      token_id: tokenId,
      vault_root: vaultRootHex,
      allowed_fields: allowedFields.slice(),
      issued_at: now,
      expires_at: exp,
    };
    const signed = await signObject(signer, payload);
    return {
      payload,
      signatureHex: signed.sigHex,
      signer,
    };
  }

  async function evaluateAgentQuery(opts) {
    const { token, field, revokedSet, resolveField } = opts;
    if (!token) {
      return { ok: false, state: "DENIED", reason: "No active AI capability token minted." };
    }
    if (revokedSet.has(token.payload.token_id)) {
      return { ok: false, state: "REVOKED", reason: "Token " + token.payload.token_id + " has been revoked — fail-closed." };
    }
    if (Date.now() > token.payload.expires_at) {
      return { ok: false, state: "EXPIRED", reason: "Capability token expired." };
    }
    const sigOk = await verifyObject(token.signer, token.payload, token.signatureHex);
    if (!sigOk) {
      return { ok: false, state: "TAMPERED", reason: "Invalid ECDSA P-256 token signature." };
    }
    if (!token.payload.allowed_fields.includes(field)) {
      return { ok: false, state: "DENIED", reason: "Out of Scope: '" + field + "' is not in allowed_fields whitelist." };
    }
    const resolved = resolveField(field);
    return {
      ok: true,
      state: "VERIFIED",
      field,
      value: resolved.value,
      proofRootHex: resolved.rootHex,
      proofState: resolved.proofState,
    };
  }

  async function issueLoyaltyPass(opts) {
    const { issuer, title, vaultRootHex, signer } = opts;
    const passId = "perk_" + bytesToHex(randomBytes(6));
    const nullifier = sha256Hex("mastercoin-perk-nullifier/v1:" + passId + ":" + vaultRootHex);
    const payload = {
      schema: "mastercoin-loyalty-pass/v1",
      pass_id: passId,
      issuer,
      title,
      non_security_utility: true,
      vault_commitment: vaultRootHex,
      nullifier,
      max_redemptions: 1,
    };
    const signed = await signObject(signer, payload);
    return {
      payload,
      signatureHex: signed.sigHex,
      signer,
    };
  }

  async function redeemLoyaltyPass(opts) {
    const { pass, spentNullifiers } = opts;
    const sigOk = await verifyObject(pass.signer, pass.payload, pass.signatureHex);
    if (!sigOk) {
      return { ok: false, state: "INVALID", reason: "Issuer ECDSA P-256 signature verification failed." };
    }
    if (spentNullifiers.has(pass.payload.nullifier)) {
      return {
        ok: false,
        state: "REPLAY_BLOCKED",
        reason: "Already Redeemed — nullifier " + pass.payload.nullifier.slice(0, 16) + "… is already spent.",
        nullifier: pass.payload.nullifier,
      };
    }
    spentNullifiers.add(pass.payload.nullifier);
    const receiptHash = sha256Hex(pass.payload.nullifier + ":" + Date.now());
    return {
      ok: true,
      state: "REDEEMED",
      nullifier: pass.payload.nullifier,
      receiptHash,
      redeemedAt: new Date().toISOString(),
    };
  }

  root.RecordVault = {
    DOMAIN,
    RECORD_TEMPLATES,
    sha256Hex,
    sha256Bytes,
    bytesToHex,
    hexToBytes,
    saltedChainHash,
    createLocalRecord,
    sealAnchor,
    sealCombinedVaultAnchor,
    exportSelectiveProof,
    verifyProofBundle,
    encodeDcan,
    wrapClassC,
    decodeOpReturnSegments,
    generateSigningIdentity,
    generateBuyerIdentity,
    signObject,
    verifyObject,
    transferRecordBundle,
    mintAgentToken,
    evaluateAgentQuery,
    issueLoyaltyPass,
    redeemLoyaltyPass,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
