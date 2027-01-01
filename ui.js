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
    scheduleConnectors();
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
    document.querySelectorAll("[data-cube-inspection]").forEach((t) => {
      t.textContent = simulatedPass ? "Passed" : "Pending";
      t.classList.toggle("cval-pending", !simulatedPass);
      t.classList.toggle("cval-ok", simulatedPass);
    });
    document.querySelector("#cube-inspection").parentNode.querySelector(".clabel").textContent = simulatedPass ? "Simulated" : "Inspection";
    fitCubeText();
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
    const m = escrowSummary.textContent.match(/\$[\d,]+/);
    if (m) $("cube-escrow").textContent = m[0];
    const items = Array.from(document.querySelectorAll("#milestone-list .milestone-item"));
    items.forEach((item, i) => {
      const tile = document.querySelector('[data-cube-milestone="' + (i + 1) + '"]');
      if (!tile) return;
      const state = item.classList.contains("released") ? "Paid" : item.classList.contains("ready") ? "Ready" : "Locked";
      tile.textContent = state;
      tile.classList.toggle("cval-ok", state === "Paid");
    });
    fitCubeText();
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

  /* --- Keep every cube label inside its tile --- */
  function fitCubeText() {
    document.querySelectorAll(".cube-cell").forEach((cell) => {
      const avail = Number(cell.dataset.size) - 20;
      cell.querySelectorAll("text").forEach((t) => {
        t.style.fontSize = "";
        let size = parseFloat(getComputedStyle(t).fontSize);
        let width = t.getComputedTextLength();
        while (width > avail && size > 8) {
          size = Math.min(size - 0.5, Math.floor((size * avail / width) * 2) / 2);
          t.style.fontSize = size + "px";
          width = t.getComputedTextLength();
        }
        if (width > avail) {
          while (t.textContent.length > 1 && t.getComputedTextLength() > avail) {
            t.textContent = t.textContent.replace(/…$/, "").slice(0, -1) + "…";
          }
        }
      });
    });
  }

  /* --- Connector lines between sources, roles and the home file --- */
  const SVGNS = "http://www.w3.org/2000/svg";
  let connectorFrame = 0;
  function drawConnectors() {
    connectorFrame = 0;
    const stage = document.querySelector(".stage");
    const svg = $("connectors");
    const cube = document.querySelector(".cube-svg");
    const ctm = cube.getScreenCTM();
    if (!ctm) return;
    const box = stage.getBoundingClientRect();
    svg.setAttribute("viewBox", "0 0 " + Math.max(1, box.width) + " " + Math.max(1, box.height));
    svg.replaceChildren();
    const point = (x, y) => {
      const pt = new DOMPoint(x, y).matrixTransform(ctm);
      return { x: pt.x - box.left, y: pt.y - box.top };
    };
    const mobile = window.matchMedia("(max-width: 820px)").matches;
    function add(kind, start, end, active) {
      const path = document.createElementNS(SVGNS, "path");
      let d;
      if (mobile) {
        const mid = (start.y + end.y) / 2;
        d = "M" + start.x + " " + start.y + " C" + start.x + " " + mid + " " + end.x + " " + mid + " " + end.x + " " + end.y;
      } else {
        const mid = (start.x + end.x) / 2;
        d = "M" + start.x + " " + start.y + " C" + mid + " " + start.y + " " + mid + " " + end.y + " " + end.x + " " + end.y;
      }
      path.setAttribute("d", d);
      path.setAttribute("class", "connector-" + kind + (active ? " active" : ""));
      svg.appendChild(path);
      [start, end].forEach((pt) => {
        const dot = document.createElementNS(SVGNS, "circle");
        dot.setAttribute("cx", pt.x);
        dot.setAttribute("cy", pt.y);
        dot.setAttribute("r", 3);
        dot.setAttribute("class", "connector-dot " + kind);
        svg.appendChild(dot);
      });
    }
    const left = -218.23, right = 218.23;
    if (!mobile) {
      const sources = Array.from(document.querySelectorAll(".sources .node"));
      sources.forEach((node, i) => {
        let r = node.querySelector(".node-text").getBoundingClientRect();
        const nr = node.getBoundingClientRect();
        const sourceRight = Math.max.apply(null, sources.map((n) => n.querySelector(".node-text").getBoundingClientRect().right));
        r = { right: sourceRight + 6, top: nr.top, height: nr.height };
        const y = -70 + i * 42;
        add("source", { x: r.right - box.left + 8, y: r.top + r.height / 2 - box.top }, point(left, y), false);
      });
      const roles = Array.from(document.querySelectorAll(".roles .role"));
      roles.forEach((node, i) => {
        const r = node.getBoundingClientRect();
        add("role", { x: r.left - box.left - 8, y: r.top + r.height / 2 - box.top }, point(right, -55 + i * 55), node.classList.contains("active"));
      });
    } else {
      // Top edge runs from the back corner (0,-252) down to the outer corners.
      const sources = Array.from(document.querySelectorAll(".sources .node"));
      sources.forEach((node) => {
        const r = (node.querySelector(".node-text") || node).getBoundingClientRect();
        const start = { x: r.left + r.width / 2 - box.left, y: r.bottom - box.top + 4 };
        const center = point(0, -252).x;
        const outer = point(right, -126).x;
        const f = Math.max(-0.85, Math.min(0.85, (start.x - center) / (outer - center)));
        add("source", start, point(right * f, -252 + 126 * Math.abs(f)), false);
      });
      const roles = Array.from(document.querySelectorAll(".roles .role"));
      roles.forEach((node) => {
        const r = node.getBoundingClientRect();
        const start = { x: r.left + r.width / 2 - box.left, y: r.top - box.top - 4 };
        const center = point(0, 252).x;
        const outer = point(right, 126).x;
        const f = Math.max(-0.85, Math.min(0.85, (start.x - center) / (outer - center)));
        add("role", start, point(right * f, 252 - 126 * Math.abs(f)), node.classList.contains("active"));
      });
    }
  }
  function scheduleConnectors() {
    if (!connectorFrame) connectorFrame = requestAnimationFrame(drawConnectors);
  }
  window.addEventListener("resize", scheduleConnectors);
  if (window.ResizeObserver) new ResizeObserver(scheduleConnectors).observe(document.querySelector(".stage"));
  fitCubeText();
  syncEscrow();
  scheduleConnectors();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { fitCubeText(); scheduleConnectors(); });
  }

  /* --- How it works --- */
  const how = $("how-dialog");
  $("btn-how").addEventListener("click", () => how.showModal());
  $("btn-close-how").addEventListener("click", () => how.close());
  how.addEventListener("click", (e) => {
    if (e.target === how) how.close();
  });
})();
