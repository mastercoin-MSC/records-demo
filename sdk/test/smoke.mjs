/* Smoke test: the four verbs, a custom schema, batching, and tampering. */
import assert from "node:assert";
import { attest, anchor, anchorBatch, prove, verify, defineSchema, builtinSchemas } from "../src/index.js";

// Built-in schemas exist and include the demo's record kinds.
const names = builtinSchemas().map((s) => s.name);
assert.ok(names.includes("homeowners_policy") && names.includes("hvac_warranty_escrow"));

// Attest + anchor + prove + verify, happy path.
const rec = await attest("homeowners_policy", { coverage_usd: "$850,000" });
const a = anchor(rec);
assert.match(a.merkleRoot, /^[0-9a-f]{64}$/);
assert.ok(a.opReturnHex.length > 0);
const proof = prove(rec, "coverage_type");
assert.equal(proof.disclosed.name, "coverage_type");
assert.equal(verify(proof).valid, true);

// Tampered disclosure is refused.
const forged = JSON.parse(JSON.stringify(proof));
forged.disclosed.value = "forged";
assert.equal(verify(forged).valid, false);

// A custom EAS-shaped schema can be defined, attested, proved, verified.
const schema = await defineSchema({ name: "warranty_transfer", fields: ["from", "to", "date"] });
assert.match(schema.uid, /^0x[0-9a-f]{64}$/);
const transfer = await attest(schema, { from: "owner A", to: "owner B", date: "Jan 2027" });
anchor(transfer);
assert.equal(verify(prove(transfer, "to")).valid, true);

// Batch anchoring covers many records under one root.
const other = await attest("hvac_warranty_escrow", {});
const batch = anchorBatch([rec, other]);
assert.equal(batch.recordCount, 2);
assert.match(batch.merkleRoot, /^[0-9a-f]{64}$/);

console.log("SMOKE PASS");
