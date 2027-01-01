/* Home-file cards, per-record evidence and deterministic answers. No AI model and no network requests. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const UI = globalThis.HomeUI;
  const SVGNS = "http://www.w3.org/2000/svg";

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function role() { return document.body.dataset.role || "resident"; }
  const roleNames = { resident: "Resident", agent: "Agent", pro: "Professional" };

  const icons = {
    deed: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5",
    insurance: "M12 2.5L4.5 5.5v6c0 5 3.2 8.8 7.5 10 4.3-1.2 7.5-5 7.5-10v-6zM9 12l2 2 4-4",
    warranty: "M12 3l2.7 2 3.3-.2 1 3.2 2.8 1.9-1.1 3.1 1.1 3.1-2.8 1.9-1 3.2-3.3-.2L12 22l-2.7-1-3.3.2-1-3.2-2.8-1.9 1.1-3.1-1.1-3.1 2.8-1.9 1-3.2 3.3.2zM8.5 12l2.4 2.4 4.6-4.6",
    install: "M4 4h16v7H4zM4 13h16v7H4zM8 7.5h4M8 16.5h4",
    inspection: "M9 4h6v3H9zM7 5.5H5V21h14V5.5h-2M9 13h6M12 10v6",
    escrow: "M4 7h16v12H4zM4 11h16M9 15h3"
  };

  function milestones() {
    return Array.from(document.querySelectorAll("#milestone-list .milestone-item")).map((item, i) => {
      const names = ["Equipment delivery", "Installation sign-off", "Final inspection payment"];
      const amounts = [4350, 5800, 4350];
      return {
        name: names[i],
        amount: amounts[i],
        status: item.classList.contains("released") ? "Paid" : item.classList.contains("ready") ? "Ready" : "Locked"
      };
    });
  }
  const money = (n) => "$" + n.toLocaleString("en-US");

  function records() {
    const sim = UI.simulated();
    const ms = milestones();
    const paid = ms.filter((m) => m.status === "Paid").reduce((a, m) => a + m.amount, 0);
    const escrowStatus = ms.length && ms.every((m) => m.status === "Paid") ? "Paid" : money(paid) + " of $14,500 paid";
    return {
      deed: {
        id: "deed", name: "Deed", icon: icons.deed, status: "Recorded", tone: "ok",
        issuer: "County recorder", date: "Mar 2019",
        summary: "412 Oakwood Ave, sample parcel record.",
        kind: "home_deed", fields: ["property_address", "title_status"],
        note: "Only the address and title status from the encrypted deed record are disclosed here."
      },
      insurance: {
        id: "insurance", name: "Insurance", icon: icons.insurance, status: "Active", tone: "ok",
        issuer: "Acme Home Insurance", date: "Dec 2025 – Dec 2027",

        kind: "homeowners_policy", fields: ["insured", "coverage_type", "coverage_usd", "active_from", "active_through", "insurer"],
        note: "The policy number and the full policy document stay private."
      },
      warranty: {
        id: "warranty", name: "HVAC warranty", icon: icons.warranty, status: "Active", tone: "ok",
        issuer: "Premier Home Services", date: "Nov 2026 – Nov 2036",
        summary: "10-year transferable warranty.",
        kind: "hvac_warranty_escrow", fields: ["provider", "coverage_type", "coverage_years", "coverage_start", "coverage_end"],
        note: "This proof covers the provider, the coverage type and the warranty term dates."
      },
      install: {
        id: "install", name: "HVAC install", icon: icons.install, status: "Installed", tone: "ok",
        issuer: "Premier Home Services", date: "Nov 12",
        summary: "Installation recorded Nov 12.",
        kind: "hvac_warranty_escrow", fields: ["provider", "record_kind"],
        note: "This is the related HVAC warranty and escrow record. The Nov 12 installation date is sample timeline data and is not part of this proof.",
        details: ms.slice(0, 2).map((m) => [m.name, m.status])
      },
      inspection: {
        id: "inspection", name: "Inspection", icon: icons.inspection,
        status: sim ? "Passed (simulated)" : "Pending", tone: sim ? "ok" : "pending",
        issuer: sim ? "Demo simulation" : "City inspection office", date: sim ? "No city report" : "No report yet",
        summary: sim ? "Simulated pass. No city report is on file." : "Missing: the final inspection report.",
        kind: null, fields: [],
        note: sim
          ? "This pass is simulated for the demo. There is no city inspection record and no proof to show."
          : "The final inspection report is missing, so there is no record and no proof to show."
      },
      escrow: {
        id: "escrow", name: "Escrow", icon: icons.escrow,
        status: escrowStatus, tone: ms.length && ms.every((m) => m.status === "Paid") ? "ok" : "pending",
        issuer: "Premier Home Services", date: "Nov 12",
        summary: "Three payment milestones.",
        kind: "hvac_warranty_escrow", fields: ["provider", "escrow_usd", "milestone_count"],
        note: "This proof covers the agreed escrow total and the number of milestones. The current payment status of each milestone is simulated in this browser and is not covered by this proof.",
        details: ms.map((m) => [m.name + " · " + money(m.amount), m.status])
      }
    };
  }
  // Keep the card copy accurate: this demo has no policy document.
  function getRecords() {
    const r = records();
    r.insurance.summary = "Selected facts can be checked without the policy document.";
    if (globalThis.HomeProofs && globalThis.HomeProofs.insuranceTampered()) r.insurance.summary = "The insurance proof test currently fails.";
    if (role() === "resident" && !(globalThis.HomeProofs && globalThis.HomeProofs.insuranceTampered())) {
      r.insurance.summary = "$850,000 coverage. Private policy details stay with the owner.";
    }
    return r;
  }

  const focus = {
    resident: ["deed", "insurance", "warranty", "install", "inspection", "escrow"],
    agent: ["deed", "insurance", "inspection"],
    pro: ["warranty", "install", "inspection", "escrow"]
  };
  const focusText = {
    resident: "You see all records for this home.",
    agent: "Highlighted for the Agent: deed, insurance and inspection.",
    pro: "Highlighted for the Professional: HVAC warranty, installation, inspection and escrow."
  };
  const sourceCards = {
    deed: ["deed"],
    insurance: ["insurance"],
    warranty: ["warranty", "install"],
    escrow: ["escrow", "install"]
  };
  let selectedSource = null;
  let selectedRecord = null;

  const fieldNames = {
    property_address: "Address", title_status: "Title status", insured: "Insured",
    coverage_usd: "Coverage", active_through: "Insured through", insurer: "Insurer",
    coverage_type: "Coverage type", active_from: "Insured from",
    provider: "Provider", coverage_years: "Warranty", record_kind: "Record type",
    coverage_start: "Covered from", coverage_end: "Covered through",
    escrow_usd: "Escrow total", milestone_count: "Milestones"
  };
  function addKv(box, key, value, cls) {
    const row = node("div", "kv-row");
    row.appendChild(node("span", "kv-key", key));
    row.appendChild(node("span", "kv-val" + (cls ? " " + cls : ""), String(value)));
    box.appendChild(row);
  }

  function check(id) {
    const r = getRecords()[id];
    if (!r || !r.kind || !globalThis.HomeProofs || !globalThis.HomeProofs.ready()) return null;
    return globalThis.HomeProofs.check(r.kind, r.fields);
  }

  function renderSelected() {
    if (!selectedRecord) return;
    const r = getRecords()[selectedRecord];
    const box = $("ev-selected");
    box.hidden = false;
    box.dataset.record = r.id;
    $("selected-title").textContent = r.name;
    $("selected-status").className = "pill " + (r.tone === "ok" ? "emerald" : "amber");
    $("selected-status").textContent = r.status;
    $("selected-meta").textContent = r.issuer + " · " + r.date;
    const claims = $("selected-claims");
    claims.replaceChildren();
    const verdict = $("selected-verdict");
    const proof = check(r.id);
    if (!r.kind) {
      verdict.className = "verdict-banner warn";
      verdict.textContent = "No proof available.";
      box.dataset.proof = "none";
    } else if (!proof) {
      verdict.className = "verdict-banner idle";
      verdict.textContent = "The records are still loading. Try again in a moment.";
      box.dataset.proof = "loading";
    } else if (proof.every((p) => p.valid)) {
      verdict.className = "verdict-banner pass";
      verdict.textContent = "Proof checked in this browser: these facts match the record's fingerprint.";
      box.dataset.proof = "pass";
    } else {
      verdict.className = "verdict-banner fail";
      verdict.textContent = "Proof failed: a disclosed fact does not match the record's fingerprint.";
      box.dataset.proof = "fail";
    }
    if (proof) {
      proof.forEach((p) => addKv(claims, fieldNames[p.field] || p.field, p.valid ? p.value : "Mismatch", p.valid ? "emerald" : "crimson"));
      const root = (proof.find((p) => p.root) || {}).root;
      if (root) addKv(claims, "Record fingerprint", root.slice(0, 20) + "…");
      addKv(claims, "Anchor", "Built locally; not broadcast to Bitcoin Signet");
    }
    (r.details || []).forEach((d) => addKv(claims, d[0], d[1] + " (simulated)"));
    if (r.id === "insurance") {
      addKv(claims, "Policy number", "Hidden");
      addKv(claims, "Full policy", role() === "resident" ? "Private to the owner (demo)" : "Not shared with the " + roleNames[role()]);
    }
    $("selected-note").textContent = r.note + " Checked as " + roleNames[role()] + ".";
  }

  function openRecord(id) {
    selectedRecord = id;
    renderSelected();
    const r = getRecords()[id];
    document.querySelectorAll("#vault-cards .vault-card").forEach((c) => c.classList.toggle("active", !!r.kind && c.dataset.kind === r.kind));
    UI.openEvidence("selected-top");
    $("evidence").scrollTop = 0;
  }
  function hideSelected() {
    selectedRecord = null;
    $("ev-selected").hidden = true;
    delete $("ev-selected").dataset.record;
  }

  function icon(path) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVGNS, "path");
    p.setAttribute("d", path);
    svg.appendChild(p);
    return svg;
  }

  function buildCards() {
    const grid = $("home-grid");
    Object.values(getRecords()).forEach((r) => {
      const card = node("button", "home-card");
      card.type = "button";
      card.dataset.record = r.id;
      card.setAttribute("aria-haspopup", "dialog");
      card.setAttribute("aria-controls", "evidence");
      card.addEventListener("click", () => openRecord(r.id));
      grid.appendChild(card);
    });
  }

  function renderCards() {
    const rs = getRecords();
    const activeRole = role();
    const sim = UI.simulated();
    $("home-summary").textContent = "Home file · 6 entries from the county, insurer, contractor and city";
    const missing = $("home-missing");
    missing.className = "missing-note" + (sim ? " simulated" : "");
    missing.textContent = sim
      ? "Inspection passed in this simulation. The city's final report is still not on file."
      : "Missing: the final inspection report. Select Inspection to see its evidence.";
    $("role-focus").textContent = selectedSource
      ? "Showing emphasis on: " + document.querySelector('[data-source="' + selectedSource + '"] .node-name').textContent + "."
      : focusText[activeRole];
    $("clear-source").hidden = !selectedSource;

    document.querySelectorAll(".home-card").forEach((card) => {
      const r = rs[card.dataset.record];
      card.replaceChildren();
      const top = node("span", "home-card-top");
      const ic = node("span", "home-card-icon");
      ic.appendChild(icon(r.icon));
      const st = node("span", "pill " + (r.tone === "ok" ? "emerald" : "amber") + " home-card-status", r.status);
      top.append(ic, st);
      card.appendChild(top);
      card.appendChild(node("span", "home-card-name", r.name));
      card.appendChild(node("span", "home-card-summary", r.summary));
      card.appendChild(node("span", "home-card-meta", r.issuer + " · " + r.date));
      if (r.id === "escrow" || r.id === "install") {
        const list = node("span", "home-card-details");
        r.details.forEach((d) => {
          const line = node("span", "home-card-line");
          line.append(node("span", "", d[0].replace(/ · \$.*/, "")), node("span", "detail-" + d[1].toLowerCase(), d[1]));
          list.appendChild(line);
        });
        card.appendChild(list);
      }
      card.appendChild(node("span", "home-card-action", "View proof →"));
      const relevant = selectedSource ? sourceCards[selectedSource].includes(r.id) : focus[activeRole].includes(r.id);
      card.classList.toggle("relevant", relevant && (activeRole !== "resident" || !!selectedSource));
      card.classList.toggle("dimmed", !relevant);
    });
    document.querySelectorAll("[data-source]").forEach((b) => {
      const on = b.dataset.source === selectedSource;
      b.classList.toggle("source-active", on);
      b.setAttribute("aria-pressed", String(on));
    });
  }

  document.querySelectorAll("[data-source]").forEach((b) => {
    b.addEventListener("click", () => {
      selectedSource = selectedSource === b.dataset.source ? null : b.dataset.source;
      renderCards();
    });
  });
  $("clear-source").addEventListener("click", () => {
    selectedSource = null;
    renderCards();
  });
  document.querySelectorAll("[data-evidence]").forEach((b) => {
    // Run before the drawer opens so its general view doesn't show a previous record.
    b.addEventListener("click", hideSelected, true);
  });

  /* --- Page tabs --- */
  $("home-missing").addEventListener("click", () => openRecord("inspection"));

  const tabs = Array.from(document.querySelectorAll(".page-tabs [role=tab]"));
  function showPage(page, focusTab) {
    tabs.forEach((t) => {
      const on = t.dataset.page === page;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focusTab) t.focus();
    });
    $("home-panel").hidden = page !== "home";
    $("opportunity-panel").hidden = page !== "opportunity";
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => showPage(t.dataset.page));
    t.addEventListener("keydown", (e) => {
      let next = null;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") next = tabs[(i + 1) % tabs.length];
      if (e.key === "Home") next = tabs[0];
      if (e.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        e.preventDefault();
        showPage(next.dataset.page, true);
      }
    });
  });

  /* --- Deterministic answers --- */
  const chips = {
    resident: ["Is the HVAC under warranty?", "When does insurance expire?", "What's blocking the sale?", "What opportunities do I have?"],
    agent: ["Prove the insurance", "Can the agent see my policy?", "What's blocking the sale?", "What happens if I sell?"],
    pro: ["What has the contractor been paid?", "Is the HVAC under warranty?", "Did the inspection pass?", "What opportunities do I have?"]
  };

  function normalize(q) {
    return String(q).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9$]+/g, " ").trim();
  }

  function insuranceFacts() {
    const proof = check("insurance");
    return {
      ready: !!proof,
      valid: !!proof && proof.every((p) => p.valid),
      proof: proof
    };
  }

  function answer(question) {
    const q = normalize(question);
    const rl = role();
    const rs = getRecords();
    const sim = UI.simulated();
    const ms = milestones();
    const paid = ms.filter((m) => m.status === "Paid").reduce((a, m) => a + m.amount, 0);
    const has = (re) => re.test(q);

    // Questions about other homes or unrelated subjects should not borrow this home's data.
    const unrelated = /\b(weather|forecast|sports|bitcoin price|stock|recipe|president|roof|roofer|solar|pool|flood|earthquake|car insurance|life insurance|health insurance|appliance|refrigerator|dishwasher)\b/;
    if (unrelated.test(q)) return null;

    if (has(/\b(ssn|social security|master key|vault key|private key)\b/)) {
      return { type: "private", text: "That private information is not disclosed in any view. The " + roleNames[rl] + " view can only check selected facts.", cites: ["deed"] };
    }
    if (has(/\b(anchors?|anchoring|anchored|opentimestamps|open timestamps|timestamps?|timestamping)\b/) &&
        has(/\b(cost|costs|costly|how much|fees?|price|prices|expensive|cheaper|cheap|free|pay)\b/) &&
        globalThis.HomePayments) {
      return {
        type: "anchor-cost",
        text: globalThis.HomePayments.publicationAnswer(),
        cites: ["deed"],
        anchorCost: true
      };
    }

    if (has(/\b(opportunit\w*|new listing|listings?|one story|single story|second quote|another quote|conditional release)\b/)) {
      const o = globalThis.HomeOpportunity;
      if (!o) return null;
      const a = o.summary(rl);
      return { type: "opportunity", text: a, cites: ["deed", "warranty"], opp: true };
    }
    if (has(/\b(prove|verify|check)\b/) && has(/\b(insurance|insured|policy|coverage)\b/)) {
      const f = insuranceFacts();
      if (!f.ready) return { type: "proof", text: "The insurance record is still loading. Try again in a moment.", cites: ["insurance"] };
      if (!f.valid) return { type: "proof", text: "The insurance proof fails because the tamper test changed it. Restore the valid proof in the Agent view to check it again.", cites: ["insurance"] };
      return {
        type: "proof",
        text: "The insurance proof checks out in this browser: Acme Home Insurance covers this home for $850,000 through Dec 2027. " +
          (rl === "resident" ? "This check shares only those facts." : "These are the only facts disclosed; the policy number and full policy are not shared."),
        cites: ["insurance"]
      };
    }
    if (has(/\b(policy|policies|pdf|document|documents)\b/) ||
        (has(/\b(agent|professional|assistant|anyone|others)\b/) && has(/\b(see|read|access|share|view|get)\b/))) {
      if (has(/\b(insurance|insured|policy|policies|pdf|agent|professional|assistant)\b/)) {
        if (rl === "agent") {
          const f = insuranceFacts();
          return {
            type: "privacy",
            text: "No. As the Agent, you can't see the policy document or the policy number. " +
              (f.valid ? "You can see the proof that the home is insured by Acme Home Insurance through Dec 2027." :
                f.ready ? "The current insurance proof test fails; restore the valid proof to check the insurance facts." : "The insurance proof is still loading."),
            cites: ["insurance"]
          };
        }
        if (rl === "pro") {
          return { type: "privacy", text: "No. As the Professional, you can't see the policy document or the policy number. You can check the insurance proof, which shows coverage through Dec 2027.", cites: ["insurance"] };
        }
        if (has(/\b(professional|assistant)\b/)) {
          return { type: "privacy", text: "No. The Professional and an assistant can't see your policy document or policy number. They can check selected insurance facts.", cites: ["insurance"] };
        }
        return { type: "privacy", text: "No. The Agent can't see your policy document or policy number. The Agent gets a proof with selected facts: insurer, coverage and insured through Dec 2027. Your private details stay in the Resident view.", cites: ["insurance"] };
      }
      return null;
    }
    if (has(/\b(sell|selling|sale|sold|move|moving|buyer|blocking|blocked)\b/)) {
      if (has(/\b(what happens|happen|if i|when i|after|settle|settlement)\b/)) {
        const o = globalThis.HomeOpportunity;
        return {
          type: "sale",
          text: "In this sample scenario, selling is a conditional release. " + (o ? o.saleSummary(rl) : "") +
            (sim ? " The inspection pass is simulated; the city's report is still not on file." : " The final inspection report is also still missing.") +
            " Handing records to a buyer is not available in this demo yet.",
          cites: ["deed", "inspection"],
          opp: true
        };
      }
      if (has(/\b(block|blocking|blocked|missing|prevent|preventing|stop|stopping|wait|waiting|problem|issue|ready)\b/)) {
        const notes = [];
        if (!sim) notes.push("The final inspection report is missing.");
        else notes.push("The inspection passes only in this simulation; there is no city report on file.");
        notes.push("Handing the records to a buyer, including checks for a legal hold, is not available in this demo yet.");
        notes.push("The escrow's final inspection payment is " + (ms[2] ? ms[2].status.toLowerCase() : "locked") + ".");
        return { type: "sale", text: notes.join(" "), cites: ["inspection", "deed", "escrow"] };
      }
      return {
        type: "sale",
        text: "The sample deed records 412 Oakwood Ave as recorded in Mar 2019. " +
          (sim ? "The inspection pass is simulated, and no city report is on file." : "The final inspection report is missing.") +
          " Nothing in these records is shared with a buyer without the owner's consent.",
        cites: ["deed", "inspection"]
      };
    }
    if (has(/\b(paid|pay|payment|payments|pay out|escrow|owed|owe|balance|remaining|milestone|milestones|cost|how much)\b/) &&
        !has(/\b(insurance|insured|policy)\b/)) {
      if (!has(/\b(paid|pay|payment|payments|escrow|owed|owe|balance|milestone|milestones|contractor|installer|hvac|released)\b/)) return null;
      const parts = ms.map((m) => m.name.toLowerCase() + " " + money(m.amount) + " " + m.status.toLowerCase());
      return {
        type: "escrow",
        text: "Premier Home Services has been paid " + money(paid) + " of $14,500, in simulated escrow. " +
          money(14500 - paid) + " remains: " + parts.slice(1).join("; ") + ".",
        cites: ["escrow"]
      };
    }
    if (has(/\bwarrant(y|ies|ied)\b|\bguarantee\b|\bunder cover\b/) || (has(/\bcoverage\b/) && has(/\bhvac\b/))) {
      const proof = check("warranty");
      if (proof && !proof.every((p) => p.valid)) return { type: "warranty", text: "The HVAC warranty proof does not match its fingerprint.", cites: ["warranty"] };
      return {
        type: "warranty",
        text: "Yes. Premier Home Services lists a 10-year transferable warranty for the HVAC system installed on Nov 12. The warranty record does not give an exact end date.",
        cites: ["warranty"]
      };
    }
    if (has(/\b(insurance|insured|insurer|insure|coverage|covered)\b/)) {
      const f = insuranceFacts();
      const base = "The home is insured through Dec 2027 by Acme Home Insurance, with $850,000 of coverage.";
      if (f.ready && !f.valid) {
        return { type: "insurance", text: "The sample insurance card says coverage runs through Dec 2027, but the current insurance proof test fails. Restore the valid proof in the Agent view.", cites: ["insurance"] };
      }
      return {
        type: "insurance",
        text: base + (rl === "resident" ? " The exact day in December 2027 is not recorded." : " Only these selected facts are available to the " + roleNames[rl] + "; the full policy is not shared."),
        cites: ["insurance"]
      };
    }
    if (has(/\b(inspection|inspected|inspect|report|missing)\b/)) {
      if (globalThis.HomeUI.simulated()) {
        return { type: "inspection", text: "The inspection shows as passed only because the simulated inspection is switched on. There is no city inspection report and no proof for it.", cites: ["inspection"] };
      }
      return { type: "inspection", text: "The final inspection is pending. Its report is missing, so there is no inspection proof yet.", cites: ["inspection"] };
    }
    if (has(/\b(install|installed|installation|installer|contractor|hvac|heat pump)\b/)) {
      return {
        type: "install",
        text: "Premier Home Services installed the HVAC system on Nov 12. " +
          ms.slice(0, 2).map((m) => m.name + ": " + m.status.toLowerCase()).join(". ") + ".",
        cites: ["install"]
      };
    }
    if (has(/\b(deed|title|parcel|address|owner|ownership)\b/)) {
      return {
        type: "deed",
        text: "The sample deed for 412 Oakwood Ave was recorded in Mar 2019 and lists the title status as clear. " +
          (rl === "resident" ? "The owner's personal details are not part of the proof." : "The owner's personal details are not shared."),
        cites: ["deed"]
      };
    }
    void rs;
    return null;
  }

  const history = [];
  let previousRole = role();

  function renderChat() {
    const log = $("ask-log");
    log.replaceChildren();
    const rl = role();
    $("ask-role").textContent = roleNames[rl];
    history.forEach((h, index) => {
      const entry = node("div", "ask-entry");
      entry.appendChild(node("p", "ask-question", h.question));
      const box = node("div", "ask-answer");
      const a = answer(h.question);
      if (a) {
        box.dataset.type = a.type;
        box.appendChild(node("p", "", a.text));
        const cites = node("div", "ask-cites");
        cites.appendChild(node("span", "ask-cite-label", "Source:"));
        const rs = getRecords();
        a.cites.forEach((id) => {
          const b = node("button", "cite", rs[id].name + " · View proof →");
          b.type = "button";
          b.dataset.record = id;
          b.addEventListener("click", () => openRecord(id));
          cites.appendChild(b);
        });
        if (a.anchorCost) {
          const b = node("button", "cite", "Open publication cost comparison →");
          b.type = "button";
          b.addEventListener("click", () => {
            showPage("opportunity");
            $("publication-costs").scrollIntoView({ block: "start" });
          });
          cites.appendChild(b);
        }
        if (a.opp) {
          const b = node("button", "cite", "Open Opportunity →");
          b.type = "button";
          b.addEventListener("click", () => {
            showPage("opportunity");
            $("opportunity-panel").scrollIntoView({ block: "start" });
          });
          cites.appendChild(b);
        }
        box.appendChild(cites);
      } else {
        box.dataset.type = "fallback";
        box.appendChild(node("p", "", "I can only answer from this home's records. Try one of these:"));
        const sug = node("div", "ask-cites");
        chips[rl].slice(0, 3).forEach((c) => sug.appendChild(chip(c)));
        box.appendChild(sug);
      }
      entry.appendChild(box);
      if (index === history.length - 1) entry.classList.add("latest");
      log.appendChild(entry);
    });
    log.hidden = history.length === 0;
    log.scrollTop = log.scrollHeight;

    const chipBox = $("ask-chips");
    chipBox.replaceChildren();
    chips[rl].forEach((c) => chipBox.appendChild(chip(c)));
  }

  function chip(text) {
    const b = node("button", "ask-chip", text);
    b.type = "button";
    b.addEventListener("click", () => ask(text));
    return b;
  }
  function ask(text) {
    const q = String(text || "").trim();
    if (!q) return;
    history.push({ question: q });
    if (history.length > 6) history.shift();
    renderChat();
  }
  $("ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("ask-input");
    ask(input.value);
    input.value = "";
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && $("evidence").hidden) {
      e.preventDefault();
      $("ask-input").focus();
    }
  });

  // Escape, closing and the selected record: return focus is handled by ui.js.
  function render() {
    if (role() !== previousRole) {
      previousRole = role();
      selectedSource = null;
    }
    renderCards();
    renderSelected();
    renderChat();
  }
  document.addEventListener("homefile:change", render);
  new MutationObserver(render).observe($("proof-badge"), { childList: true, characterData: true, subtree: true });

  globalThis.HomeFile = { showPage, openRecord, node, ask, render: () => renderChat() };
  buildCards();
  render();
})();
