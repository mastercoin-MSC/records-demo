#!/usr/bin/env node
/* Check that a file matches what was recorded on Bitcoin Signet.
 *
 *   node recorder/verify.mjs <file> <txid>
 *   node recorder/verify.mjs <file>            (txid read from <file>.receipt.json)
 *
 * Prints MATCH or MISMATCH, and the block height once confirmed.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { expectedRootForFile, parseOpReturn } from "./lib/payload.mjs";
import { getTx } from "./lib/api.mjs";
import { findOpReturnScript } from "./lib/btc.mjs";

const file = process.argv[2];
let txid = process.argv[3];
if (!file) {
  console.error("Usage: node recorder/verify.mjs <file> [txid]");
  process.exit(1);
}
if (!txid) {
  const receiptPath = file + ".receipt.json";
  if (!existsSync(receiptPath)) {
    console.error(`No txid given and no receipt found at ${receiptPath}.`);
    console.error("Usage: node recorder/verify.mjs <file> <txid>");
    process.exit(1);
  }
  txid = JSON.parse(readFileSync(receiptPath, "utf8")).txid;
}

const bytes = readFileSync(file);
const expected = expectedRootForFile(bytes, basename(file));

const tx = await getTx(txid);
if (!tx) {
  console.log(`Transaction ${txid} not found on Signet yet — give it a few seconds and try again.`);
  process.exit(2);
}
const script = findOpReturnScript(tx);
if (!script) {
  console.log("MISMATCH — that transaction carries no recording (no OP_RETURN output).");
  process.exit(1);
}
let onChain;
try {
  onChain = parseOpReturn(script).merkleRoot;
} catch (err) {
  console.log(`MISMATCH — the on-chain payload is not a Mastercoin recording (${err.message}).`);
  process.exit(1);
}

if (onChain === expected) {
  console.log("MATCH — this file is exactly what was recorded in that transaction.");
  if (tx.status && tx.status.confirmed) {
    console.log(`Confirmed in Signet block ${tx.status.block_height}.`);
  } else {
    console.log("Accepted by the network, not yet confirmed in a block.");
  }
} else {
  console.log("MISMATCH — the file's fingerprint does not match the recording.");
  console.log(`  File:      ${expected}`);
  console.log(`  On-chain:  ${onChain}`);
  process.exit(1);
}
