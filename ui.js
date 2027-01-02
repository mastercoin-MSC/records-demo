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
    changed();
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
    syncEscrow();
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
    const items = Array.from(document.querySelectorAll("#milestone-list .milestone-item"));
    changed();
    const released = items.filter((item) => item.classList.contains("released")).length;
    const total = items.length;
    if (!total) return;
    if (released === total) {
      $("pro-title").textContent = "All work paid";
      $("pro-line").textContent = "Premier Home Services installed the HVAC on Nov 12. Every escrow milestone has been released.";
      $("pro-orb").classList.add("ok");
    } else if (released >= 2) {
      $("pro-line").textContent = "Premier Home Services installed the HVAC on Nov 12. Equipment delivery and installation sign-off are paid. The final inspection payment is still locked.";
    } else {
      $("pro-line").textContent = "Premier Home Services installed the HVAC on Nov 12. Equipment delivery is paid. Installation sign-off is ready for release, and the final inspection payment is still locked.";
    }
    if (simulatedPass && released !== total) {
      $("pro-line").textContent += " The pass shown above is simulated and does not change the escrow.";
    }
  }
  new MutationObserver(syncEscrow).observe(escrowSummary, { childList: true, characterData: true, subtree: true });
  new MutationObserver(syncEscrow).observe($("milestone-list"), { childList: true });

  function changed() {
    document.dispatchEvent(new CustomEvent("homefile:change"));
  }
  globalThis.HomeUI = {
    setRole: setRole,
    openEvidence: openEvidence,
    closeEvidence: closeEvidence,
    simulated: function () { return simulatedPass; }
  };

  /* --- How it works --- */
  const how = $("how-dialog");
  $("btn-how").addEventListener("click", () => how.showModal());
  $("btn-close-how").addEventListener("click", () => how.close());
  how.addEventListener("click", (e) => {
    if (e.target === how) how.close();
  });

  /* --- Theme toggle --- */
  const themeBtn = $("btn-theme");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const root = document.documentElement;
      const next = root.dataset.theme === "light" ? "dark" : "light";
      root.dataset.theme = next;
      try {
        localStorage.setItem("mastercoin-records-theme", next);
      } catch (e) {}
      const mc = document.querySelector('meta[name="theme-color"]');
      if (mc) mc.setAttribute("content", next === "light" ? "#f4f7fa" : "#070c12");
    });
  }
})();
