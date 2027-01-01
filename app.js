/* Home records UI. Depends on vault.js. Zero external requests. */
(function () {
  "use strict";

  const V = globalThis.RecordVault;
  const $ = (id) => document.getElementById(id);
  const PASS = "mastercoin-vault-demo-passphrase";

  const CARD_META = [
    {
      kind: "home_deed",
      title: "Home Deed & Title",
      subtitle: "412 Oakwood Ave • Parcel OAK-412-8831",
      pills: ["Clear title", "Encrypted", "Fingerprint on Bitcoin"],
      icon: "M3 10.5L12 3L21 10.5V20H15V14H9V20H3V10.5Z",
    },
    {
      kind: "homeowners_policy",
      title: "Homeowners Insurance Policy",
      subtitle: "Acme Home Insurance • $850,000 • Active through Dec 2027",
      pills: ["Insured", "$850,000 coverage", "PDF stays private"],
      icon: "M12 2L4 5.5V11.5C4 16.8 7.4 21.4 12 22.8C16.6 21.4 20 16.8 20 11.5V5.5L12 2Z",
    },
    {
      kind: "hvac_warranty_escrow",
      title: "HVAC Warranty & Milestone Escrow",
      subtitle: "Premier Home Services • 10-Yr Transferable + $14,500 2-of-3 Escrow",
      pills: ["10-year warranty", "$14,500 escrow", "Backed by an arbiter"],
      icon: "M12 3V21M5 8H19M5 16H19",
    },
  ];

  const state = {
    records: {},
    selectedKind: "homeowners_policy",
    epochSeq: 1,
    combinedAnchor: null,
    activeProofs: null,
    tamperedProofs: null,
    isTampered: false,
    legalHold: false,
    holdId: "LH-412",
    ownerSigner: null,
    issuerSigner: null,
    buyer: null,
    agentToken: null,
    revokedTokens: new Set(),
    loyaltyPass: null,
    spentNullifiers: new Set(),
    selectedSegmentIdx: 6,
    auditEntries: [],
    milestones: [
      {
        id: 1,
        title: "Milestone 1 — Equipment Delivery",
        desc: "Heat-pump & air-handler serials anchored to vault",
        amount: 4350,
        status: "released",
      },
      {
        id: 2,
        title: "Milestone 2 — Installation + Lien Waiver + Punch-List Gate",
        desc: "2-of-3 non-custodial release upon homeowner + contractor sign-off",
        amount: 5800,
        status: "ready",
      },
      {
        id: 3,
        title: "Milestone 3 — Final Inspection + 10% Retainage + Certified Arbiter Surety Bond",
        desc: "Municipal inspection sign-off; collateralized arbiter dispute backstop",
        amount: 4350,
        status: "locked",
      },
    ],
  };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function plainError(e) {
    const t = String(e || "");
    if (/mismatch/i.test(t)) return "the proof no longer matches the saved fingerprint";
    return t.replace(/RFC 9162 /g, "").replace(/Merkle /g, "");
  }

  function plainReason(e) {
    const t = String(e || "");
    let m = t.match(/Out of Scope: '([^']+)'/);
    if (m) return "'" + m[1] + "' is not one of the two questions this pass allows.";
    if (/revoked/i.test(t)) return "this pass was revoked.";
    if (/No active/i.test(t)) return "no pass has been created yet.";
    if (/expired/i.test(t)) return "this pass has expired.";
    if (/signature/i.test(t)) return "this pass's signature is not valid.";
    return t;
  }

  function shortHex(h, n) {
    const s = String(h || "");
    const len = n || 16;
    return s.length > len ? s.slice(0, len) + "…" : s;
  }

  function setKvList(containerId, rows) {
    const box = $(containerId);
    box.replaceChildren();
    for (const [k, v, cls] of rows) {
      const row = el("div", "kv-row");
      row.appendChild(el("span", "kv-key", k));
      row.appendChild(el("span", "kv-val" + (cls ? " " + cls : ""), v));
      box.appendChild(row);
    }
  }

  function logAudit(rpc, status, detail, ms) {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    state.auditEntries.unshift({ ts, rpc, status, detail, ms: Math.max(0.1, ms || 0.2).toFixed(1) + "ms" });
    if (state.auditEntries.length > 60) state.auditEntries.pop();

    $("audit-count").textContent = state.auditEntries.length + (state.auditEntries.length === 1 ? " check" : " checks");
    const list = $("audit-list");
    list.replaceChildren();
    for (const e of state.auditEntries) {
      const row = el("div", "audit-row");
      row.appendChild(el("span", "audit-time", e.ts));
      row.appendChild(el("span", "audit-rpc", e.rpc));
      const pillCls = e.status === "PASS" ? "pill emerald" : (e.status === "INFO" ? "pill amber" : "pill crimson");
      row.appendChild(el("span", pillCls, e.status));
      row.appendChild(el("span", "audit-detail", e.detail));
      row.appendChild(el("span", "audit-ms", e.ms));
      list.appendChild(row);
    }
  }

  function updateMetrics() {
    if (state.combinedAnchor) {
      $("metric-anchor").textContent = "75 bytes · Epoch #" + state.combinedAnchor.epoch_seq;
      $("metric-root").textContent = shortHex(state.combinedAnchor.merkle_root_hex, 20);
    }
    const released = state.milestones.filter((m) => m.status === "released").reduce((a, m) => a + m.amount, 0);
    $("metric-escrow").textContent = "$" + released.toLocaleString() + " / $14,500 released";
  }

  function renderVaultCards() {
    const box = $("vault-cards");
    box.replaceChildren();
    for (const meta of CARD_META) {
      const rec = state.records[meta.kind];
      const card = el("button", "vault-card" + (state.selectedKind === meta.kind ? " active" : ""));
      card.type = "button";
      card.dataset.kind = meta.kind;

      const top = el("div", "vault-card-top");
      const titleWrap = el("div");
      titleWrap.appendChild(el("h3", "", meta.title));
      titleWrap.appendChild(el("div", "vault-card-meta", meta.subtitle));
      top.appendChild(titleWrap);

      const iconWrap = el("div", "vault-icon");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "18");
      svg.setAttribute("height", "18");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", meta.icon);
      path.setAttribute("stroke", meta.kind === "homeowners_policy" ? "#10B981" : "#F59E0B");
      path.setAttribute("stroke-width", "1.9");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      svg.appendChild(path);
      iconWrap.appendChild(svg);
      top.appendChild(iconWrap);
      card.appendChild(top);

      const pills = el("div", "pill-row");
      for (const p of meta.pills) {
        const cls = p.includes("Anchored") || p.includes("Escrow") ? "pill amber" : "pill emerald";
        pills.appendChild(el("span", cls, p));
      }
      if (meta.kind === "home_deed" && state.legalHold) {
        pills.appendChild(el("span", "pill crimson", "Legal Hold: " + state.holdId));
      }
      card.appendChild(pills);

      const h1 = el("div", "hash-line");
      h1.appendChild(el("span", "", "SHA-256"));
      h1.appendChild(el("strong", "", rec ? shortHex(rec.cipher_sha256, 22) : "…"));
      card.appendChild(h1);

      const h2 = el("div", "hash-line");
      h2.appendChild(el("span", "", "Bitcoin anchor"));
      h2.appendChild(el("strong", "", rec && rec.anchor ? shortHex(rec.anchor.merkle_root_hex, 22) : "…"));
      card.appendChild(h2);

      card.addEventListener("click", () => {
        state.selectedKind = meta.kind;
        renderVaultCards();
        if (meta.kind === "homeowners_policy") {
          runProveInsured(false);
        } else if (meta.kind === "hvac_warranty_escrow") {
          runVerifyAnchor(false);
        } else {
          selectTab("transfer");
        }
      });
      box.appendChild(card);
    }
  }

  /* --- Hero Flow 1: Prove Insured Without Sharing PDF --- */
  function runProveInsured(scroll) {
    const t0 = performance.now();
    const rec = state.records.homeowners_policy;
    if (!rec) return;
    const fields = ["insured", "coverage_type", "coverage_usd", "active_from", "active_through", "insurer"];
    const bundles = fields.map((f) => V.exportSelectiveProof(rec, f));
    state.activeProofs = bundles;
    state.tamperedProofs = null;
    state.isTampered = false;
    renderProofPanel(bundles, performance.now() - t0, "prove_claim");
    if (scroll) {
      $("panel-proof").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function renderProofPanel(bundles, elapsedMs, rpcName) {
    const results = bundles.map((b) => ({ bundle: b, verdict: V.verifyProofBundle(b) }));
    const failed = results.find((r) => !r.verdict.valid);
    const panel = $("panel-proof");
    const badge = $("proof-badge");
    const banner = $("proof-verdict");

    if (failed) {
      panel.className = "panel highlight-crimson";
      badge.className = "pill crimson";
      badge.textContent = "Tampering detected";
      banner.className = "verdict-banner fail";
      banner.textContent = "Check failed: " + plainError(failed.verdict.error) + ". One byte of the proof was changed.";
      logAudit(rpcName, "TAMPER", failed.verdict.error, elapsedMs);
    } else {
      panel.className = "panel highlight-emerald";
      badge.className = "pill emerald";
      badge.textContent = "Verified";
      banner.className = "verdict-banner pass";
      banner.textContent = "Verified. The insurance facts match the fingerprint saved for this home (" + shortHex(results[0].verdict.root_hex, 16) + "). The policy PDF never left this browser.";
      logAudit(rpcName, "PASS", "4 selective claims verified against root " + shortHex(results[0].verdict.root_hex, 16), elapsedMs);
    }

    const claimRows = results.map((r) => {
      const k = r.bundle.disclosed.name === "coverage_usd" ? "coverage" : r.bundle.disclosed.name;
      const cls = r.verdict.valid ? "emerald" : "crimson";
      const val = r.verdict.valid ? r.bundle.disclosed.value : r.bundle.disclosed.value + " [MISMATCH]";
      return [k, val, cls];
    });
    claimRows.push(["policy_number", "Hidden (encrypted)", ""]);
    setKvList("proof-claims", claimRows);

    const enc = state.records.homeowners_policy.encrypted;
    $("proof-cipher").textContent =
      "alg: " + enc.alg + " (PBKDF2 100k)\n" +
      "iv:  " + enc.iv_hex + "\n" +
      "ct:  " + enc.ciphertext_hex.slice(0, 140) + "… (" + (enc.ciphertext_hex.length / 2) + " bytes)";
  }

  function runTamperProof() {
    if (!state.activeProofs) runProveInsured(false);
    const t0 = performance.now();
    const cloned = JSON.parse(JSON.stringify(state.activeProofs));
    // Flip 1 byte (first hex char) in the Merkle sibling path of the coverage claim
    const target = cloned[1];
    const orig = target.path[0];
    const flipped = (orig[0] === "0" ? "f" : "0") + orig.slice(1);
    target.path[0] = flipped;
    state.tamperedProofs = cloned;
    state.isTampered = true;
    renderProofPanel(cloned, performance.now() - t0, "tamper_check");
  }

  function runRestoreProof() {
    if (!state.activeProofs) {
      runProveInsured(false);
      return;
    }
    const t0 = performance.now();
    state.isTampered = false;
    renderProofPanel(state.activeProofs, performance.now() - t0, "prove_claim");
  }

  /* --- Hero Flow 2: Verify Warranty & Escrow on Bitcoin --- */
  function renderByteMap(opReturnHex) {
    const info = V.decodeOpReturnSegments(opReturnHex);
    $("bytemap-epoch").textContent = "Epoch #" + info.epochSeq + " • " + info.totalBytes + "B";
    const hexBox = $("bytemap-hex");
    hexBox.replaceChildren();

    info.segments.forEach((seg, idx) => {
      const span = el("span", "byte-seg " + seg.color + (idx === state.selectedSegmentIdx ? " selected" : ""), seg.hex);
      span.title = seg.label + " — " + seg.detail;
      span.addEventListener("click", () => {
        state.selectedSegmentIdx = idx;
        renderByteMap(opReturnHex);
      });
      hexBox.appendChild(span);
    });

    const active = info.segments[state.selectedSegmentIdx] || info.segments[0];
    const detail = $("bytemap-detail");
    detail.replaceChildren();
    detail.appendChild(el("strong", "", active.label + ": "));
    detail.appendChild(el("span", "", active.detail));
  }

  function renderMilestones() {
    const list = $("milestone-list");
    list.replaceChildren();
    const total = 14500;
    const released = state.milestones.filter((m) => m.status === "released").reduce((a, m) => a + m.amount, 0);
    const pct = Math.round((released / total) * 100);
    $("escrow-summary").textContent = "$" + released.toLocaleString() + " released (" + pct + "%)";
    $("escrow-bar-fill").style.width = pct + "%";
    updateMetrics();

    for (const m of state.milestones) {
      const item = el("div", "milestone-item " + m.status);
      const left = el("div");
      left.appendChild(el("div", "milestone-title", m.title + " — $" + m.amount.toLocaleString()));
      left.appendChild(el("div", "milestone-desc", m.desc));
      item.appendChild(left);

      const right = el("div", "action-row");
      if (m.status === "released") {
        right.appendChild(el("span", "pill emerald", "Released"));
      } else if (m.status === "ready") {
        const btn = el("button", "btn btn-amber", "Release Milestone " + m.id);
        btn.type = "button";
        btn.id = "btn-release-m" + m.id;
        btn.addEventListener("click", () => releaseMilestone(m.id));
        right.appendChild(btn);
      } else {
        right.appendChild(el("span", "pill", "Locked"));
      }
      item.appendChild(right);
      list.appendChild(item);
    }
  }

  async function releaseMilestone(id) {
    const t0 = performance.now();
    const m = state.milestones.find((x) => x.id === id);
    if (!m || m.status !== "ready") return;
    const signed = await V.signObject(state.ownerSigner, {
      action: "escrow_release_milestone",
      milestone_id: id,
      amount_usd: m.amount,
      provider: "Premier Home Services",
    });
    m.status = "released";
    const next = state.milestones.find((x) => x.id === id + 1);
    if (next && next.status === "locked") {
      next.desc = "Ready for municipal final inspection & 10% retainage release.";
    }
    renderMilestones();
    $("anchor-verdict").className = "verdict-banner pass";
    $("anchor-verdict").textContent =
      "Milestone " + id + " released ($" + m.amount.toLocaleString() + "). The homeowner signed the release (" + shortHex(signed.sigHex, 16) + ").";
    logAudit("escrow.release_milestone", "PASS", "Milestone " + id + " ($" + m.amount + ") sig=" + shortHex(signed.sigHex, 16), performance.now() - t0);
  }

  function runVerifyAnchor(scroll) {
    const t0 = performance.now();
    const rec = state.records.hvac_warranty_escrow;
    if (!rec) return;
    const proof = V.exportSelectiveProof(rec, "coverage_years");
    const verdict = V.verifyProofBundle(proof);
    const panel = $("panel-anchor");
    const banner = $("anchor-verdict");

    if (verdict.valid) {
      panel.className = "panel highlight-amber";
      banner.className = "verdict-banner pass";
      banner.textContent =
        "Warranty record checks out. Its fingerprint (" + shortHex(verdict.root_hex, 16) + ") matches the 75-byte note: 10-year transferable HVAC warranty and $14,500 escrow.";
      renderByteMap(rec.anchor.op_return_hex);
      logAudit("verify_anchor", "PASS", "75-byte note checked, fingerprint " + shortHex(verdict.root_hex, 16), performance.now() - t0);
    } else {
      panel.className = "panel highlight-crimson";
      banner.className = "verdict-banner fail";
      banner.textContent = "Warranty record does not match: " + verdict.error;
      logAudit("verify_anchor", "TAMPER", verdict.error, performance.now() - t0);
    }
    if (scroll) {
      $("panel-anchor").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function runAnchorAll() {
    const t0 = performance.now();
    state.epochSeq += 1;
    const list = Object.values(state.records);
    for (const r of list) {
      V.sealAnchor(r, state.epochSeq);
    }
    state.combinedAnchor = V.sealCombinedVaultAnchor(list, state.epochSeq);
    renderVaultCards();
    renderByteMap(state.combinedAnchor.op_return_hex);
    updateMetrics();
    $("panel-anchor").className = "panel highlight-amber";
    $("anchor-verdict").className = "verdict-banner pass";
    $("anchor-verdict").textContent =
      "Fingerprint refreshed. All 3 records are covered by one new 75-byte note (Epoch #" + state.epochSeq + "), built in this browser.";
    logAudit("anchor_record", "PASS", "epoch=" + state.epochSeq + " combined_root=" + shortHex(state.combinedAnchor.merkle_root_hex, 16), performance.now() - t0);
  }

  /* --- Tabs --- */
  function selectTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const on = b.dataset.tab === tabName;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + tabName);
    });
  }

  /* --- Tab 1: P2P Title & Vault Handoff --- */
  function onToggleLegalHold(checked) {
    state.legalHold = checked;
    for (const r of Object.values(state.records)) {
      r.legalHold = checked;
      r.holdId = checked ? state.holdId : "";
    }
    $("legal-hold-desc").textContent = checked
      ? "ACTIVE (Court Order #" + state.holdId + ") — Transfer & Delete hard-vetoed."
      : "Off — transfers and vault deletion permitted.";
    renderVaultCards();
    logAudit("vault.set_legal_hold", checked ? "INFO" : "PASS", "legal_hold=" + checked + (checked ? " id=" + state.holdId : ""), 0.2);
  }

  async function runTransferVault() {
    const t0 = performance.now();
    const res = await V.transferRecordBundle({
      records: Object.values(state.records),
      legalHold: state.legalHold,
      holdId: state.holdId,
      buyer: state.buyer,
      ownerSigner: state.ownerSigner,
      prevEpochSeq: state.epochSeq,
    });
    const pill = $("transfer-pill");
    const banner = $("transfer-verdict");
    if (!res.ok) {
      pill.className = "pill crimson";
      pill.textContent = "VETOED";
      banner.className = "verdict-banner fail";
      banner.textContent = "TRANSFER VETOED — " + res.reason;
      setKvList("transfer-details", [
        ["decision", "HARD VETO", "crimson"],
        ["hold_id", state.holdId, "crimson"],
        ["buyer_address", state.buyer.address, ""],
        ["key_rewrap", "ABORTED (0 bytes exported)", "crimson"],
      ]);
      logAudit("transfer_record_bundle", "VETOED", res.reason, performance.now() - t0);
      return;
    }

    state.epochSeq = res.epochSeq;
    pill.className = "pill emerald";
    pill.textContent = "TRANSFERRED";
    banner.className = "verdict-banner pass";
    banner.textContent = "VAULT TRANSFERRED — Bundle key re-wrapped via ECDH P-256 to Buyer " + shortHex(res.buyerAddress, 20) + " and chained to Bitcoin L1 (Epoch #" + res.epochSeq + ").";
    setKvList("transfer-details", [
      ["status", "TRANSFERRED • CHAINED DCAN v1", "emerald"],
      ["buyer_msc1", res.buyerAddress, "emerald"],
      ["wrapped_key_hex", shortHex(res.wrappedKeyHex, 24), ""],
      ["transfer_root", shortHex(res.transferRootHex, 24), ""],
      ["op_return_75b", shortHex(res.opReturnHex, 24), ""],
      ["owner_ecdsa_sig", shortHex(res.signatureHex, 24), ""],
    ]);
    renderByteMap(res.opReturnHex);
    updateMetrics();
    logAudit("transfer_record_bundle", "PASS", "buyer=" + shortHex(res.buyerAddress, 18) + " epoch=" + res.epochSeq, performance.now() - t0);
  }

  function runDeleteVault() {
    const t0 = performance.now();
    const pill = $("transfer-pill");
    const banner = $("transfer-verdict");
    if (state.legalHold) {
      pill.className = "pill crimson";
      pill.textContent = "VETOED";
      banner.className = "verdict-banner fail";
      banner.textContent = "DELETE VETOED — Legal Hold Fence Active (" + state.holdId + "). Local ciphertext destruction is blocked until hold lifts.";
      setKvList("transfer-details", [
        ["action", "delete_local_vault", ""],
        ["decision", "HARD VETO", "crimson"],
        ["hold_id", state.holdId, "crimson"],
      ]);
      logAudit("vault.delete", "VETOED", "Blocked by Legal Hold " + state.holdId, performance.now() - t0);
    } else {
      pill.className = "pill amber";
      pill.textContent = "SIMULATED";
      banner.className = "verdict-banner warn";
      banner.textContent = "No Legal Hold active — local vault deletion is permitted (demo retains sample records for testing).";
      logAudit("vault.delete", "INFO", "Permitted (legal_hold=false; demo preserved)", performance.now() - t0);
    }
  }

  /* --- Tab 2: Scoped AI Assistant Access --- */
  async function runMintAgentToken() {
    const t0 = performance.now();
    state.agentToken = await V.mintAgentToken({
      allowedFields: ["insurance.active_through", "warranty.coverage_years"],
      ttlMinutes: 15,
      signer: state.ownerSigner,
      vaultRootHex: state.combinedAnchor.merkle_root_hex,
    });
    $("agent-token-pill").className = "pill emerald";
    $("agent-token-pill").textContent = "Active (15 min)";
    $("agent-token-id").textContent = state.agentToken.payload.token_id;
    $("agent-token-sig").textContent = shortHex(state.agentToken.signatureHex, 24);
    $("agent-query-pill").className = "pill emerald";
    $("agent-query-pill").textContent = "Token Ready";
    $("agent-verdict").className = "verdict-banner pass";
    $("agent-verdict").textContent = "Pass created: " + state.agentToken.payload.token_id + ". It answers only the two allowed questions, for 15 minutes.";
    setKvList("agent-query-details", []);
    logAudit("grant_agent_read", "PASS", "token=" + state.agentToken.payload.token_id + " ttl=15m", performance.now() - t0);
  }

  async function runAgentQuery(field) {
    const t0 = performance.now();
    const res = await V.evaluateAgentQuery({
      token: state.agentToken,
      field,
      revokedSet: state.revokedTokens,
      resolveField: (f) => {
        if (f === "insurance.active_through") {
          const p = V.exportSelectiveProof(state.records.homeowners_policy, "active_through");
          const v = V.verifyProofBundle(p);
          return { value: p.disclosed.value, rootHex: v.root_hex, proofState: v.state };
        }
        const p = V.exportSelectiveProof(state.records.hvac_warranty_escrow, "coverage_years");
        const v = V.verifyProofBundle(p);
        return { value: p.disclosed.value, rootHex: v.root_hex, proofState: v.state };
      },
    });

    const pill = $("agent-query-pill");
    const banner = $("agent-verdict");
    if (res.ok) {
      pill.className = "pill emerald";
      pill.textContent = "VERIFIED";
      banner.className = "verdict-banner pass";
      banner.textContent = "Answered: '" + field + "' is '" + res.value + "', with a proof that matches the records fingerprint.";
      setKvList("agent-query-details", [
        ["queried_field", field, ""],
        ["decision", "ALLOWED • VERIFIED", "emerald"],
        ["disclosed_value", res.value, "emerald"],
        ["merkle_root", shortHex(res.proofRootHex, 24), ""],
      ]);
      logAudit("agent_query", "PASS", field + " -> " + res.value, performance.now() - t0);
    } else {
      pill.className = "pill crimson";
      pill.textContent = res.state === "REVOKED" ? "REVOKED" : "ACCESS DENIED";
      banner.className = "verdict-banner fail";
      banner.textContent = (res.state === "REVOKED" ? "Refused: " : "Refused: ") + plainReason(res.reason);
      setKvList("agent-query-details", [
        ["queried_field", field, ""],
        ["decision", res.state === "REVOKED" ? "REVOKED (FAIL-CLOSED)" : "ACCESS DENIED (Out of Scope)", "crimson"],
        ["disclosed_value", "NONE", "crimson"],
      ]);
      logAudit("agent_query", res.state, field + " blocked: " + res.reason, performance.now() - t0);
    }
  }

  function runRevokeAgentToken() {
    const t0 = performance.now();
    if (!state.agentToken) return;
    const id = state.agentToken.payload.token_id;
    state.revokedTokens.add(id);
    $("agent-token-pill").className = "pill crimson";
    $("agent-token-pill").textContent = "REVOKED";
    $("agent-query-pill").className = "pill crimson";
    $("agent-query-pill").textContent = "REVOKED";
    $("agent-verdict").className = "verdict-banner fail";
    $("agent-verdict").textContent = "Pass revoked: " + id + " no longer works. Every question asked with it is refused.";
    logAudit("revoke_agent_token", "REVOKED", "token=" + id + " added to revocation set", performance.now() - t0);
  }

  /* --- Tab 3: Loyalty & Perk Pass --- */
  async function runIssueLoyaltyPass() {
    const t0 = performance.now();
    state.loyaltyPass = await V.issueLoyaltyPass({
      issuer: "Premier Home Services",
      title: "Annual HVAC Tune-Up Voucher",
      vaultRootHex: state.combinedAnchor.merkle_root_hex,
      signer: state.issuerSigner,
    });
    $("perk-id").textContent = state.loyaltyPass.payload.pass_id;
    $("perk-root").textContent = shortHex(state.loyaltyPass.payload.vault_commitment, 22);
    $("perk-nullifier").textContent = shortHex(state.loyaltyPass.payload.nullifier, 22);
    $("perk-remaining-pill").className = "pill emerald";
    $("perk-remaining-pill").textContent = "1 of 1 Remaining";
    $("perk-status-pill").className = "pill";
    $("perk-status-pill").textContent = "Unredeemed";
    $("perk-verdict").className = "verdict-banner idle";
    $("perk-verdict").textContent = "Voucher ready. Click 'Redeem voucher' to check the issuer's signature and use it up.";
    setKvList("perk-details", []);
    logAudit("issue_loyalty_pass", "PASS", "pass=" + state.loyaltyPass.payload.pass_id + " issuer=Premier Home Services", performance.now() - t0);
  }

  async function runRedeemPerk() {
    const t0 = performance.now();
    const res = await V.redeemLoyaltyPass({
      pass: state.loyaltyPass,
      spentNullifiers: state.spentNullifiers,
    });
    const pill = $("perk-status-pill");
    const rem = $("perk-remaining-pill");
    const banner = $("perk-verdict");
    if (res.ok) {
      rem.className = "pill amber";
      rem.textContent = "0 of 1 Remaining";
      pill.className = "pill emerald";
      pill.textContent = "REDEEMED";
      banner.className = "verdict-banner pass";
      banner.textContent = "Voucher redeemed. The issuer's signature checked out and the voucher is used up. Click again to see a repeat refused.";
      setKvList("perk-details", [
        ["decision", "REDEEMED (PASS)", "emerald"],
        ["remaining", "0 of 1", ""],
        ["receipt_sha256", shortHex(res.receiptHash, 24), "emerald"],
        ["spent_nullifier", shortHex(res.nullifier, 24), ""],
      ]);
      logAudit("redeem_perk", "PASS", "pass=" + state.loyaltyPass.payload.pass_id + " receipt=" + shortHex(res.receiptHash, 16), performance.now() - t0);
    } else {
      pill.className = "pill crimson";
      pill.textContent = "REPLAY BLOCKED";
      banner.className = "verdict-banner fail";
      banner.textContent = "Refused: this voucher was already redeemed, and a voucher works only once.";
      setKvList("perk-details", [
        ["decision", "REPLAY BLOCKED", "crimson"],
        ["reason", "Already Redeemed — Single-use nullifier spent", "crimson"],
        ["nullifier", shortHex(res.nullifier, 24), "crimson"],
      ]);
      logAudit("redeem_perk", "REPLAY", "Replay blocked for pass=" + state.loyaltyPass.payload.pass_id, performance.now() - t0);
    }
  }

  /* --- Bootstrap --- */
  async function init() {
    const t0 = performance.now();
    const [ownerSigner, issuerSigner, buyer] = await Promise.all([
      V.generateSigningIdentity(),
      V.generateSigningIdentity(),
      V.generateBuyerIdentity(),
    ]);
    state.ownerSigner = ownerSigner;
    state.issuerSigner = issuerSigner;
    state.buyer = buyer;

    $("buyer-address").textContent = buyer.address;
    $("buyer-fp").textContent = buyer.fingerprint;

    for (const meta of CARD_META) {
      const rec = await V.createLocalRecord({ kind: meta.kind, passphrase: PASS });
      V.sealAnchor(rec, state.epochSeq);
      rec.cipher_sha256 = V.sha256Hex(V.hexToBytes(rec.encrypted.ciphertext_hex));
      state.records[meta.kind] = rec;
    }

    state.combinedAnchor = V.sealCombinedVaultAnchor(Object.values(state.records), state.epochSeq);
    renderVaultCards();
    renderMilestones();
    renderByteMap(state.records.hvac_warranty_escrow.anchor.op_return_hex);
    updateMetrics();
    logAudit("vault.preload", "PASS", "3 records encrypted and fingerprinted (75-byte note)", performance.now() - t0);

    // Pre-populate initial insurance ciphertext & loyalty pass so UI looks rich on load
    const enc = state.records.homeowners_policy.encrypted;
    $("proof-cipher").textContent =
      "alg: " + enc.alg + " (PBKDF2 100k)\n" +
      "iv:  " + enc.iv_hex + "\n" +
      "ct:  " + enc.ciphertext_hex.slice(0, 140) + "… (" + (enc.ciphertext_hex.length / 2) + " bytes)";
    setKvList("proof-claims", [
      ["insured", "Pending proof…", ""],
      ["coverage", "Pending proof…", ""],
      ["active_through", "Pending proof…", ""],
      ["policy_number", "Hidden (encrypted)", ""],
    ]);

    await runIssueLoyaltyPass();

    // Wire events
    $("btn-hero-prove").addEventListener("click", () => runProveInsured(true));
    $("btn-hero-verify").addEventListener("click", () => runVerifyAnchor(true));
    $("btn-anchor-all").addEventListener("click", runAnchorAll);
    $("btn-tamper").addEventListener("click", runTamperProof);
    $("btn-restore").addEventListener("click", runRestoreProof);

    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.addEventListener("click", () => selectTab(b.dataset.tab));
    });

    $("toggle-legal-hold").addEventListener("change", (e) => onToggleLegalHold(e.target.checked));
    $("btn-transfer-vault").addEventListener("click", runTransferVault);
    $("btn-delete-vault").addEventListener("click", runDeleteVault);

    $("btn-mint-agent").addEventListener("click", runMintAgentToken);
    $("btn-revoke-agent").addEventListener("click", runRevokeAgentToken);
    document.querySelectorAll("[data-ai-field]").forEach((b) => {
      b.addEventListener("click", () => runAgentQuery(b.dataset.aiField));
    });

    $("btn-redeem-perk").addEventListener("click", runRedeemPerk);
    $("btn-reset-perk").addEventListener("click", runIssueLoyaltyPass);
  }

  /* Read-only access to selected facts and their proofs for the home-file view. */
  globalThis.HomeProofs = {
    ready: function () { return !!state.combinedAnchor; },
    check: function (kind, fields) {
      const rec = state.records[kind];
      if (!rec) return null;
      return fields.map(function (field) {
        let bundle = V.exportSelectiveProof(rec, field);
        if (kind === "homeowners_policy" && state.isTampered && state.tamperedProofs) {
          const t = state.tamperedProofs.find(function (b) { return b.disclosed.name === field; });
          if (t) bundle = t;
        }
        const verdict = V.verifyProofBundle(bundle);
        return {
          field: field,
          value: verdict.valid ? bundle.disclosed.value : null,
          valid: verdict.valid,
          root: verdict.root_hex,
          anchor: rec.anchor.op_return_hex
        };
      });
    },
    insuranceTampered: function () { return !!state.isTampered; }
  };

  init().catch((err) => {
    console.error("Vault init error:", err);
  });
})();
