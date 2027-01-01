/* OpenTimestamps anchor mode: reference-fixture parsing, synthetic
 * Bitcoin-attestation verification, and refusal of wrong-root and
 * tampered proofs. Offline — no calendar traffic.
 * Run: node --test sdk/test/ots.mjs
 */
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createOts } from "../src/ots.js";
import { parseTimestamp, verifyTimestamp } from "../src/index.js";

const sha256Hex = async (data) =>
  createHash("sha256").update(Buffer.from(data)).digest("hex");
const sha256 = (bytes) =>
  new Uint8Array(createHash("sha256").update(Buffer.from(bytes)).digest());

const ots = createOts({ sha256Hex });
const { serializeDetached, hexToBytes, bytesToHex } = ots._internals;

const OP_SHA256 = 0x08;
const OP_APPEND = 0xf0;

// The fixture was produced by the reference OpenTimestamps client
// (opentimestamps-client 0.8.0) stamping a file whose sha256 is
// FIXTURE_ROOT, via the alice calendar.
const FIXTURE_ROOT =
  "c6cebb6ccd06dffcbee466606b0fdf8aa71ab6812dfd8646038d177e918cc738";
// Digest the fixture's pending attestation covers — the end of the
// calendar's op chain, as also shown by the reference client's
// `ots info` for this file.
const FIXTURE_ATTESTED_DIGEST =
  "6b371b6f4229f8d5a2821d0a62fc2551874c60a9cddbace268c41aab59cc626cf" +
  "90e0b1fa0fdd7670be86c76";
const fixtureB64 = readFileSync(
  new URL("./fixtures/reference-stamp.ots", import.meta.url),
).toString("base64");

test("reference fixture parses: root, pending calendar attestation", async () => {
  const summary = await parseTimestamp(fixtureB64);
  assert.equal(summary.root, FIXTURE_ROOT);
  assert.equal(summary.complete, false);
  assert.equal(summary.pending, 1);
  assert.equal(summary.attestations.length, 1);
  const att = summary.attestations[0];
  assert.equal(att.kind, "pending");
  assert.equal(att.uri, "https://alice.btc.calendar.opentimestamps.org");
  assert.equal(att.atDigest, FIXTURE_ATTESTED_DIGEST);

  // The root matches, so verification refuses as *pending*, not as
  // a wrong-root proof.
  const res = await verifyTimestamp(fixtureB64, FIXTURE_ROOT);
  assert.equal(res.valid, false);
  assert.equal(res.pending, true);
});

// A synthetic completed proof: root --append(nonce)--> sha256 -->
// blockRoot, attested by a Bitcoin attestation at height 800000.
const root = sha256(new TextEncoder().encode("synthetic anchor root"));
const nonce = hexToBytes("00112233445566778899aabbccddeeff");
const appended = new Uint8Array([...root, ...nonce]);
const blockRoot = sha256(appended);
const HEIGHT = 800000;
const syntheticTree = {
  msg: root,
  attestations: [],
  ops: [
    {
      op: { tag: OP_APPEND, arg: nonce },
      stamp: {
        msg: appended,
        attestations: [],
        ops: [
          {
            op: { tag: OP_SHA256 },
            stamp: {
              msg: blockRoot,
              attestations: [{ kind: "bitcoin", height: HEIGHT }],
              ops: [],
            },
          },
        ],
      },
    },
  ],
};
const syntheticBytes = serializeDetached(root, syntheticTree);
const syntheticB64 = Buffer.from(syntheticBytes).toString("base64");

test("synthetic Bitcoin attestation verifies against the block merkle root", async () => {
  const summary = await parseTimestamp(syntheticB64);
  assert.equal(summary.root, bytesToHex(root));
  assert.equal(summary.complete, true);
  const att = summary.attestations.find((a) => a.kind === "bitcoin");
  assert.ok(att, "bitcoin attestation present");
  assert.equal(att.height, HEIGHT);
  assert.equal(att.atDigest, bytesToHex(blockRoot));

  const ok = await verifyTimestamp(syntheticB64, bytesToHex(root), {
    blockMerkleRoot: bytesToHex(blockRoot),
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.height, HEIGHT);

  // Without the block's merkle root there is nothing to verify
  // against — refused, not assumed.
  const noRoot = await verifyTimestamp(syntheticB64, bytesToHex(root));
  assert.equal(noRoot.valid, false);
  assert.match(noRoot.reason, /blockMerkleRoot/);
});

test("mismatched block merkle root is refused", async () => {
  const otherBlock = sha256(new TextEncoder().encode("a different block"));
  const res = await verifyTimestamp(syntheticB64, bytesToHex(root), {
    blockMerkleRoot: bytesToHex(otherBlock),
  });
  assert.equal(res.valid, false);
  assert.match(res.reason, /does not match the block merkle root/);
  assert.equal(res.height, HEIGHT);
});

test("wrong root and tampered proof are refused", async () => {
  // Proof presented for a root it does not cover.
  const wrongRoot = sha256(new TextEncoder().encode("a different root"));
  const res1 = await verifyTimestamp(syntheticB64, bytesToHex(wrongRoot), {
    blockMerkleRoot: bytesToHex(blockRoot),
  });
  assert.equal(res1.valid, false);
  assert.match(res1.reason, /different root/);

  // Flip one byte of the append nonce inside the serialized proof:
  // the proof still parses, but its digest chain no longer reaches
  // the block merkle root.
  const tampered = new Uint8Array(syntheticBytes);
  const at = indexOfSubarray(tampered, nonce);
  assert.ok(at > 0, "nonce located in serialized proof");
  tampered[at] ^= 0x01;
  const tamperedB64 = Buffer.from(tampered).toString("base64");
  const res2 = await verifyTimestamp(tamperedB64, bytesToHex(root), {
    blockMerkleRoot: bytesToHex(blockRoot),
  });
  assert.equal(res2.valid, false);
  assert.match(res2.reason, /does not match the block merkle root/);

  // Garbage is not a proof at all.
  const garbage = Buffer.from("not an ots proof".repeat(8)).toString("base64");
  await assert.rejects(() => parseTimestamp(garbage), /bad magic/);
});

function indexOfSubarray(haystack, needle) {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++)
      if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
