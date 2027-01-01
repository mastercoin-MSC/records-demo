/* mempool.space Signet REST API client. No local node needed. */

export const API_BASE = "https://mempool.space/signet/api";
export const EXPLORER_TX = "https://mempool.space/signet/tx/";

async function getJson(path) {
  const res = await fetch(API_BASE + path);
  if (!res.ok) throw new Error(`mempool signet API ${path} -> HTTP ${res.status}`);
  return res.json();
}

export async function getUtxos(address) {
  const utxos = await getJson(`/address/${address}/utxo`);
  return utxos.map((u) => ({ txid: u.txid, vout: u.vout, value: u.value }));
}

export async function getBalance(address) {
  const utxos = await getUtxos(address);
  return utxos.reduce((sum, u) => sum + u.value, 0);
}

export async function getFeeRate() {
  try {
    const fees = await getJson("/v1/fees/recommended");
    return Math.max(1, fees.hourFee || 1);
  } catch {
    return 1; // Signet minimum relay fee is 1 sat/vB.
  }
}

export async function getTx(txid) {
  const res = await fetch(`${API_BASE}/tx/${txid}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`mempool signet API /tx/${txid} -> HTTP ${res.status}`);
  return res.json();
}

export async function broadcastTx(hex) {
  const res = await fetch(`${API_BASE}/tx`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: hex,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`broadcast rejected (HTTP ${res.status}): ${text}`);
  return text.trim(); // txid
}
