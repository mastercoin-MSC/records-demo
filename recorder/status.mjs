#!/usr/bin/env node
/* Show the recording wallet: address and Signet balance.
 *
 *   node recorder/status.mjs
 */
import { loadOrCreateWallet, FAUCET_MESSAGE } from "./lib/wallet.mjs";
import { getUtxos } from "./lib/api.mjs";

const { wallet } = loadOrCreateWallet();
const utxos = await getUtxos(wallet.address);
const balance = utxos.reduce((s, u) => s + u.value, 0);

console.log(`Recording wallet (Bitcoin Signet — test network, coins are worthless)`);
console.log(`  Address: ${wallet.address}`);
console.log(`  Balance: ${balance} sats (${utxos.length} coin${utxos.length === 1 ? "" : "s"})`);
if (balance === 0) console.log(FAUCET_MESSAGE(wallet.address));
else console.log(`Ready to record. Each recording costs roughly 200 sats in fees.`);
