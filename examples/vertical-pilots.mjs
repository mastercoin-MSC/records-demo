#!/usr/bin/env node
/* Phase 5 Industry Partner Integration Pack — 4-Vertical Pilot Walkthrough.
 *
 * Exercises Title & Escrow, Home-Services Warranties, Insurance Claims, and
 * Real-Estate MLS end-to-end using the zero-dependency @mastercoin/records
 * SDK (sdk/src/index.js) and Node's built-in node:crypto for an independent
 * verifier check (zero vendor lock-in).
 *
 * All data below is synthetic demo data. Anchors are prepared for Bitcoin
 * Signet Class C OP_RETURN payloads only — this script never holds real keys,
 * never broadcasts transactions, and makes no claim of mainnet deployment
 * or legal certification.
 *
 * Usage:
 *   node examples/vertical-pilots.mjs             # verbose walkthrough
 *   node examples/vertical-pilots.mjs --self-test # concise pass/fail checks
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  DOMAIN,
  agentQuery,
  anchor,
  anchorBatch,
  attest,
  core,
  createIdentity,
  defineSchema,
  delegateAccess,
  prove,
  verify,
} from "../sdk/src/index.js";

const SELF_TEST = process.argv.includes("--self-test");
const SYNTHETIC_PASSPHRASE = "pilot-demo-passphrase-not-for-production";
const OP_RETURN_RELAY_LIMIT_BYTES = 83;
const EXPECTED_OP_RETURN_BYTES = 75;
const EXPECTED_DCAN_PUSH_LEN = 73; // 0x49 = 8B Omni AnyData header + 65B DCAN v1

let checksPassed = 0;

function check(condition, label) {
  assert.ok(condition, `FAIL: ${label}`);
  checksPassed++;
}

function log(line = "") {
  if (!SELF_TEST) console.log(line);
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest();
}

function u32be(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n, 0);
  return b;
}

function merkleSplit(count) {
  let n = count - 1;
  let bitLen = 0;
  while (n > 0) {
    bitLen++;
    n >>= 1;
  }
  return 1 << (bitLen - 1);
}

function independentMerklePathRoot(index, count, leaf, path) {
  if (count === 1 && path.length === 0) return leaf;
  assert.ok(count > 1 && path.length > 0, "invalid Merkle path length");
  const last = path.length - 1;
  const sibling = Buffer.from(path[last], "hex");
  const k = merkleSplit(count);
  if (index < k) {
    const inner = independentMerklePathRoot(index, k, leaf, path.slice(0, last));
    return sha256(Buffer.concat([Buffer.from([0x01]), inner, sibling]));
  }
  const inner = independentMerklePathRoot(index - k, count - k, leaf, path.slice(0, last));
  return sha256(Buffer.concat([Buffer.from([0x01]), sibling, inner]));
}

/**
 * Independent verifier using ONLY node:crypto — zero imports from sdk/.
 * Confirms anyone can verify a proof bundle against a raw Class C OP_RETURN
 * output fetched from a Bitcoin node or block explorer.
 */
