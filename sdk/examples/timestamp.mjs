/* OpenTimestamps anchor mode: stamp -> parse -> verify-status.
 * Run: node sdk/examples/timestamp.mjs
 *
 * Instead of broadcasting your own Class C transaction, the anchor
 * root is submitted to the public OpenTimestamps calendars. They
 * aggregate many roots into one Merkle tree committed by a single
 * Bitcoin transaction, so the per-record cost is effectively zero.
 * The proof starts out "pending" and completes once the calendar's
 * aggregation is anchored in a Bitcoin block (typically within the
 * hour). Needs network access to the calendars.
 */
import { attest, anchor, timestamp, parseTimestamp, upgradeTimestamp, verifyTimestamp } from "../src/index.js";

// 1. Attest + anchor as usual — this root is what gets timestamped.
const record = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  coverage_usd: "$850,000",
  active_through: "Dec 2027",
});
const a = anchor(record);
console.log("1. Anchor merkle root:", a.merkleRoot);

// 2. Stamp the root with the public calendars. The calendars only
//    ever see sha256(root || nonce) — never the root itself.
const stamped = await timestamp(a);
console.log("\n2. Stamped via:", stamped.calendars.join(", "));
console.log("   Proof (base64, first 60 chars):", stamped.proof.slice(0, 60) + "…");
console.log("   Save this proof with the record — it is the timestamp.");

// 3. Parse it back: which attestations does it carry?
let summary = await parseTimestamp(stamped.proof);
console.log("\n3. Parse:", summary.pending, "pending attestation(s),",
  "complete:", summary.complete);
for (const att of summary.attestations)
  console.log("   -", att.kind, att.uri || ("block " + att.height));

// 4. Ask the calendars whether the aggregation has been anchored
//    yet. Right after stamping it has not — the proof is unchanged.
const upgraded = await upgradeTimestamp(stamped.proof);
console.log("\n4. Upgrade attempt: complete:", upgraded.complete,
  "(still pending is expected until the calendar anchors)");

// 5. Verify-status: a pending proof honestly refuses to verify.
//    Once the proof completes (step 4 on a later run), verification
//    is: verifyTimestamp(proof, root, { blockMerkleRoot }) where
//    blockMerkleRoot is the merkle root of the attested block's
//    header, taken from your own node or a trusted source.
const res = await verifyTimestamp(stamped.proof, a.merkleRoot);
console.log("\n5. Verify:", res.valid, "—", res.reason);
