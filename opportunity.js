/* Opportunity network example. Simulated entirely in this browser with fictional parties. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const V = globalThis.RecordVault;
  const node = globalThis.HomeFile.node;
  const P = globalThis.HomePayments;
  const roleNames = { resident: "Resident", agent: "Agent", pro: "Professional" };

  const goal = { stories: 1, area: "Oakwood", maxPrice: 500000 };
  const listing = { stories: 1, area: "Oakwood", price: 475000, seller: "Leon" };
  const currentHome = { bedrooms: 3, area: "Oakwood" };
  const request = { family: "Nora", bedrooms: 3, area: "Oakwood" };

  const st = {
    consent: false, ownerIntro: false, familyIntro: false,
    a: [false, false], b: [false, false], aReceipts: [null, null], bReceipts: [null, null],
    aFinal: null, timedOut: false, cardPending: null
  };
  const aSteps = [
    { name: "Inspection passed", sats: P.sats("a", 0) },
    { name: "Deed recorded", sats: P.sats("a", 1) }
  ];
  const bSteps = [
    { name: "Buyer inspection passed", sats: P.sats("b", 0) },
    { name: "Deed recorded", sats: P.sats("b", 1) }
  ];
  const dealA = { deal: "A", network: "bitcoin-signet (simulated)", payer: "Mira", payee: "Leon", depends_on: null, milestones: aSteps };
  const dealAHash = V.sha256Hex(JSON.stringify(dealA));
  const dealB = { deal: "B", network: "bitcoin-signet (simulated)", payer: "Nora", payee: "Mira", depends_on: dealAHash, milestones: bSteps };
  const dealBHash = V.sha256Hex(JSON.stringify(dealB));

  let share = null;
  let shareBusy = false;
  let issuer = null;

  const role = () => document.body.dataset.role || "resident";
  const isOwner = () => role() === "resident";
  const listingFits = () => listing.stories === goal.stories && listing.area === goal.area && listing.price < goal.maxPrice;
  function secondMatch() {
    // Don't run or return the second comparison until the owner consents.
    if (!st.consent) return null;
    return listingFits() && currentHome.bedrooms >= request.bedrooms && currentHome.area === request.area;
  }
  const introduced = () => st.consent && st.ownerIntro && st.familyIntro && secondMatch() === true;

  function button(text, id, fn, disabled) {
    const b = node("button", "btn btn-secondary", text);
    b.type = "button";
    b.id = id;
    b.disabled = !!disabled;
    b.addEventListener("click", fn);
    return b;
  }
  function say(text) { $("opp-settle-msg").textContent = text; }

  function setConsent(on) {
    if (!isOwner()) {
      $("opp-consent").checked = st.consent;
      return;
    }
    st.consent = on;
    if (!on) {
      // Withdraw future sharing. Payments already simulated remain in history.
      st.ownerIntro = false;
      st.familyIntro = false;
    }
    update();
  }

  function release(deal, i) {
    if (!isOwner()) {
      say("Switch to the Resident view to act as the owner.");
      return;
    }
    if (!introduced()) {
      say("Refused: both sides must agree to an introduction, and the owner's consent must be on.");
      return;
    }
    if (st.timedOut) {
      say("Refused: this simulated run timed out. Reset the settlement to try again.");
      return;
    }
    const done = st[deal];
    if (done[i]) {
      say("This milestone was already released in the simulation.");
      return;
    }
    if (i > 0 && !done[i - 1]) {
      say("Refused: release the earlier milestone in this deal first.");
      return;
    }
    if (deal === "b") {
      const finalOk = st.a.every(Boolean) && st.aFinal && st.aFinal.deal === dealAHash &&
        st.aFinal.hash === V.sha256Hex(JSON.stringify({ deal: dealAHash, status: "all-released", receipts: st.aReceipts }));
      if (!finalOk) {
        say("Refused: Deal B can't release before Deal A's final receipt.");
        return;
      }
    }
    if (st.cardPending) {
      say("Refused: a card payment is still waiting for its chargeback window to close.");
      return;
    }
    if (P.selected() === "card") {
      st.cardPending = { deal: deal, i: i };
      say("Simulated card charge: Deal " + deal.toUpperCase() + ", milestone " + (i + 1) + ". Not settled yet; the chargeback window is open.");
      update();
      return;
    }
    completeRelease(deal, i);
  }

  function finishCard() {
    if (!isOwner() || !st.cardPending) return;
    if (!introduced() || st.timedOut) {
      say("Refused: settlement is paused or has timed out.");
      return;
    }
    const pending = st.cardPending;
    st.cardPending = null;
    completeRelease(pending.deal, pending.i);
  }

  function completeRelease(deal, i) {
    const done = st[deal];
    done[i] = true;
    const steps = deal === "a" ? aSteps : bSteps;
    const receipt = {
      deal: deal === "a" ? dealAHash : dealBHash,
      milestone: i,
      sats: steps[i].sats,
      method: P.selected(),
      previousFinal: deal === "b" ? st.aFinal.hash : null
    };
    st[deal + "Receipts"][i] = V.sha256Hex(JSON.stringify(receipt));
    if (deal === "a" && st.a.every(Boolean)) {
      st.aFinal = { deal: dealAHash, hash: V.sha256Hex(JSON.stringify({ deal: dealAHash, status: "all-released", receipts: st.aReceipts })) };
    }
    say("Simulated release: Deal " + deal.toUpperCase() + ", milestone " + (i + 1) + " · " + P.name() + ". No transaction or payment was sent.");
    update();
  }

  function renderDeal(deal) {
    const box = node("div", "deal");
    box.id = "deal-" + deal;
    const first = deal === "a";
    box.appendChild(node("h4", "", first ? "Deal A · Mira buys Leon's one-story home" : "Deal B · Nora buys Mira's home, 412 Oakwood Ave"));
    const totalText = P.selected() === "btc"
      ? ((P.sats(deal, 0) + P.sats(deal, 1)) / 1e8).toFixed(8) + " BTC (" + P.money(P.deal(deal).total) + ")"
      : (P.selected() === "usdt"
        ? P.deal(deal).total.toLocaleString("en-US") + " USDT"
        : P.money(P.deal(deal).total));
    box.appendChild(node("p", "deal-sub", totalText + " · two separate milestone escrows" + (first ? "" : " · depends on Deal A")));

    const steps = first ? aSteps : bSteps;
    steps.forEach((step, i) => {
      const row = node("div", "deal-row");
      const done = st[deal][i];
      let status = done ? "Released" : "Locked";
      const pending = !!st.cardPending && st.cardPending.deal === deal && st.cardPending.i === i;
      if (!done && st.timedOut) status = "Refunded (simulated)";
      else if (pending) status = "Chargeback window open";
      else if (!done && !st.cardPending && (i === 0 || st[deal][i - 1]) && (first || st.aFinal)) status = "Ready";
      const method = P.selected();
    const stepAmount = method === "btc" ? (step.sats / 1e8).toFixed(8) + " BTC"
      : method === "usdt" ? P.dollars(deal, i).toLocaleString("en-US") + " USDT"
      : P.money(P.dollars(deal, i));
    const label = node("span", "deal-label", step.name + " · " + stepAmount);
      const right = node("span", "deal-right");
      right.appendChild(node("span", "pill " + (done ? "emerald" : status === "Ready" ? "amber" : ""), status));
      if (pending && !st.timedOut) {
        right.appendChild(button("Simulate chargeback window closed", "opp-card-final", finishCard, !isOwner()));
      } else if (!done && !st.timedOut) {
        const early = !first && !st.aFinal;
        right.appendChild(button(early ? "Try early release" : "Release", "opp-" + deal + i, () => release(deal, i), !isOwner() || (!early && !!st.cardPending)));
      }
      row.append(label, right);
      box.appendChild(row);
    });
    if (first) {
      box.appendChild(node("p", "deal-sub", st.aFinal ? "Final receipt (local hash): " + st.aFinal.hash.slice(0, 16) + "…" : "Final receipt: not yet issued"));
    } else {
      box.appendChild(node("p", "deal-sub", st.b.every(Boolean) ? "Both simulated deals are complete." : "Waits for Deal A's final receipt."));
    }
    return box;
  }

  function render() {
    const rl = role();
    const owner = isOwner();
    const roleBox = $("opp-role");
    roleBox.replaceChildren();
    if (owner) {
      roleBox.textContent = "Viewing as Resident. Mira is the fictional owner of 412 Oakwood Ave.";
    } else {
      roleBox.appendChild(node("span", "", "Viewing as " + roleNames[rl] + ". Only the owner can give consent or share records. "));
      const b = node("button", "cite", "Switch to Resident");
      b.type = "button";
      b.addEventListener("click", () => globalThis.HomeUI.setRole("resident"));
      roleBox.appendChild(b);
    }

    const l = $("opp-listing");
    l.replaceChildren();
    if (owner || st.consent) {
      l.appendChild(node("p", "", "Mira saved a goal: a one-story home in the same neighborhood, for less than $500,000."));
      l.appendChild(node("p", "opp-result", listingFits()
        ? "Match: Leon listed a one-story home in the same neighborhood for $" + listing.price.toLocaleString("en-US") + "."
        : "The new listing does not match Mira's goal."));
    } else {
      l.appendChild(node("p", "", "The owner's saved goal and private listing suggestion are hidden until the owner consents."));
    }

    const consent = $("opp-consent");
    consent.checked = st.consent;
    consent.disabled = !owner;
    $("opp-consent-state").textContent = st.consent
      ? "Consent is on. Shared for matching only: the home has three bedrooms and is in the Oakwood neighborhood. Document contents are not shared."
      : (st.a.some(Boolean) ? "Consent is off. Further sharing and settlement are paused; simulated payments already released remain released." : "Consent is off. Nothing has been shared.");

    const m = $("opp-match");
    m.replaceChildren();
    const matched = secondMatch();
    if (matched === null) {
      m.appendChild(node("p", "", "Waiting for the owner's consent. A sale would make this home available to another buyer only if the owner decides to move."));
    } else if (!matched) {
      m.appendChild(node("p", "", "No other request matches this home."));
    } else {
      m.appendChild(node("p", "opp-result", "Match: Nora's family is looking for a three-bedroom home in the same neighborhood. This home would become available if Mira moves."));
      const row = node("div", "action-row");
      row.appendChild(button(st.ownerIntro ? "Mira agreed ✓" : "Mira agrees to an introduction", "opp-owner-intro", () => {
        if (!isOwner() || !st.consent) return;
        st.ownerIntro = true;
        update();
      }, !owner || st.ownerIntro));
      row.appendChild(button(st.familyIntro ? "Nora agreed ✓" : "Simulate Nora agreeing", "opp-family-intro", () => {
        if (!isOwner() || !st.consent) return;
        st.familyIntro = true;
        update();
      }, !owner || st.familyIntro));
      m.appendChild(row);
      const intro = node("p", "", introduced() ? "Both sides agreed. Introduction made (simulated)." : "No introduction until both sides agree.");
      intro.id = "opp-intro-state";
      m.appendChild(intro);
    }

    const s = $("opp-settlement");
    s.replaceChildren();
    if (!introduced()) {
      s.appendChild(node("p", "", "Settlement starts after both sides agree to the introduction."));
      if (st.a.some(Boolean)) {
        const count = st.a.filter(Boolean).length + st.b.filter(Boolean).length;
        s.appendChild(node("p", "", count + " simulated milestone" + (count === 1 ? " was" : "s were") + " already released and remain released."));
      }
    } else {
      const grid = node("div", "deals");
      grid.append(renderDeal("a"), renderDeal("b"));
      s.appendChild(grid);
      const actions = node("div", "action-row opp-actions");
      if (!st.aFinal && !st.timedOut) {
        actions.appendChild(button("Simulate timeout", "opp-timeout", () => {
          if (!isOwner()) return;
          st.timedOut = true;
          st.cardPending = null;
          say("Simulated timeout: unreleased milestones are refunded. Any released milestone stays released. Deal B does not release.");
          update();
        }, !owner));
      }
      if (started()) {
        actions.appendChild(button("Reset simulated settlement", "opp-reset", () => {
          if (!isOwner()) return;
          st.a = [false, false]; st.b = [false, false];
          st.aReceipts = [null, null]; st.bReceipts = [null, null];
          st.aFinal = null; st.timedOut = false; st.cardPending = null;
          say("Simulated settlement reset.");
          update();
        }, !owner));
      }
      s.appendChild(actions);
    }
    renderShare();
    if (paymentsReady) P.render();
  }

  let paymentsReady = false;

  async function createShare() {
    if (!isOwner() || shareBusy) return;
    shareBusy = true;
    $("opp-share").disabled = true;
    try {
      const hvac = globalThis.HomeProofs.check("hvac_warranty_escrow", ["provider", "coverage_years"]);
      if (!hvac) {
        $("opp-share-result").textContent = "The HVAC record is still loading. Try again in a moment.";
        return;
      }
      issuer = await V.generateSigningIdentity();
      const now = Date.now();
      const payload = {
        kind: "hvac-quote-share",
        issuer: "Mira (fictional owner)",
        recipient: "Northline Comfort",
        purpose: "second quote",
        issuedAt: now,
        expiresAt: now + 7 * 24 * 60 * 60 * 1000,
        record: { originalProvider: hvac[0].value, warranty: hvac[1].value, installed: "Nov 12" }
      };
      const signed = await V.signObject(issuer, payload);
      share = { payload, sig: signed.sigHex, revoked: false, bitcoin: $("opp-bitcoin").checked, result: null, resultOk: false };
      await checkShare(payload.recipient, payload.purpose, now);
    } finally {
      shareBusy = false;
      renderShare();
      globalThis.HomeFile.render();
    }
  }

  async function checkShare(recipient, purpose, at) {
    if (!share) return;
    const current = share;
    const p = current.payload;
    const sigOk = await V.verifyObject(issuer, p, current.sig);
    let reason = "";
    if (!sigOk) reason = "the signature is not valid";
    else if (current.revoked) reason = "the owner revoked this share";
    else if (recipient !== p.recipient) reason = "this share is for a different recipient";
    else if (purpose !== p.purpose) reason = "this share is for a different purpose";
    else if (at >= p.expiresAt) reason = "this share has expired";
    current.resultOk = !reason;
    current.result = reason
      ? "Refused: " + reason + "."
      : "Checked in this browser: signature, recipient, purpose and expiry are valid. Sample response: Northline Comfort can prepare a quote from this record.";
    renderShare();
  }

  function kv(box, k, v) {
    const r = node("div", "kv-row");
    r.append(node("span", "kv-key", k), node("span", "kv-val", v));
    box.appendChild(r);
  }

  function renderShare() {
    $("opp-share").disabled = !isOwner() || shareBusy;
    $("opp-bitcoin").disabled = !isOwner() || shareBusy;
    $("opp-unshare").hidden = !share || share.revoked;
    $("opp-unshare").disabled = !isOwner();
    const box = $("opp-share-result");
    box.replaceChildren();
    if (!share) {
      box.appendChild(node("p", "", "No HVAC record has been shared."));
      return;
    }
    if (!isOwner()) {
      box.appendChild(node("p", "", share.revoked ? "The owner revoked the quote share." : "The owner created a simulated, limited share. Its details are visible only to the owner."));
      return;
    }
    const p = share.payload;
    const list = node("div", "kv-list share-list");
    kv(list, "Recipient", p.recipient + " (fictional)");
    kv(list, "Purpose", p.purpose);
    kv(list, "Expires", new Date(p.expiresAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }));
    kv(list, "Shared facts", p.record.originalProvider + "; " + p.record.warranty + " warranty; installed " + p.record.installed);
    kv(list, "Signature", share.sig.slice(0, 20) + "… (local demo key)");
    kv(list, "Status", share.revoked ? "Revoked" : "Active (simulated)");
    kv(list, "NIC publication", "Existing publication step, kept as NIC describes it (simulated)");
    if (share.bitcoin) {
      const hash = V.sha256Hex(JSON.stringify(p));
      kv(list, "Also anchor to Bitcoin", "Demo fingerprint " + hash.slice(0, 20) + "… for Bitcoin Signet. Built locally; not broadcast.");
    } else {
      kv(list, "Also anchor to Bitcoin", "Off");
    }
    box.appendChild(list);
    const result = node("p", "opp-msg", share.result || "");
    result.id = "opp-share-check";
    box.appendChild(result);
    const actions = node("div", "action-row");
    actions.appendChild(button("Check as Northline Comfort", "opp-check-ok", () => checkShare(p.recipient, p.purpose, Date.now())));
    actions.appendChild(button("Check as another provider", "opp-check-other", () => checkShare("Another provider", p.purpose, Date.now())));
    actions.appendChild(button("Check another purpose", "opp-check-purpose", () => checkShare(p.recipient, "marketing", Date.now())));
    actions.appendChild(button("Check after expiry", "opp-check-expired", () => checkShare(p.recipient, p.purpose, p.expiresAt)));
    box.appendChild(actions);
  }

  function started() {
    return st.a.some(Boolean) || st.b.some(Boolean) || st.timedOut || !!st.cardPending;
  }

  function update() {
    render();
    globalThis.HomeFile.render();
  }

  $("opp-consent").addEventListener("change", (e) => setConsent(e.target.checked));
  $("opp-share").addEventListener("click", () => {
    createShare().catch((err) => {
      $("opp-share-result").textContent = "The sample share could not be created.";
      console.error(err);
    });
  });
  $("opp-unshare").addEventListener("click", () => {
    if (!isOwner() || !share) return;
    share.revoked = true;
    share.result = "This share is revoked. Further checks are refused.";
    share.resultOk = false;
    update();
  });

  globalThis.HomeOpportunity = {
    summary: function (rl) {
      if (rl !== "resident" && !st.consent) {
        return "The owner hasn't consented to share opportunities with the " + roleNames[rl] + ". No listing or buyer match is shown in this view.";
      }
      const parts = [];
      if (listingFits()) parts.push("A sample one-story home listed at $475,000 matches the owner's goal.");
      if (!st.consent) parts.push("Matching this home with other buyers waits for the owner's consent.");
      else if (secondMatch()) parts.push(introduced()
        ? "Nora's family matches this home, and both sides agreed to a simulated introduction."
        : "Nora's family matches this home; an introduction waits until both sides agree.");
      if (rl === "resident") {
        parts.push(share && !share.revoked
          ? "A signed HVAC record is shared in this simulation with Northline Comfort for a second quote."
          : "The owner could also share the HVAC record with another provider for a second quote.");
      }
      return parts.join(" ");
    },
    saleSummary: function (rl) {
      const common = "Each payment milestone would have its own conditional release, using the chosen payment method (" + P.name() + "). In the simulation, Mira buys the one-story home first (Deal A), and Nora's purchase of this home (Deal B) releases only after Deal A's final receipt. The two deals are ordered, not atomic.";
      if (rl !== "resident" && !st.consent) return "Nothing is shared without the owner's consent. " + common;
      return (st.consent ? "The owner's consent is on. " : "Nothing is shared until the owner consents. ") + common;
    }
  };

  P.init({
    onChange: () => {
      say("Payment method: " + P.name() + " (simulated).");
      update();
    },
    locked: started,
    allowed: isOwner
  });
  paymentsReady = true;
  document.addEventListener("homefile:change", render);
  render();
})();