function verifyIndependently(proofBundle) {
  const script = Buffer.from(proofBundle.op_return_hex, "hex");
  assert.equal(script.length, EXPECTED_OP_RETURN_BYTES, "script must be 75 bytes");
  assert.equal(script[0], 0x6a, "byte 0 must be OP_RETURN (0x6a)");
  assert.equal(script[1], EXPECTED_DCAN_PUSH_LEN, "byte 1 must be push len 73 (0x49)");
  assert.equal(script.subarray(2, 6).toString("ascii"), "omni", "Class C prefix must be 'omni'");
  assert.equal(script.subarray(6, 10).toString("hex"), "000000c8", "AnyData header must be 0x000000c8");
  assert.equal(script.subarray(10, 14).toString("ascii"), "DCAN", "magic must be 'DCAN'");
  assert.equal(script[14], 0x01, "DCAN version must be 1");

  const entryCount = script.readUInt32BE(23);
  const embeddedRoot = script.subarray(27, 59);
  const embeddedProfile = script.subarray(59, 75);
  const expectedProfile = sha256(Buffer.from(DOMAIN, "utf8")).subarray(0, 16);
  assert.equal(embeddedProfile.toString("hex"), expectedProfile.toString("hex"), "profile digest mismatch");
  assert.equal(proofBundle.count, entryCount, "proof count must match DCAN entry_count");

  const d = proofBundle.disclosed;
  const nameBuf = Buffer.from(d.name, "utf8");
  const valueBuf = Buffer.from(d.value, "utf8");
  const saltBuf = Buffer.from(d.salt_hex, "hex");
  const chainHashHex = sha256(
    Buffer.concat([
      Buffer.from("mastercoin-record-vault/v1\x00attr\x00", "utf8"),
      u32be(d.index),
      saltBuf,
      u32be(nameBuf.length),
      nameBuf,
      u32be(valueBuf.length),
      valueBuf,
    ])
  ).toString("hex");
  const leaf = sha256(Buffer.concat([Buffer.from("\x00sj-chain-hash-v1\n", "utf8"), Buffer.from(chainHashHex, "ascii")]));
  const computedRoot = independentMerklePathRoot(d.index, proofBundle.count, leaf, proofBundle.path);
  return computedRoot.toString("hex") === embeddedRoot.toString("hex");
}

function flipLastHexNibble(hex) {
  const last = hex.slice(-1);
  const flipped = last === "0" ? "1" : "0";
  return hex.slice(0, -1) + flipped;
}

function assertOpReturnWireFormat(opReturnHex, expectedEpoch, expectedEntries, expectedRootHex, label) {
  check(/^[0-9a-f]+$/.test(opReturnHex), `${label}: lowercase hex OP_RETURN`);
  const bytes = Buffer.from(opReturnHex, "hex");
  check(bytes.length === EXPECTED_OP_RETURN_BYTES, `${label}: 75-byte Class C script`);
  check(bytes.length <= OP_RETURN_RELAY_LIMIT_BYTES, `${label}: within 83-byte relay limit`);
  check(bytes[0] === 0x6a && bytes[1] === EXPECTED_DCAN_PUSH_LEN, `${label}: 0x6a 0x49 push header`);
  check(bytes.subarray(2, 6).toString("ascii") === "omni", `${label}: omni Class C prefix`);
  check(bytes.subarray(6, 10).toString("hex") === "000000c8", `${label}: AnyData type 200`);
  check(bytes.subarray(10, 14).toString("ascii") === "DCAN", `${label}: DCAN magic`);
  check(bytes[14] === 0x01, `${label}: DCAN version 1`);

  const decoded = core.decodeOpReturnSegments(opReturnHex);
  check(decoded.totalBytes === EXPECTED_OP_RETURN_BYTES, `${label}: decoded totalBytes=75`);
  check(decoded.epochSeq === String(expectedEpoch), `${label}: decoded epochSeq=${expectedEpoch}`);
  check(decoded.entryCount === expectedEntries, `${label}: decoded entryCount=${expectedEntries}`);
  check(decoded.merkleRootHex === expectedRootHex, `${label}: decoded merkleRoot matches`);
}

