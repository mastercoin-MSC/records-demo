/* Home-records layout: role switch, sources, draft, simulated inspection, evidence drawer. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const body = document.body;

  /* --- Roles --- */
  const roleButtons = Array.from(document.querySelectorAll(".role"));
  function setRole(role) {
    body.dataset.role = role;
    roleButtons.forEach((b) => {
      const on = b.dataset.role === role;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    $("view-resident").hidden = role !== "resident";
    $("view-agent").hidden = role !== "agent";
    $("view-pro").hidden = role !== "pro";
  }
  roleButtons.forEach((b) => b.addEventListener("click", () => setRole(b.dataset.role)));

  /* --- Evidence drawer --- */
  const drawer = $("evidence");
  const scrim = $("scrim");
  let lastFocus = null;
  function openEvidence(section) {
    lastFocus = document.activeElement;
    drawer.hidden = false;
    scrim.hidden = false;
    const target = section && $("ev-" + section);
    if (target) target.scrollIntoView({ block: "start" });
    else drawer.scrollTop = 0;
    $("btn-close-evidence").focus();
  }
  function closeEvidence() {
    drawer.hidden = true;
    scrim.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  document.querySelectorAll("[data-evidence]").forEach((b) => b.addEventListener("click", () => openEvidence(b.dataset.evidence)));
  $("btn-close-evidence").addEventListener("click", closeEvidence);
  scrim.addEventListener("click", closeEvidence);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden) closeEvidence();
  });

  /* --- Sources --- */
  const sourceMap = {
    deed: { kind: "home_deed", section: "records" },
    insurance: { kind: "homeowners_policy", section: "records" },
    warranty: { kind: "hvac_warranty_escrow", section: "records" },
    escrow: { kind: null, section: null },
  };
  document.querySelectorAll("[data-source]").forEach((b) =>
    b.addEventListener("click", () => {
      const src = sourceMap[b.dataset.source];
      if (b.dataset.source === "escrow") {
        setRole("pro");
        return;
      }
      openEvidence(src.section);
      const card = document.querySelector('#vault-cards .vault-card[data-kind="' + src.kind + '"]');
      if (card) {
        document.querySelectorAll("#vault-cards .vault-card").forEach((c) => c.classList.toggle("active", c === card));
        card.scrollIntoView({ block: "nearest" });
      }
    })
  );

  /* --- Resident: draft request --- */
  const draftText =
    "Subject: Final inspection report for 412 Oakwood Ave\n\n" +
    "Hello,\n\n" +
    "Please send the final inspection report for the HVAC installation at 412 Oakwood Ave. " +
    "The contractor logged the installation on Nov 12, but the inspection result is not in the home's records.\n\n" +
    "Thank you,\nResident, 412 Oakwood Ave";
  $("btn-draft").addEventListener("click", () => {
    const box = $("draft-box");
    const open = box.hidden;
    box.hidden = !open;
    $("btn-draft").setAttribute("aria-expanded", String(open));
    if (open) {
      $("draft-text").value = draftText;
      $("draft-note").textContent = "";
    }
  });
  $("btn-copy-draft").addEventListener("click", async () => {
    const ta = $("draft-text");
    try {
      await navigator.clipboard.writeText(ta.value);
      $("draft-note").textContent = "Copied.";
    } catch (e) {
      ta.focus();
      ta.select();
      $("draft-note").textContent = "Selected. Press Ctrl+C or Cmd+C to copy.";
    }
  });

  /* --- Resident: simulate a pass (demo only) --- */
  let simulatedPass = false;
  $("btn-simulate").addEventListener("click", () => {
    simulatedPass = !simulatedPass;
    $("btn-simulate").setAttribute("aria-pressed", String(simulatedPass));
    $("simulate-label").textContent = simulatedPass ? "Undo simulated pass" : "Simulate a pass";
    $("resident-title").textContent = simulatedPass ? "Inspection passed (simulated)" : "Inspection pending";
    $("resident-line").textContent = simulatedPass
      ? "The deed, insurance policy and HVAC warranty for this home are on file. The contractor logged the installation on Nov 12. In this simulation the final inspection passed. This is a demo switch, not a city record."
      : "The deed, insurance policy and HVAC warranty for this home are on file. The contractor logged the installation on Nov 12. The final inspection report is missing.";
    $("resident-orb").classList.toggle("ok", simulatedPass);
    $("tl-inspection").classList.toggle("pending", !simulatedPass);
    $("tl-inspection").classList.toggle("done", simulatedPass);
    $("tl-inspection-state").textContent = simulatedPass ? "Passed (simulated)" : "Pending";
    $("cube-inspection").textContent = simulatedPass ? "Passed" : "Pending";
  });

  /* --- Agent: reuse the existing proof, tamper and restore logic --- */
  $("btn-agent-check").addEventListener("click", () => {
    $("agent-result").hidden = false;
    $("btn-hero-prove").click();
  });
  $("btn-agent-tamper").addEventListener("click", () => {
    $("agent-result").hidden = false;
    $("btn-tamper").click();
  });
  $("btn-agent-restore").addEventListener("click", () => {
    $("agent-result").hidden = false;
    $("btn-restore").click();
  });
  const badge = $("proof-badge");
  function syncAgent() {
    const t = badge.textContent.trim();
    const title = $("agent-title");
    const orb = $("agent-orb");
    orb.classList.remove("ok", "bad");
    if (/tamper/i.test(t)) {
      title.textContent = "Claim does not check out";
      orb.classList.add("bad");
    } else if (/verified/i.test(t)) {
      title.textContent = "Claim verified";
      orb.classList.add("ok");
    } else {
      title.textContent = "Claim to check";
    }
  }
  new MutationObserver(syncAgent).observe(badge, { childList: true, characterData: true, subtree: true });

  /* --- Professional --- */
  $("btn-pro-check").addEventListener("click", () => {
    $("btn-hero-verify").click();
    $("anchor-verdict").hidden = false;
  });
  const escrowSummary = $("escrow-summary");
  function syncEscrow() {
    const m = escrowSummary.textContent.match(/\$[\d,]+/);
    if (m) $("cube-escrow").textContent = m[0] + " paid";
    const released = document.querySelectorAll("#milestone-list .milestone-item.released").length;
    const total = document.querySelectorAll("#milestone-list .milestone-item").length;
    if (total && released === total) {
      $("pro-title").textContent = "All work paid";
      $("pro-line").textContent = "Premier Home Services installed the HVAC on Nov 12. Every escrow milestone has been released.";
      $("pro-orb").classList.add("ok");
    } else if (released >= 2) {
      $("pro-line").textContent = "Premier Home Services installed the HVAC on Nov 12. Equipment delivery and installation sign-off are paid. The final inspection payment is next.";
    }
  }
  new MutationObserver(syncEscrow).observe(escrowSummary, { childList: true, characterData: true, subtree: true });
  new MutationObserver(syncEscrow).observe($("milestone-list"), { childList: true });

  /* --- How it works --- */
  const how = $("how-dialog");
  $("btn-how").addEventListener("click", () => how.showModal());
  $("btn-close-how").addEventListener("click", () => how.close());
  how.addEventListener("click", (e) => {
    if (e.target === how) how.close();
  });
})();
