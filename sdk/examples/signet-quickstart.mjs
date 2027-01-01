/* Signet quickstart: from zero to an anchor payload ready to broadcast.
 * Run: node sdk/examples/signet-quickstart.mjs
 *
 * This script does everything except the broadcast itself: attesting,
 * anchoring, proving, verifying. Broadcasting needs YOUR Signet wallet
 * and node — the SDK never holds keys and never broadcasts.
 */
import { attest, anchor, prove, verify } from "../src/index.js";

const record = await attest("homeowners_policy", {
  coverage_type: "Dwelling & liability — replacement cost",
  active_through: "Dec 2027",
});
const a = anchor(record);

console.log("Your anchor payload (Bitcoin Class C OP_RETURN, hex):\n");
console.log(a.opReturnHex);
console.log("\nMerkle root:", a.merkleRoot);

console.log(`
Next steps — broadcast it on Bitcoin Signet:

1. Get Signet coins from a faucet (e.g. https://signetfaucet.com)
   into a wallet your node controls.

2. Build a transaction carrying the payload as an OP_RETURN output
   (script hex above), e.g. with Bitcoin Core on Signet:

     bitcoin-cli -signet createrawtransaction \\
       '[{"txid":"<a utxo of yours>","vout":0}]' \\
       '[{"data":"<payload hex without the leading 6a>"}]'

   Or paste the payload into any wallet that supports OP_RETURN
   outputs. Mastercoin Class C encoding is already applied.

3. Sign and broadcast with your wallet. Once it confirms, the record's
   fingerprint is anchored: anyone holding a selective proof can
   verify it against this payload's Merkle root, forever.

Local check before you broadcast:`);

const proof = prove(record, "coverage_type");
console.log("  proof for coverage_type verifies locally:", verify(proof).valid);