function assertTamperedProofsFailClosed(validProof, label) {
  // 1. Mutated disclosed value
  const badValue = structuredClone(validProof);
  badValue.disclosed.value = validProof.disclosed.value + " [tampered]";
  const rValue = verify(badValue);
  check(!rValue.valid && rValue.state === "TAMPERED", `${label}: forged value rejected`);

  // 2. Mutated salt_hex
  const badSalt = structuredClone(validProof);
  badSalt.disclosed.salt_hex = flipLastHexNibble(validProof.disclosed.salt_hex);
  const rSalt = verify(badSalt);
  check(!rSalt.valid && rSalt.state === "TAMPERED", `${label}: mutated salt rejected`);

  // 3. Mutated Merkle sibling hash
  if (validProof.path.length > 0) {
    const badPath = structuredClone(validProof);
    badPath.path[0] = flipLastHexNibble(badPath.path[0]);
    const rPath = verify(badPath);
    check(!rPath.valid && rPath.state === "TAMPERED", `${label}: mutated sibling hash rejected`);
  }

  // 4. Mutated Merkle root in OP_RETURN bytes (offset 27..59 => hex chars 54..118)
  const badRoot = structuredClone(validProof);
  const rootCharIdx = 54 + 63;
  badRoot.op_return_hex =
    validProof.op_return_hex.slice(0, rootCharIdx) +
    (validProof.op_return_hex[rootCharIdx] === "0" ? "1" : "0") +
    validProof.op_return_hex.slice(rootCharIdx + 1);
  const rRoot = verify(badRoot);
  check(!rRoot.valid && rRoot.state === "TAMPERED", `${label}: altered OP_RETURN root rejected`);

  // 5. Mutated count vs DCAN entry_count
  const badCount = structuredClone(validProof);
  badCount.count = validProof.count + 1;
  const rCount = verify(badCount);
  check(!rCount.valid && rCount.state === "TAMPERED", `${label}: count mismatch rejected`);

  // 6. Mutated profile_digest (offset 59..75 => hex chars 118..150)
  const badProf = structuredClone(validProof);
  badProf.op_return_hex = flipLastHexNibble(validProof.op_return_hex);
  const rProf = verify(badProf);
  check(!rProf.valid && rProf.state === "TAMPERED", `${label}: profile_digest mismatch rejected`);

  // 7. Mutated domain
  const badDomain = structuredClone(validProof);
  badDomain.domain = "wrong-domain/v1";
  const rDomain = verify(badDomain);
  check(!rDomain.valid && rDomain.state === "TAMPERED", `${label}: wrong domain rejected`);
}

function assertEncryptedAtRest(record, withheldValues, label) {
  check(record.encrypted && record.encrypted.alg === "AES-256-GCM", `${label}: encrypted with AES-256-GCM`);
  check(record.encrypted.kdf === "PBKDF2-SHA-256", `${label}: KDF is PBKDF2-SHA-256`);
  check(record.encrypted.iterations === 100000, `${label}: PBKDF2 iterations=100000`);
  for (const val of withheldValues) {
    const valHex = Buffer.from(val, "utf8").toString("hex");
    check(
      !record.encrypted.ciphertext_hex.includes(valHex),
      `${label}: ciphertext does not expose plaintext bytes`
    );
  }
}

