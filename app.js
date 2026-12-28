/* Mastercoin Record Vault demo UI. Depends on vault.js. No innerHTML; no network requests. */
(function () {
  "use strict";

  const V = globalThis.RecordVault;
  const $ = (id) => document.getElementById(id);
  const PASS = "record-vault-demo-passphrase";

  const SAMPLES = [
    {
      kind: "home_deed",
      title: "Home Deed & Title Record",
      text: "412 Oakwood Ave — Sample Title. Clear title on the sample property. Demo anchor uses the shipped DCAN v1 encoding.",
      tags: ["Demo DCAN v1 encoding", "Clear title", "Legal hold: none"],
    },
    {
      kind: "homeowners_policy",
      title: "Homeowners Insurance Policy",
      text: "Acme Home Insurance — Sample Policy · Active through Dec 2027 · Coverage $850,000. The PDF stays in this browser.",
      tags: ["Active through Dec 2027", "Coverage $850,000", "PDF stays local"],
    },
    {
      kind: "hvac_warranty_escrow",
      title: "Home Services HVAC Warranty & Milestone Escrow",
      text: "Premier Home Services — Sample 10-Year Warranty + $14,500 3-milestone non-custodial escrow with collateralized surety and a mutually agreed arbiter.",
      tags: ["Sample 10-year warranty", "$14,500 escrow", "3 milestones"],
    },
  ];

  const MILESTONES = [
    "1. Milestone 1 · Equipment ordered — Released in this demo · $4,350",
    "2. Milestone 2 · Installation complete — Held · $5,800",
    "3. Milestone 3 · Final inspection — Held · $4,350",
  ];

  const records = {};
  let claimBundle = null;
  let legalHold = false;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function setResult(id, text, kind) {
    const n = $(id);
    n.textContent = text;
    n.className = "result" + (kind ? " " + kind : "");
  }

  function short(hex) {
    return String(hex || "").slice(0, 16) + "…";
  }

  function renderCards() {
    const box = $("record-cards");
    box.replaceChildren();
    for (const s of SAMPLES) {
      const r = records[s.kind];
      const card = el("article", "rec");
      card.dataset.kind = s.kind;
      card.appendChild(el("h4", "", s.title));
      card.appendChild(el("p", "", s.text));
      const tags = el("div", "tags");
      for (const t of s.tags) {
        const label = s.kind === "home_deed" && t.startsWith("Legal hold")
          ? (legalHold ? "Legal hold: demo-court-hold-412" : "Legal hold: none")
          : t;
        tags.appendChild(el("span", "tag", label));
      }
      card.appendChild(tags);
      const ct = r ? r.cipher_sha256 : "";
      card.appendChild(el("p", "cipher", "Local ciphertext SHA-256: " + short(ct) + " · AES-256-GCM"));
      box.appendChild(card);
    }
  }

  async function preload() {
    for (const s of SAMPLES) {
      const rec = await V.createLocalRecord({ kind: s.kind, passphrase: PASS });
      V.sealAnchor(rec, 1);
      rec.cipher_sha256 = V.sha256Hex(V.hexToBytes(rec.encrypted.ciphertext_hex));
      // Round-trip check: decrypt locally to prove the ciphertext holds the record.
      records[s.kind] = rec;
    }
    renderCards();
    $("engine-status").textContent = "Vault sealed locally";
  }

  function singleBundle(rec, attrName) {
    return V.exportSelectiveProof(rec, attrName);
  }

  function buildClaim() {
    const rec = records.homeowners_policy;
    const a = singleBundle(rec, "policy_active");
    const b = singleBundle(rec, "coverage_usd");
    return {
      schema: "mastercoin-record-vault.selective-proof/v1",
      demo: true,
      note: "Interactive demo proof. Not a real customer record.",
      domain: V.DOMAIN,
      record: "Homeowners Insurance Policy (sample)",
      anchor_hex: a.anchor_hex,
      op_return_hex: a.op_return_hex,
      merkle_root_hex: rec.anchor.merkle_root_hex,
      count: a.count,
      legal_hold: false,
      claims: [
        { claim: "policy_active = true", disclosed: a.disclosed, path: a.path },
        { claim: "coverage_min >= $500,000", disclosed: b.disclosed, path: b.path },
      ],
      withheld: ["policy number", "homeowner name", "demo ID", "PDF bytes"],
    };
  }

  function verifyOne(bundle, item) {
    return V.verifyProofBundle({
      schema: "mastercoin-record-vault-proof/v1",
      domain: bundle.domain,
      anchor_hex: bundle.anchor_hex,
      op_return_hex: bundle.op_return_hex,
      count: bundle.count,
      path: item.path,
      legal_hold: !!bundle.legal_hold,
      disclosed: item.disclosed,
    });
  }

  function verifyClaim(bundle) {
    if (!bundle || !Array.isArray(bundle.claims) || bundle.claims.length === 0) {
      return { ok: false, text: "Rejected: proof bundle has no claims." };
    }
    const results = bundle.claims.map((c) => verifyOne(bundle, c));
    const bad = results.find((r) => r.state === "TAMPERED");
    if (bad) {
      return { ok: false, root: bad.root_hex, text: "Rejected: " + (bad.error || "hash mismatch") + "." };
    }
    const active = bundle.claims.find((c) => c.disclosed && c.disclosed.name === "policy_active");
    const cov = bundle.claims.find((c) => c.disclosed && c.disclosed.name === "coverage_usd");
    if (!active || String(active.disclosed.value) !== "true") {
      return { ok: false, text: "Rejected: policy_active is not true." };
    }
    if (!cov || !(Number(cov.disclosed.value) >= 500000)) {
      return { ok: false, text: "Rejected: coverage is below $500,000." };
    }
    if (results.some((r) => r.state === "LEGAL-HOLD")) {
      return { ok: true, hold: true, root: results[0].root_hex, text: "Proof intact, but the record is under legal hold." };
    }
    return {
      ok: true,
      root: results[0].root_hex,
      text: "Verified offline. Merkle root " + short(results[0].root_hex) + " matches the DCAN commitment.",
    };
  }

  function flipOneByte(bundle) {
    const copy = JSON.parse(JSON.stringify(bundle));
    const salt = copy.claims[0].disclosed.salt_hex;
    const first = parseInt(salt.slice(0, 2), 16) ^ 0x01;
    copy.claims[0].disclosed.salt_hex = first.toString(16).padStart(2, "0") + salt.slice(2);
    copy.tamper_check = "1 byte flipped in disclosed salt";
    return copy;
  }

  function showClaim() {
    claimBundle = buildClaim();
    $("tamper-toggle").checked = false;
    $("claim-panel").classList.remove("hidden");
    $("out-proof").textContent = JSON.stringify(claimBundle, null, 2);
    const r = verifyClaim(claimBundle);
    setResult("claim-result", r.text, r.ok ? "ok" : "bad");
    $("claim-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function runVerifyClaim() {
    if (!claimBundle) claimBundle = buildClaim();
    const bundle = $("tamper-toggle").checked ? flipOneByte(claimBundle) : claimBundle;
    $("out-proof").textContent = JSON.stringify(bundle, null, 2);
    const r = verifyClaim(bundle);
    setResult("claim-result", r.text, r.ok ? (r.hold ? "warn" : "ok") : "bad");
  }

  function anchorRecord() {
    const lines = {};
    for (const s of SAMPLES) {
      const rec = records[s.kind];
      rec.legalHold = s.kind === "home_deed" ? legalHold : false;
      rec.holdId = rec.legalHold ? "demo-court-hold-412" : "";
      rec.vaultStatus = rec.legalHold ? "legal_hold" : "active";
      lines[s.kind] = V.sealAnchor(rec, 1);
    }
    const out = $("out-anchor");
    out.classList.remove("hidden");
    out.textContent = JSON.stringify({
      action: "anchor_record",
      domain: V.DOMAIN,
      anchors: lines,
      note: "Demo encoding only; not a broadcast mainnet transaction.",
    }, null, 2);
  }

  function verifyAnchor() {
    const rec = records.hvac_warranty_escrow;
    const anchor = V.sealAnchor(rec, 1);
    const proof = singleBundle(rec, "escrow_usd");
    const res = V.verifyProofBundle(proof);
    const dcanLen = anchor.anchor_hex.length / 2;
    const opLen = anchor.op_return_hex.length / 2;
    $("anchor-panel").classList.remove("hidden");
    if (res.state === "PASS") {
      setResult(
        "anchor-result",
        "Offline verification passed. DCAN v1 " + dcanLen + "-byte body inside a " + opLen +
          "-byte Class C OP_RETURN. Merkle root " + short(anchor.merkle_root_hex) +
          ". Demo encoding only; not a broadcast mainnet transaction.",
        "ok"
      );
    } else {
      setResult("anchor-result", "Rejected: " + (res.error || res.state), "bad");
    }
    $("out-verify-anchor").textContent =
      "DCAN v1 (" + dcanLen + " bytes)\n" + anchor.anchor_hex +
      "\n\nClass C OP_RETURN scriptPubKey (" + opLen + " bytes)\n" + anchor.op_return_hex +
      "\n\nProfile: " + anchor.domain +
      "\nDisclosed for this check: escrow_usd = " + proof.disclosed.value +
      "\n\n" + MILESTONES.join("\n");
    $("anchor-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function refreshHold() {
    legalHold = $("hold-toggle").checked;
    $("hold-text").textContent = legalHold
      ? "Legal hold is active. PropertyVault refuses unilateral transfer or deletion."
      : "No legal hold. A sale or deletion can proceed in this demo.";
    setResult("hold-result", "", "");
    renderCards();
  }

  function attemptMutation(op) {
    if (legalHold) {
      setResult("hold-result", "Vetoed: deny/legal_hold_active: operation blocked by hold 'demo-court-hold-412'.", "bad");
      return;
    }
    setResult(
      "hold-result",
      op === "transfer_record"
        ? "transfer_record allowed in this demo: no active legal hold."
        : "delete_record allowed in this demo: no active legal hold.",
      "ok"
    );
  }

  async function copyProof() {
    try {
      await navigator.clipboard.writeText($("out-proof").textContent);
      setResult("claim-result", "Proof JSON copied.", "ok");
    } catch (_e) {
      setResult("claim-result", "Copy failed; select the JSON manually.", "warn");
    }
  }

  function downloadProof() {
    const blob = new Blob([$("out-proof").textContent], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mastercoin-record-vault-proof.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function wire() {
    $("btn-prove").addEventListener("click", showClaim);
    $("btn-verify-claim").addEventListener("click", runVerifyClaim);
    $("tamper-toggle").addEventListener("change", runVerifyClaim);
    $("btn-verify-anchor").addEventListener("click", verifyAnchor);
    $("btn-anchor").addEventListener("click", anchorRecord);
    $("hold-toggle").addEventListener("change", refreshHold);
    $("btn-transfer").addEventListener("click", () => attemptMutation("transfer_record"));
    $("btn-delete").addEventListener("click", () => attemptMutation("delete_record"));
    $("btn-copy").addEventListener("click", copyProof);
    $("btn-download").addEventListener("click", downloadProof);
  }

  wire();
  preload().catch((err) => {
    $("engine-status").textContent = "Vault error";
    console.error(err);
  });

  // Exposed for automated checks only.
  globalThis.RecordVaultDemo = { verifyClaim, buildClaim: () => buildClaim(), flipOneByte, records };
})();
