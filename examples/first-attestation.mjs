#!/usr/bin/env node
/* First attestation walkthrough for industry partners (title, warranty,
 * insurance, real-estate MLS).
 *
 * Run:
 *   node examples/first-attestation.mjs
 *   node examples/first-attestation.mjs --self-test
 *
 * Zero external dependencies. Uses @mastercoin/records (sdk/) directly.
 * Never broadcasts on its own; Signet anchoring is a separate explicit step.
 */
import assert from "node:assert/strict";
import {
  attest,
  anchor,
  prove,
  verify,
  createIdentity,
  delegateAccess,
  agentQuery,
} from "../sdk/src/index.js";

const selfTest = process.argv.includes("--self-test");

async function main() {
  // 1. Create an industry record (HVAC warranty & escrow) off-chain.
  //    Contents stay encrypted under the issuer/owner passphrase; only
  //    salted hashes are anchored to Bitcoin.
  const record = await attest(
    "hvac_warranty_escrow",
    {
      provider: "Summit Mechanical & Roofing LLC",
      coverage_type: "10-year compressor, heat exchanger & roof flashing",
      coverage_years: "10",
      coverage_start: "2026-01-15",
      coverage_end: "2036-01-15",
      escrow_usd: "$4,500",
      milestone_count: "3",
      escrow_security: "2-of-3 homeowner / contractor / warranty-admin",
    },
    { passphrase: "partner-demo-passphrase-change-me" }
  );

  // 2. Hash & seal the record into a Merkle root and a Bitcoin Class C
  //    OP_RETURN payload (Signet-ready, zero protocol fee — only standard
  //    Bitcoin network fee when broadcast).
  const sealed = anchor(record);

  // 3. Sign a scoped capability token (ECDSA P-256) so a downstream
  //    partner (title company, insurer, or MLS verifier) can query only
  //    the approved fields without seeing private escrow terms.
  const issuer = await createIdentity();
  const token = await delegateAccess({
    signer: issuer,
    anchor: sealed,
    fields: [
      "hvac_warranty_escrow.provider",
      "hvac_warranty_escrow.coverage_end",
    ],
    ttlMinutes: 15,
  });

  // 4. Prove & verify a single disclosed field against the anchored root.
  const proof = prove(record, "coverage_end");
  const verified = verify(proof);

  // Negative check 1: tampering with the disclosed value must fail closed.
  const tampered = JSON.parse(JSON.stringify(proof));
  tampered.disclosed.value = "2099-12-31";
  const tamperedCheck = verify(tampered);

  // Negative check 2: signed token allows in-scope field, denies out-of-scope.
  function resolve(field) {
    const [, name] = field.split(".");
    const p = prove(record, name);
    const v = verify(p);
    return { value: p.disclosed.value, rootHex: v.root_hex, proofState: v.state };
  }
  const allowedQuery = await agentQuery({
    token,
    field: "hvac_warranty_escrow.coverage_end",
    resolve,
  });
  const deniedQuery = await agentQuery({
    token,
    field: "hvac_warranty_escrow.escrow_usd",
    resolve,
  });

  if (selfTest) {
    assert.match(sealed.merkleRoot, /^[0-9a-f]{64}$/, "merkleRoot must be 32-byte hex");
    assert.ok(sealed.opReturnHex.length > 0, "opReturnHex must be non-empty");
    assert.equal(verified.valid, true, "valid selective proof must verify");
    assert.equal(tamperedCheck.valid, false, "tampered proof must be rejected");
    assert.equal(allowedQuery.ok, true, "in-scope signed query must succeed");
    assert.equal(allowedQuery.value, "2036-01-15", "disclosed value must match");
    assert.equal(deniedQuery.ok, false, "out-of-scope query must fail closed");
    console.log("SELF-TEST PASS");
    console.log("  schema      : hvac_warranty_escrow");
    console.log("  merkleRoot  :", sealed.merkleRoot);
    console.log("  verify      :", verified.state, "(tampered:", tamperedCheck.state + ")");
    console.log("  signedToken :", token.payload.token_id, "(allowed:", allowedQuery.state + ", denied:", deniedQuery.state + ")");
    return;
  }

  console.log("=== Mastercoin Records — Partner Attestation Walkthrough ===\n");
  console.log("1. Created off-chain record (hvac_warranty_escrow)");
  console.log("   Fields encrypted at rest:", record.attributes.length);
  console.log("\n2. Sealed Merkle root & Bitcoin Class C OP_RETURN payload");
  console.log("   Merkle root :", sealed.merkleRoot);
  console.log("   OP_RETURN   :", sealed.opReturnHex);
  console.log("   Network     : Bitcoin Signet (zero protocol fee; standard miner fee only)");
  console.log("\n3. Signed scoped partner token (ECDSA P-256)");
  console.log("   Token ID    :", token.payload.token_id);
  console.log("   Allowed     : coverage_end ->", allowedQuery.value, "(" + allowedQuery.state + ")");
  console.log("   Denied      : escrow_usd   ->", deniedQuery.state, "(" + deniedQuery.reason + ")");
  console.log("\n4. Selective-disclosure proof verification");
  console.log("   Disclosed   :", proof.disclosed.name, "=", proof.disclosed.value);
  console.log("   Valid proof :", verified.state, "(valid:", verified.valid + ")");
  console.log("   Tampered    :", tamperedCheck.state, "(valid:", tamperedCheck.valid + ")");
  console.log("\nNext step (optional Signet anchor):");
  console.log("   Save the record JSON and run: node recorder/record.mjs <record.json>");
  console.log("   Check wallet status first   : node recorder/status.mjs");
}

main().catch((err) => {
  console.error("first-attestation failed:", err?.message || err);
  console.error("Make sure you are running Node.js >= 18 from the repository root.");
  process.exit(1);
});