async function runVertical({
  id,
  title,
  schema,
  values,
  epochSeq,
  disclosedFields,
  withheldField,
  withheldSecretMarker,
  owner,
  attacker,
}) {
  log(`\n--- ${title} ---`);
  const schemaName = typeof schema === "string" ? schema : schema.name;
  const record = await attest(schema, values, { passphrase: SYNTHETIC_PASSPHRASE });
  assertEncryptedAtRest(record, [withheldSecretMarker], id);

  const a = anchor(record, epochSeq);
  assertOpReturnWireFormat(a.opReturnHex, epochSeq, record.leaves.length, a.merkleRoot, id);
  log(`  schema:      ${schemaName}${typeof schema === "string" ? " (built-in)" : ` (uid ${schema.uid})`}`);
  log(`  merkle_root: ${a.merkleRoot}`);
  log(`  op_return:   ${a.opReturnHex.slice(0, 28)}… (${a.opReturnHex.length / 2}B Class C, Signet-only)`);

  // Selective disclosure proofs for every disclosed field
  const proofs = {};
  for (const field of disclosedFields) {
    const p = prove(record, field);
    const v = verify(p);
    check(v.valid && v.state === "PASS" && v.root_hex === a.merkleRoot, `${id}: proof PASS for ${field}`);
    check(verifyIndependently(p), `${id}: independent node:crypto verification PASS for ${field}`);
    check(
      !JSON.stringify(p).includes(withheldSecretMarker),
      `${id}: proof for ${field} leaks no withheld field value`
    );
    proofs[field] = { proof: p, verification: v };
    log(`  prove(${field}) => ${v.state} (value="${p.disclosed.value}", independent=OK)`);
  }

  // Tampered proofs fail closed
  assertTamperedProofsFailClosed(proofs[disclosedFields[0]].proof, id);

  // Scoped auditor capability token
  const scopedNames = disclosedFields.map((f) => `${schemaName}.${f}`);
  const outOfScopeName = `${schemaName}.${withheldField}`;
  const token = await delegateAccess({
    signer: owner,
    anchor: a,
    fields: scopedNames,
    ttlMinutes: 15,
  });
  check(token.payload.schema === "mastercoin-agent-cap/v1", `${id}: capability token schema`);
  check(token.payload.vault_root === a.merkleRoot, `${id}: token bound to record merkle_root`);

  const resolve = (fqField) => {
    const [kind, fieldName] = fqField.split(".");
    check(kind === schemaName, `${id}: resolver received matching schema`);
    const p = prove(record, fieldName);
    const v = verify(p);
    return { value: p.disclosed.value, rootHex: v.root_hex, proofState: v.state };
  };

  // Positive: in-scope query
  const allowed = await agentQuery({ token, field: scopedNames[0], resolve });
  check(
    allowed.ok &&
      allowed.state === "VERIFIED" &&
      allowed.proofState === "PASS" &&
      allowed.proofRootHex === token.payload.vault_root,
    `${id}: in-scope auditor query verified against bound root`
  );
  // Production relying-party check: pin owner's expected public key out-of-band
  check(token.signer.pubHex === owner.pubHex, `${id}: pinned owner pubkey matches`);
  log(`  auditor allowed(${scopedNames[0]}) => ${allowed.state} (proof=${allowed.proofState})`);

  // Negative 1: out-of-scope query fails closed
  const denied = await agentQuery({ token, field: outOfScopeName, resolve });
  check(!denied.ok && denied.state === "DENIED", `${id}: out-of-scope query denied`);
  log(`  auditor denied(${outOfScopeName}) => ${denied.state}`);

  // Negative 2: revoked token fails closed
  const revokedSet = new Set([token.payload.token_id]);
  const revoked = await agentQuery({ token, field: scopedNames[0], revoked: revokedSet, resolve });
  check(!revoked.ok && revoked.state === "REVOKED", `${id}: revoked token rejected`);

  // Negative 3: expired token fails closed
  const expiredToken = await delegateAccess({
    signer: owner,
    anchor: a,
    fields: scopedNames,
    ttlMinutes: -1,
  });
  const expired = await agentQuery({ token: expiredToken, field: scopedNames[0], resolve });
  check(!expired.ok && expired.state === "EXPIRED", `${id}: expired token rejected`);

  // Negative 4: tampered token payload (scope escalation) fails closed
  const escalatedToken = {
    ...token,
    payload: {
      ...token.payload,
      allowed_fields: [...token.payload.allowed_fields, outOfScopeName],
    },
  };
  const escalated = await agentQuery({ token: escalatedToken, field: outOfScopeName, resolve });
  check(!escalated.ok && escalated.state === "TAMPERED", `${id}: tampered token rejected`);

  // Negative 5: missing token fails closed
  const missing = await agentQuery({ token: null, field: scopedNames[0], resolve });
  check(!missing.ok && missing.state === "DENIED", `${id}: missing token rejected`);

  // Negative 6: wrong signer key detected by out-of-band pubkey pinning
  const rogueToken = await delegateAccess({
    signer: attacker,
    anchor: a,
    fields: scopedNames,
    ttlMinutes: 15,
  });
  check(rogueToken.signer.pubHex !== owner.pubHex, `${id}: rogue signer rejected by pubkey pin`);

  return { record, anchor: a, schemaName, proofs };
}

