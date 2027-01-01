/* Dual-anchor: one record, two chains — coexistence, not migration.
 * Run: node sdk/examples/dual-anchor.mjs
 *
 * A builder who already attests with EAS on Base does not have to
 * choose. This example attests a record, wraps it in a NIC envelope,
 * and anchors the envelope's root twice:
 *
 *   Bitcoin  — timestamped with the public OpenTimestamps calendars
 *              (the SDK's OTS mode; needs network, starts pending).
 *   Ethereum — the exact EAS submission artifact for the same root,
 *              prepared by hand and printed. Submitting it is the
 *              caller's step, with their existing EAS stack and a
 *              funded wallet; this example does not submit it.
 *
 * NIC is Alex Gibson's records concept. The envelope schema
 * (nic_attestation, see SCHEMAS.md) wraps an inner record's root and
 * names the chain and EAS schema the envelope's root is mirrored
 * under.
 */
import { attest, anchor, defineSchema, timestamp, parseTimestamp } from "../src/index.js";
import { NIC_ENVELOPE_SCHEMA, buildEasArtifact, easSchemaUid } from "./dual-anchor-lib.mjs";

// 1. The inner record — any schema. Its root is what the envelope wraps.
const inner = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  coverage_usd: "$850,000",
  active_through: "Dec 2027",
});
const innerRoot = anchor(inner).merkleRoot;
console.log("1. Inner record (homeowners_policy) root:", innerRoot);

// 2. The envelope. eas_schema_uid is the UID the EAS schema string
//    "bytes32 recordRoot" registers to (no resolver, revocable) —
//    the same on every chain, so it can be named before registering.
const envelopeSchema = await defineSchema(NIC_ENVELOPE_SCHEMA);
const envelope = await attest(envelopeSchema, {
  record_kind: "nic_attestation",
  record_root: "0x" + innerRoot,
  eas_chain: "base",
  eas_schema_uid: easSchemaUid(),
  note: "Envelope root dual-anchored: Bitcoin via OpenTimestamps, Base via EAS.",
});
const envelopeRoot = anchor(envelope).merkleRoot;
console.log("2. Envelope (nic_attestation " + envelopeSchema.uid.slice(0, 10) + "…) root:", envelopeRoot);

// 3. Bitcoin side: timestamp the envelope root. The proof starts
//    pending and completes when the calendar's aggregation is
//    anchored in a Bitcoin block (typically within the hour).
try {
  const stamped = await timestamp(envelopeRoot);
  const summary = await parseTimestamp(stamped.proof);
  console.log("\n3. Bitcoin (OpenTimestamps): stamped via", stamped.calendars.join(", "));
  console.log("   Proof status:", summary.complete
    ? "complete"
    : summary.pending + " pending attestation(s) — pending is the normal state right after stamping");
} catch (err) {
  console.log("\n3. Bitcoin (OpenTimestamps): calendars unreachable (" + err.message + ")");
  console.log("   The envelope root above is unchanged — stamp it later with timestamp(root).");
}

// 4. Ethereum side: the EAS submission artifact for the same root.
//    This is the payload an EAS client on Base would submit —
//    register the schema (once, under this UID) and attest with this
//    data, using your existing EAS stack and funded wallet.
const eas = buildEasArtifact(envelopeRoot);
console.log("\n4. Ethereum (EAS on Base) — submission payload, NOT submitted:");
console.log("   Schema:     ", eas.schema);
console.log("   Schema UID: ", eas.schemaUid);
console.log("   Data:       ", eas.data);

// 5. Summary.
console.log("\nSummary");
console.log("  Inner record root: ", "0x" + innerRoot);
console.log("  Envelope root:     ", "0x" + envelopeRoot);
console.log("  Bitcoin anchor:     OpenTimestamps proof (see step 3)");
console.log("  Ethereum payload:  ", eas.data, "under schema", eas.schemaUid);
