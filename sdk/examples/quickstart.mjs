/* Quickstart: attest -> anchor -> prove -> verify, in one file.
 * Run: node sdk/examples/quickstart.mjs   (or: npm run quickstart, from sdk/)
 */
import { attest, anchor, prove, verify, builtinSchemas } from "../src/index.js";

console.log("Built-in schemas:", builtinSchemas().map((s) => s.name).join(", "));

// 1. Attest — an insurance record for a home. Contents stay off-chain.
const record = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  coverage_usd: "$850,000",
  active_from: "Dec 2025",
  active_through: "Dec 2027",
});
console.log("\n1. Attested a homeowners_policy record with",
  record.attributes.length, "fields (encrypted at rest, off-chain).");

// 2. Anchor — seal it into a Merkle root + a Bitcoin Class C payload.
const a = anchor(record);
console.log("\n2. Anchored.");
console.log("   Merkle root :", a.merkleRoot);
console.log("   OP_RETURN   :", a.opReturnHex.slice(0, 44) + "…");
console.log("   Broadcast that payload in a Bitcoin tx (Signet first) with your own node/keys.");

// 3. Prove — disclose exactly one field: the coverage type.
const proof = prove(record, "coverage_type");
console.log("\n3. Selective proof for one field:");
console.log("   ", proof.disclosed.name, "=", proof.disclosed.value);

// 4. Verify — anyone can check the proof against the anchor.
const ok = verify(proof);
console.log("\n4. Verify:", ok.state, "— valid:", ok.valid);

// And a tampered disclosure fails:
const forged = JSON.parse(JSON.stringify(proof));
forged.disclosed.value = "Everything, forever, free";
const no = verify(forged);
console.log("   Tampered proof:", no.state, "— valid:", no.valid);