async function main() {
  log("Mastercoin Records — Phase 5 Vertical Pilots (Signet-only, zero protocol fees, synthetic data)");

  const owner = await createIdentity();
  const attacker = await createIdentity();
  const buyer = await core.generateBuyerIdentity();

  // Custom local schemas for Insurance Claims and Real-Estate MLS
  // (Title & Escrow uses built-in `home_deed`; Warranties uses built-in `hvac_warranty_escrow`.)
  const insuranceClaimSchema = await defineSchema({
    name: "insurance_claim_receipt",
    fields: [
      "claim_id",
      "policy_ref",
      "loss_date",
      "claim_status",
      "payout_usd",
      "adjuster_note",
      "receipt_sha256",
    ],
  });
  const mlsDossierSchema = await defineSchema({
    name: "mls_property_dossier",
    fields: [
      "mls_number",
      "property_address",
      "list_status",
      "year_built",
      "sqft",
      "inspection_status",
      "seller_disclosure_sha256",
      "seller_contact_private",
    ],
  });

  const claimReceiptHash = core.sha256Hex("synthetic-claim-receipt-bundle-2027-01");
  const mlsDisclosureHash = core.sha256Hex("synthetic-mls-seller-disclosure-2027-01");

  const verticals = [
    await runVertical({
      id: "title-escrow",
      title: "1. Title & Escrow (title deed transfer)",
      schema: "home_deed",
      values: {
        property_address: "100 Example Ln, Anytown",
        parcel_id: "DEMO-100-0042",
        title_status: "clear-for-closing",
        owner_verified: "true",
        owner_ssn: "XXX-XX-0000 (Synthetic Encrypted Only)",
      },
      epochSeq: 1,
      disclosedFields: ["parcel_id", "title_status"],
      withheldField: "owner_ssn",
      withheldSecretMarker: "XXX-XX-0000",
      owner,
      attacker,
    }),
    await runVertical({
      id: "hvac-warranty",
      title: "2. Home-Services Warranties (HVAC warranty)",
      schema: "hvac_warranty_escrow",
      values: {
        provider: "Example Climate Services",
        coverage_type: "Parts & labor — heat pump",
        coverage_years: "10-year transferable",
        coverage_start: "Jan 2027",
        coverage_end: "Jan 2037",
        escrow_usd: "$12,800 (Synthetic Private)",
        milestone_count: "3",
        escrow_security: "2-of-3 Signet demo escrow",
      },
      epochSeq: 2,
      disclosedFields: ["coverage_years", "coverage_end"],
      withheldField: "escrow_usd",
      withheldSecretMarker: "$12,800",
      owner,
      attacker,
    }),
    await runVertical({
      id: "insurance-claim",
      title: "3. Insurance Claims (claim receipt)",
      schema: insuranceClaimSchema,
      values: {
        claim_id: "CLM-SYNTH-2027-001",
        policy_ref: "POL-SYNTH-88412",
        loss_date: "2027-01-12",
        claim_status: "approved-paid",
        payout_usd: "$4,250.00 (Synthetic Private)",
        adjuster_note: "Water shutoff valve replaced; synthetic demo note",
        receipt_sha256: claimReceiptHash,
      },
      epochSeq: 3,
      disclosedFields: ["claim_status", "receipt_sha256"],
      withheldField: "payout_usd",
      withheldSecretMarker: "$4,250.00",
      owner,
      attacker,
    }),
    await runVertical({
      id: "mls-dossier",
      title: "4. Real-Estate MLS (property dossier)",
      schema: mlsDossierSchema,
      values: {
        mls_number: "MLS-SYNTH-90421",
        property_address: "100 Example Ln, Anytown",
        list_status: "active",
        year_built: "2018",
        sqft: "2140",
        inspection_status: "completed-no-material-defects",
        seller_disclosure_sha256: mlsDisclosureHash,
        seller_contact_private: "seller-private@example.invalid (Synthetic Private)",
      },
      epochSeq: 4,
      disclosedFields: ["list_status", "inspection_status", "seller_disclosure_sha256"],
      withheldField: "seller_contact_private",
      withheldSecretMarker: "seller-private@example.invalid",
      owner,
      attacker,
    }),
  ];

  // Combined 4-vertical batch anchor (one 75-byte Class C OP_RETURN for all 4 records)
  const records = verticals.map((v) => v.record);
  const expectedTotalEntries = records.reduce((acc, r) => acc + r.leaves.length, 0);
  const batch = anchorBatch(records, 10);
  check(batch.recordCount === 4, "batch: recordCount=4");
  check(batch.entryCount === expectedTotalEntries, `batch: entryCount=${expectedTotalEntries}`);
  assertOpReturnWireFormat(batch.opReturnHex, 10, expectedTotalEntries, batch.merkleRoot, "batch-4-verticals");
  for (const v of verticals) {
    check(batch.merkleRoot !== v.anchor.merkleRoot, `batch: combined root distinct from ${v.schemaName}`);
  }
  log(`\n--- Combined Batch Anchor (4 verticals, ${expectedTotalEntries} attributes -> 1 Class C tx) ---`);
  log(`  batch_root: ${batch.merkleRoot}`);
  log(`  op_return:  ${batch.opReturnHex.slice(0, 28)}… (${batch.opReturnHex.length / 2}B)`);

  // Title & Escrow transfer bundle + legal-hold veto drill
  const deedRecord = verticals[0].record;
  const transferOk = await core.transferRecordBundle({
    records: [deedRecord],
    legalHold: false,
    buyer,
    ownerSigner: owner,
    prevEpochSeq: 1,
  });
  check(transferOk.ok && transferOk.state === "TRANSFERRED", "title-escrow: transfer succeeds without legal hold");
  check(transferOk.epochSeq === 2, "title-escrow: transfer increments epoch_seq to 2");
  assertOpReturnWireFormat(
    transferOk.opReturnHex,
    2,
    1,
    transferOk.transferRootHex,
    "title-escrow-transfer"
  );
  const receiptObj = {
    schema: "mastercoin-transfer-bundle/v1",
    buyer_address: buyer.address,
    epoch_seq: transferOk.epochSeq,
    wrapped_key_sha256: core.sha256Hex(core.hexToBytes(transferOk.wrappedKeyHex)),
    op_return_hex: transferOk.opReturnHex,
  };
  check(
    await core.verifyObject(owner, receiptObj, transferOk.signatureHex),
    "title-escrow: transfer receipt ECDSA P-256 signature verifies"
  );

  // Legal-hold veto prevents re-wrap and transfer
  const transferVetoed = await core.transferRecordBundle({
    records: [deedRecord],
    legalHold: true,
    holdId: "LH-SYNTH-412",
    buyer,
    ownerSigner: owner,
    prevEpochSeq: 2,
  });
  check(!transferVetoed.ok && transferVetoed.state === "VETOED", "title-escrow: legal hold vetoes transfer");

  // Legal-hold proof state check
  deedRecord.legalHold = true;
  deedRecord.holdId = "LH-SYNTH-412";
  const holdProof = prove(deedRecord, "title_status");
  const holdVerdict = verify(holdProof);
  check(
    holdVerdict.valid && holdVerdict.state === "LEGAL-HOLD" && holdVerdict.hold_id === "LH-SYNTH-412",
    "title-escrow: legal hold proof surfaces LEGAL-HOLD state"
  );
  log(`\n--- Title & Escrow Transfer & Legal-Hold Fence ---`);
  log(`  transfer(clear):      ${transferOk.state} (epoch_seq=${transferOk.epochSeq}, sig=OK)`);
  log(`  transfer(legal_hold): ${transferVetoed.state} (hold_id=LH-SYNTH-412)`);
  log(`  verify(hold_proof):   ${holdVerdict.state} (valid=${holdVerdict.valid})`);

  console.log(
    SELF_TEST
      ? `PASS: 4 vertical pilots (Title & Escrow, HVAC Warranty, Insurance Claim, MLS Dossier) + batch anchor + transfer/legal-hold + independent node:crypto verifier (${checksPassed} checks)`
      : `\nALL PASS — ${checksPassed} checks succeeded (Signet-only, zero protocol fees, synthetic data).`
  );
}

main().catch((err) => {
  console.error("FAIL:", err && err.stack ? err.stack : err);
  process.exit(1);
});
