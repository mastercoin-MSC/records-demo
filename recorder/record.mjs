#!/usr/bin/env node
/* Record a file (or an SDK record .json) on Bitcoin Signet.
 *
 *   node recorder/record.mjs <file>
 *
 * Prints the Signet transaction id and a block-explorer link, and saves
 * a receipt next to the file: <file>.receipt.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { payloadForFile } from "./lib/payload.mjs";
import { loadOrCreateWallet, FAUCET_MESSAGE } from "./lib/wallet.mjs";
import { getUtxos, getFeeRate, broadcastTx, EXPLORER_TX } from "./lib/api.mjs";
import { buildRecordingTx } from "./lib/btc.mjs";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node recorder/record.mjs <file>");
  process.exit(1);
}

const bytes = readFileSync(file);
const payload = payloadForFile(bytes, basename(file));

const { wallet, created } = loadOrCreateWallet();
if (created) console.log("Created a new Signet recording wallet (recorder/.wallet.json).");

const utxos = await getUtxos(wallet.address);
const balance = utxos.reduce((s, u) => s + u.value, 0);
if (balance === 0) {
  console.log(FAUCET_MESSAGE(wallet.address));
  process.exit(2);
}

const feeRate = await getFeeRate();
let built;
try {
  built = buildRecordingTx({
    utxos,
    privBytes: wallet.privBytes,
    opReturnScript: Buffer.from(payload.opReturnHex, "hex"),
    feeRate,
  });
} catch (err) {
  if (/insufficient/.test(err.message)) {
    console.log(`\nThe wallet has ${balance} sats, which is not quite enough for this recording.`);
    console.log(FAUCET_MESSAGE(wallet.address));
    process.exit(2);
  }
  throw err;
}

const txid = await broadcastTx(built.hex);
const receipt = {
  network: "signet",
  txid,
  explorer: EXPLORER_TX + txid,
  file: basename(file),
  mode: payload.mode,
  hash: payload.hash,
  merkleRoot: payload.merkleRoot,
  payloadHex: payload.opReturnHex,
  fromAddress: wallet.address,
  feeSats: built.fee,
  recordedAt: new Date().toISOString(),
};
const receiptPath = file + ".receipt.json";
writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n");

console.log(`Recorded on Bitcoin Signet.`);
console.log(`  Transaction: ${txid}`);
console.log(`  View it:     ${EXPLORER_TX}${txid}`);
console.log(`  Receipt:     ${receiptPath}`);
console.log(`It may take ~10 minutes to confirm in a block. The recording is`);
console.log(`valid from the moment the transaction is accepted (now).`);
