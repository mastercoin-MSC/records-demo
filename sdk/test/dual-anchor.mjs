/* Dual-anchor example: the hand-built EAS artifact and the NIC
 * envelope schema. Offline — no calendar traffic, no EAS submission.
 * Run: node --test sdk/test/dual-anchor.mjs
 */
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { defineSchema } from "../src/index.js";
import {
  NIC_ENVELOPE_SCHEMA,
  EAS_SCHEMA_STRING,
  buildEasArtifact,
  easSchemaUid,
  encodeBytes32,
  keccak256Hex,
} from "../examples/dual-anchor-lib.mjs";

// The pure-JS Keccak-256 is pinned by published vectors, including a
// real EAS schema UID (ERC-7730's canonical descriptor schema:
// "bytes32 descriptorHash", zero resolver, revocable).
test("keccak-256 matches published vectors", () => {
  assert.equal(
    keccak256Hex(""),
    "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
  );
  assert.equal(
    keccak256Hex("hello world"),
    "47173285a8d7341e5e972fc677286384f802f8ef42a5ec5f03bbfa254cb01fad",
  );
  assert.equal(
    easSchemaUid("bytes32 descriptorHash"),
    "0xe023eef113c1670774801c34b377fdf612dd8a4d2fa92fe382e15bd91fafb5c2",
  );
});

// (a) The ABI encoding of a single bytes32 is the 32 bytes themselves.
test("encodeBytes32 is the identity on 32 bytes", () => {
  const seq = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
  assert.equal(encodeBytes32(seq), "0x" + seq);
  assert.equal(encodeBytes32("0x" + seq), "0x" + seq);
  assert.equal(
    encodeBytes32(Uint8Array.from({ length: 32 }, (_, i) => i)),
    "0x" + seq,
  );
  assert.throws(() => encodeBytes32("abcd"), /64 hex chars/);
  assert.throws(() => encodeBytes32(new Uint8Array(31)), /32 bytes/);
});

// (b) The payload builder: fixed root in, exact artifact out. The
// schema UID is the value "bytes32 recordRoot" registers to in the
// EAS SchemaRegistry (no resolver, revocable) — its computation is
// pinned end-to-end by the descriptorHash vector above.
const FIXED_ROOT =
  "c6cebb6ccd06dffcbee466606b0fdf8aa71ab6812dfd8646038d177e918cc738";
test("buildEasArtifact produces the exact EAS payload for a fixed root", () => {
  const artifact = buildEasArtifact(FIXED_ROOT);
  assert.equal(artifact.chain, "base");
  assert.equal(artifact.schema, "bytes32 recordRoot");
  assert.equal(artifact.schema, EAS_SCHEMA_STRING);
  assert.equal(
    artifact.schemaUid,
    "0x7eddf86c7f9fe654bad38173e85a5783a81e8568917feb77d42bdb4661243955",
  );
  assert.equal(artifact.data, "0x" + FIXED_ROOT);
});

// (c) The published registry entry must not drift from the code:
// the uid and field list in SCHEMAS.md equal what defineSchema
// computes for the same name and fields.
test("SCHEMAS.md nic_attestation entry matches defineSchema", async () => {
  const md = readFileSync(new URL("../SCHEMAS.md", import.meta.url), "utf8");
  const row = md.match(/`nic_attestation` \| `(0x[0-9a-f]{64})` \| ([^|\n]+)/);
  assert.ok(row, "nic_attestation row present in SCHEMAS.md");
  const publishedFields = row[2].split(",").map((f) => f.trim());
  assert.deepEqual(publishedFields, [...NIC_ENVELOPE_SCHEMA.fields]);

  const schema = await defineSchema(NIC_ENVELOPE_SCHEMA);
  assert.equal(schema.uid, row[1]);
});
