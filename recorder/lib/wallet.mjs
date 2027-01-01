/* The recorder's dedicated Signet wallet.
 *
 * On first run a fresh keypair is generated into recorder/.wallet.json
 * (gitignored). Signet coins have NO value — they are test tokens. This
 * wallet is only for recording on Signet; never send real bitcoin to it.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { bytesToInt, N } from "./secp256k1.mjs";
import { addressFromPriv } from "./btc.mjs";

export const WALLET_PATH = fileURLToPath(new URL("../.wallet.json", import.meta.url));

export function loadOrCreateWallet() {
  if (existsSync(WALLET_PATH)) {
    const w = JSON.parse(readFileSync(WALLET_PATH, "utf8"));
    w.privBytes = Buffer.from(w.privkeyHex, "hex");
    w.address = addressFromPriv(w.privBytes);
    return { wallet: w, created: false };
  }
  let priv;
  do {
    priv = randomBytes(32);
  } while (bytesToInt(priv) === 0n || bytesToInt(priv) >= N);
  const wallet = {
    network: "signet",
    privkeyHex: priv.toString("hex"),
    createdAt: new Date().toISOString(),
    note: "Signet test wallet — coins are worthless. Never use on mainnet.",
  };
  writeFileSync(WALLET_PATH, JSON.stringify(wallet, null, 2) + "\n", { mode: 0o600 });
  wallet.privBytes = priv;
  wallet.address = addressFromPriv(priv);
  return { wallet, created: true };
}

export const FAUCET_MESSAGE = (address) => `
This recording wallet is empty. It needs a little Signet bitcoin
(test coins — they are worthless) to pay the tiny recording fee.

  Wallet address:  ${address}

Get free Signet coins from any Signet faucet, for example:
  https://mempool.space/signet   (faucet link on the page)
  https://signetfaucet.com
  https://alt.signetfaucet.com   (mirror of the same faucet and the
                                  same Signet — use it when the
                                  primary is drained or down)

The web faucets have captchas, so this step needs a human at a
browser (about a minute). Send a small amount to the address above,
wait for the next Signet block (about ten minutes), then run the
record command again.`;
