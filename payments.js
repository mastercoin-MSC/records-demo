/* Static payment options and cost estimates. No payment providers are contacted. */
(function () {
  "use strict";
  const BTC_USD = 49381.28;
  const FETCHED = "Dec 31, 2026";
  const RATES = [
    { name: "Low", rate: 1 },
    { name: "Typical", rate: 10 },
    { name: "High", rate: 50 }
  ];
  const DEALS = {
    a: { name: "Deal A", total: 475000, label: "Deal A · $475,000 listing" },
    b: { name: "Deal B", total: 356250, label: "Deal B · $356,250 sample price" }
  };

  const compact = n => n < 253 ? 1 : 3;
  // Each input lists its scriptSig length and witness item lengths.
  function size(inputs, outputs) {
    const segwit = inputs.some(i => i.witness.length > 0);
    let base = 4 + compact(inputs.length) + compact(outputs.length) + 4;
    let witness = segwit ? 2 : 0;
    for (const i of inputs) {
      base += 36 + compact(i.scriptSig) + i.scriptSig + 4;
      if (segwit) {
        witness += compact(i.witness.length);
        for (const w of i.witness) witness += compact(w) + w;
      }
    }
    for (const o of outputs) base += 8 + compact(o) + o;
    return Math.ceil((base * 4 + witness) / 4);
  }

  const P2TR = 34, P2WPKH = 22, P2SH = 23;
  const RECEIPT = 74, EVIDENCE = 72;
  // OP_RETURN, push byte, "omni" marker, and a 16-byte Omni simple-send payload.
  const OMNI = 1 + 1 + 4 + 16;
  const fundInput = { scriptSig: 0, witness: [72, 33] };
  const anchorInput = { scriptSig: 0, witness: [64] };
  // K_i and two keys, with OP_DROP, OP_CHECKSIGVERIFY and OP_CHECKSIG.
  const leaf = 3 * (1 + 32) + 3;
  // Two arbiters make six leaves; the first leaf is three branches deep.
  const taprootInput = { scriptSig: 0, witness: [64, 64, leaf, 33 + 3 * 32] };
  const redeem = 1 + 3 * (1 + 33) + 1 + 1;
  const multisigInput = { scriptSig: 1 + 2 * (1 + 72) + 1 + redeem, witness: [] };

  const S = {
    btcFund: size([fundInput], [P2TR, P2TR, P2WPKH]),
    btcRelease: size([taprootInput], [P2TR, RECEIPT]),
    evidence: size([anchorInput], [P2TR, EVIDENCE]),
    receipt: size([anchorInput], [P2TR, RECEIPT]),
    usdtFund: size([fundInput], [P2SH, OMNI, P2WPKH]),
    usdtRelease: size([multisigInput], [P2TR, OMNI, P2WPKH])
  };

  const plans = {
    btc: [
      [1, S.btcFund, "funding transaction"],
      [1, S.evidence, "evidence anchor"],
      [2, S.btcRelease, "releases, each carrying its receipt"]
    ],
    usdt: [
      [2, S.usdtFund, "Omni funding transactions"],
      [1, S.evidence, "evidence anchor"],
      [2, S.usdtRelease, "multisig Omni releases"],
      [2, S.receipt, "receipt anchors"]
    ],
    fiat: [
      [1, S.evidence, "signed deal anchor"],
      [1, S.evidence, "evidence anchor"],
      [2, S.evidence, "release instruction anchors"],
      [2, S.receipt, "receipt anchors"]
    ]
  };
  const totalSize = p => p.reduce((n, x) => n + x[0] * x[1], 0);
  const cents = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const miner = (plan, rate) => cents(totalSize(plan) * rate / 1e8 * BTC_USD);
  const money = n => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const sources = {
    spec: { text: "Mastercoin Settlement draft, #1169", url: "https://github.com/mastercoin-MSC/mastercoin-core/blob/docs/settlement-standard-v0/doc/mastercoin/SETTLEMENT-STANDARD.md" },
    btc: { text: "Coinbase BTC-USD spot price", url: "https://api.coinbase.com/v2/prices/BTC-USD/spot" },
    omni: { text: "Mastercoin Core Omni encoding", url: "https://github.com/mastercoin-MSC/mastercoin-core/blob/docs/settlement-standard-v0/src/omnicore/encoding.cpp" },
    tether: { text: "Tether fees", url: "https://tether.to/en/fees/" },
    stripe: { text: "Stripe pricing", url: "https://stripe.com/pricing" },
    stripeLocal: { text: "Stripe local payment methods and card disputes", url: "https://stripe.com/pricing/local-payment-methods" },
    paypal: { text: "PayPal US business pricing (archived copy)", url: "https://web.archive.org/web/2026/https://www.paypal.com/us/business/fees" },
    wells: { text: "Wells Fargo wire transfers", url: "https://www.wellsfargo.com/mobile-online-banking/wires/" },
    escrow: { text: "Escrow.com fees and calculator", url: "https://www.escrow.com/fee-calculator" },
    title: { text: "Chicago Title California residential escrow rate schedule (July 25, 2025)", url: "https://chicagotitlelibrary.com/getmedia/955e9f26-9663-4a1b-944a-7d038259b21d/CA-Escrow-Rate-Schedule-July-2025-Zone-7A-(2).pdf" },
    disputes: { text: "Stripe dispute timing", url: "https://docs.stripe.com/disputes/how-disputes-work" },
    base: { text: "Castle Labs L2 economics, using growthepie data for the 30 days to Dec 30, 2026", url: "https://castlelabs.io/research/l2-economics" },
    ots: { text: "OpenTimestamps", url: "https://opentimestamps.org/" },
    core: { text: "Bitcoin Core 30.0 release notes (minimum relay fee)", url: "https://github.com/bitcoin/bitcoin/blob/v30.0/doc/release-notes/release-notes-30.0.md" }
  };
  const sourceKeys = Object.keys(sources);

  const commonAdds = "The signed deal, the evidence, a signed release instruction anchored on Bitcoin, and a receipt recording the provider's signed payout confirmation.";
  const options = {
    btc: {
      name: "BTC escrow",
      holder: "A separate Bitcoin escrow for each milestone. Releasing needs the payer and payee, or one of them and an arbiter.",
      adds: "The signed deal, the evidence, a release instruction anchored on Bitcoin, and a receipt written with each release.",
      trust: "Bitcoin, the evidence issuers and the signers. A colluding pair of signers can redirect funds. The value of BTC can change, and converting to or from bank dollars depends on an exchange."
    },
    usdt: {
      name: "USDT on Omni",
      holder: "The escrow itself. Omni USDT follows the Bitcoin address holding it, so each milestone uses a 2-of-3 multisig escrow like the payer, payee and arbiter escrow described in Mastercoin Core #1134.",
      adds: "The signed deal, the evidence, a release instruction anchored on Bitcoin, and a receipt, with the same kind of release paths and refunds as BTC.",
      trust: "The stablecoin issuer (Tether), the Omni network, the arbitrating signers, and an exchange for moving between bank dollars and USDT. This is a proposed v1 option."
    },
    bank: {
      name: "Bank, ACH or wire",
      holder: "A licensed escrow agent or title company, or a payment platform. Mastercoin never holds the dollars.",
      adds: commonAdds,
      trust: "The bank, escrow agent or platform holds and moves the money and must confirm each payout. An unsigned, missing or expired provider confirmation is refused. This is a proposed v1 option."
    },
    card: {
      name: "Credit card",
      holder: "The card payment processor, or a licensed escrow agent using that processor. Mastercoin never holds the dollars.",
      adds: commonAdds,
      trust: "The processor and card network. Card payments can be charged back for months; Stripe says disputes usually arrive within 120 days of payment, and network rules can allow more time. A milestone counts as settled only after the processor attests that the chargeback window has closed, or accepts the chargeback risk in writing. This is a proposed v1 option."
    }
  };

  let selected = "btc";
  let costDeal = "a";
  let onChange = () => {};
  let lockedCheck = () => false;
  let allowedCheck = () => true;
  const $ = id => document.getElementById(id);
  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  function ref(parent, keys) {
    const sup = node("sup", "cost-ref");
    keys.forEach((k, i) => {
      if (i) sup.appendChild(document.createTextNode(","));
      const a = node("a", "", "[" + (sourceKeys.indexOf(k) + 1) + "]");
      a.href = "#cost-src-" + k;
      a.setAttribute("aria-label", "Source " + (sourceKeys.indexOf(k) + 1) + ": " + sources[k].text);
      a.addEventListener("click", e => {
        e.preventDefault();
        const target = $("cost-src-" + k);
        target.closest("details").open = true;
        target.scrollIntoView({ block: "center" });
      });
      sup.appendChild(a);
    });
    parent.appendChild(sup);
    return parent;
  }

  // California residential escrow: one published regional schedule, not a US average.
  function titleFee(total) {
    if (total <= 100000) return 1050;
    if (total <= 500000) return cents(1050 + (total - 100000) / 10000 * 10);
    if (total <= 750000) return cents(1450 + (total - 500000) / 10000 * 15);
    if (total <= 1000000) return cents(1725 + (total - 750000) / 10000 * 10);
    if (total <= 1500000) return cents(1975 + (total - 1000000) / 10000 * 5);
    return 2450;
  }
  function escrowFee(total) {
    const tiers = [
      [5000, .026, 50], [50000, .024, 130], [200000, .019, 1200],
      [500000, .015, 3800], [1000000, .012, 7500], [3000000, .01, 12000]
    ];
    const t = tiers.find(x => total <= x[0]);
    return cents(Math.max(t[2], total * t[1]));
  }

  function renderChoice() {
    const box = $("opp-payment");
    const locked = lockedCheck();
    const disabled = locked || !allowedCheck();
    const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
    box.replaceChildren();
    const fs = node("fieldset", "pay-fieldset");
    fs.appendChild(node("legend", "", "How it's paid"));
    const grid = node("div", "pay-options");
    for (const [key, o] of Object.entries(options)) {
      const label = node("label", "pay-option" + (selected === key ? " selected" : ""));
      const input = node("input");
      input.type = "radio";
      input.name = "pay-method";
      input.id = "pay-" + key;
      input.value = key;
      input.checked = selected === key;
      input.disabled = disabled;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        if (lockedCheck() || !allowedCheck()) { renderChoice(); return; }
        selected = key;
        onChange();
      });
      label.append(input, node("span", "", o.name));
      grid.appendChild(label);
    }
    fs.appendChild(grid);
    box.appendChild(fs);

    const o = options[selected];
    const detail = node("div", "kv-list pay-detail");
    detail.id = "pay-detail";
    detail.dataset.method = selected;
    for (const [k, v] of [["Who holds the money", o.holder], ["What Mastercoin adds", o.adds], ["Trust that remains", o.trust]]) {
      const row = node("div", "pay-detail-row");
      row.append(node("span", "kv-key", k), node("span", "kv-val", v));
      detail.appendChild(row);
    }
    box.appendChild(detail);
    const note = node("p", "cost-note", "Both simulated deals use the chosen method. ");
    if (selected === "bank") {
      note.appendChild(document.createTextNode("Platform options include Venmo Business or PayPal platform tools, where the provider supports escrow. "));
    }
    note.appendChild(document.createTextNode(locked
      ? "The payment method is fixed for this run. Reset the simulated settlement to choose another. "
      : (!allowedCheck() ? "Only the Resident can change the payment method. " : "")));
    box.appendChild(note);
    const draft = node("p", "cost-note", "Based on the ");
    const a = node("a", "text-link", "draft Mastercoin settlement standard, section 9");
    a.href = sources.spec.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    draft.append(a, document.createTextNode(". Dollar payments are proposed and not implemented."));
    box.appendChild(draft);
    if (focused && $(focused)) $(focused).focus({ preventScroll: true });
  }

  // Publication anchor: one P2TR key-path input, P2TR change and a 32-byte commitment.
  const BASE_MEDIAN = 0.0011;
  const plainCommitment = 1 + 1 + 32;
  const pubDefaultSize = size([anchorInput], [P2TR, plainCommitment]);
  const pubSize = size([{ scriptSig: 0, witness: [65] }], [P2TR, plainCommitment]);
  const demoPubSize = size([anchorInput], [P2TR, 75]);
  // Difference between an existing deal release and the same release with one more OP_RETURN.
  const rideExtra = size([taprootInput], [P2TR, RECEIPT, plainCommitment]) - size([taprootInput], [P2TR, RECEIPT]);
  const smallMoney = n => "$" + n.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");

  function publicationCosts() {
    const section = node("section", "cost-section pub-cost");
    section.id = "publication-costs";
    const h = node("h4", "", "Publication anchor cost · estimates");
    section.appendChild(h);
    const intro = node("p", "pub-lead", "Estimated cost to you per anchor: $0 with aggregated OpenTimestamps, or $0 extra when the commitment rides along in a deal spend. A separate standalone Bitcoin transaction has its own miner fee.");
    section.appendChild(intro);
    section.appendChild(node("p", "cost-note", "These zero-cost options are proposed and are not running in this demo. The per-record columns assume one anchor commits to a hypothetical batch; the same assumption is used for Base."));

    const table = node("table", "cost-table pub-cost-table");
    table.id = "publication-cost-table";
    const cap = node("caption", "sr-only", "Estimated publication anchor costs");
    table.appendChild(cap);
    const headers = ["Publication anchor", "Estimate per anchor", "Per record, 1,000", "Per record, 10,000"];
    const thead = node("thead");
    const hr = node("tr");
    headers.forEach(text => {
      const th = node("th", "", text);
      th.scope = "col";
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = node("tbody");

    const usd = (v, rate) => v * rate / 1e8 * BTC_USD;
    const rows = [
      {
        id: "ots", name: "1. OpenTimestamps (aggregated)", cost: 0, refs: ["ots", "spec"],
        desc: "$0 to the user. A calendar combines many fingerprints. The proof verifies against Bitcoin alone and is final once the calendar's transaction confirms, typically within hours."
      },
      {
        id: "ride", name: "2. Ride-along in a deal spend", cost: 0, extra: true, refs: ["spec"],
        desc: "$0 extra when a deal spend is already being broadcast, using its receipt commitment or a tweak to the recipient's key. A tweaked commitment can be found only by parties holding the tweak data."
      },
      {
        id: "ride-extra", name: "Ride-along, extra output", extra: true, refs: ["btc", "spec"],
        desc: "Adds a " + rideExtra + " vB OP_RETURN output to that deal spend. Shown at 1 sat/vB.",
        cost: usd(rideExtra, 1)
      }
    ];
    [0.1, 1, 10, 50].forEach(rate => rows.push({
      id: "btc-" + rate,
      name: (rate === 0.1 ? "3. Standalone low-fee anchor · " : "Standalone Bitcoin · ") + rate + " sat/vB",
      cost: usd(pubSize, rate),
      refs: rate === 0.1 ? ["btc", "core"] : ["btc"],
      desc: rate === 0.1 ? "Bitcoin Core's default minimum relay fee since 30.0. For when timing is not urgent; a low fee does not guarantee when it confirms." : ""
    }));
    rows.push({ id: "base", name: "Base · median transaction", cost: BASE_MEDIAN, refs: ["base"], desc: "" });

    for (const row of rows) {
      const tr = node("tr");
      tr.dataset.publication = row.id;
      const th = node("th", "", row.name);
      th.scope = "row";
      ref(th, row.refs);
      if (row.desc) th.appendChild(node("span", "cost-desc", row.desc));
      tr.appendChild(th);
      [1, 1000, 10000].forEach((n, i) => {
        const value = row.cost / n;
        const td = node("td", "cost-value");
        td.dataset.label = headers[i + 1];
        let formatted;
        if (value === 0) {
          formatted = "$0" + (row.extra ? " extra" : "");
        } else if (n === 1) {
          formatted = row.id === "base" ? "$0.0011" : "$" + value.toFixed(4);
        } else if (row.id === "btc-0.1" || row.id === "ride-extra") {
          formatted = "$" + value.toFixed(9);
        } else if (row.id === "base") {
          formatted = smallMoney(value);
        } else {
          formatted = "$" + value.toFixed(7);
        }
        td.appendChild(node("strong", "", formatted));
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    section.appendChild(table);
    const note = node("p", "cost-scope", "Base is still cheaper than a standalone Bitcoin anchor at every fee rate shown. In batches of 1,000 or 10,000 records, the estimated cost per record rounds to $0.00 on both. The Bitcoin anchor is offered as an optional second anchor for durability, alongside NIC's existing publication, not as a replacement.");
    note.id = "publication-cost-note";
    section.appendChild(note);
    return section;
  }

  function rangeCell(plan) {
    const c = node("td", "cost-value");
    c.dataset.label = "Estimate with Mastercoin";
    RATES.forEach(r => {
      const line = node("div", "cost-rate");
      line.append(node("span", "", r.name + " · " + r.rate + " sat/vB"), node("strong", "", money(miner(plan, r.rate))));
      c.appendChild(line);
    });
    return c;
  }

  function renderCosts() {
    const box = $("opp-costs");
    const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
    // Preserve footnotes and calculation disclosures across role and payment changes.
    const open = Array.from(box.querySelectorAll("details")).map(d => d.open);
    box.replaceChildren();

    const head = node("div", "cost-head");
    head.appendChild(node("h4", "", "Cost comparison · estimates"));
    const selectLabel = node("label", "cost-select");
    selectLabel.appendChild(node("span", "sr-only", "Deal for cost comparison"));
    const select = node("select");
    select.id = "cost-deal";
    for (const [k, d] of Object.entries(DEALS)) {
      const op = node("option", "", d.label);
      op.value = k;
      select.appendChild(op);
    }
    select.value = costDeal;
    select.addEventListener("change", () => { costDeal = select.value; renderCosts(); });
    selectLabel.appendChild(select);
    head.appendChild(selectLabel);
    box.appendChild(head);

    const total = DEALS[costDeal].total;
    const first = cents(total * .1);
    const intro = node("p", "cost-note", "All figures below are estimates for one deal: " + money(total) + ", paid in milestones of " +
      money(first) + " and " + money(total - first) + ". Bitcoin and USDT values use 1 BTC = " + money(BTC_USD) + ".");
    intro.id = "cost-intro";
    ref(intro, ["btc"]);
    box.appendChild(intro);

    const title = titleFee(total);
    const ach = Math.min(5, total * .008);
    const card = cents(total * .029 + .30);
    const escrow = escrowFee(total);

    const rows = [
      {
        id: "btc", method: "btc", name: "BTC escrow", plan: plans.btc, base: 0,
        note: "Miner fees only. Mastercoin protocol fee: $0.", refs: ["spec", "btc"],
        trad: [{ label: "Escrow.com standard", value: escrow }, { label: "Chicago Title escrow", value: title }],
        tradRefs: ["escrow", "title"]
      },
      {
        id: "usdt", method: "usdt", name: "USDT on Omni", plan: plans.usdt, base: 0,
        note: "Miner fees only. Assumes the payer already holds USDT worth $1 per token.", refs: ["spec", "omni", "btc"],
        trad: [{ label: "Escrow.com standard", value: escrow }, { label: "Chicago Title escrow", value: title }],
        tradRefs: ["escrow", "title"]
      },
      {
        id: "ach", method: "bank", name: "Bank ACH through an escrow agent", plan: plans.fiat, base: title + ach,
        note: money(title) + " escrow agent + " + money(ach) + " Stripe ACH + Bitcoin anchors.", refs: ["title", "stripe", "spec"],
        trad: [{ label: "Chicago Title escrow alone", value: title }, { label: "Stripe ACH alone", value: ach }],
        tradRefs: ["title", "stripe"]
      },
      {
        id: "wire", method: "bank", name: "Bank wire through an escrow agent", plan: plans.fiat, base: title + 30,
        note: money(title) + " escrow agent + $30.00 Wells Fargo digital wire + Bitcoin anchors.", refs: ["title", "wells", "spec"],
        trad: [{ label: "Chicago Title escrow + wire", value: title + 30 }, { label: "Wells Fargo wire alone", value: 30 }],
        tradRefs: ["title", "wells"]
      },
      {
        id: "card", method: "card", name: "Credit card through a processor", plan: plans.fiat, base: card,
        note: money(card) + " Stripe card processing + Bitcoin anchors. No separate escrow-agent fee included.", refs: ["stripe", "spec"],
        trad: [
          { label: "Stripe card processing", value: card },
          { label: "PayPal Checkout or Venmo", value: cents(total * .0349 + .49) },
          { label: "PayPal credit and debit cards", value: cents(total * .0299 + .49) }
        ],
        tradRefs: ["stripe", "paypal"]
      }
    ];

    const table = node("table", "cost-table");
    table.id = "cost-table";
    const caption = node("caption", "sr-only", "Estimated escrow and payment fees for " + DEALS[costDeal].name);
    table.appendChild(caption);
    const thead = node("thead");
    const hr = node("tr");
    for (const h of ["Payment option", "Estimate with Mastercoin", "Traditional estimate"]) {
      const th = node("th", "", h); th.scope = "col"; hr.appendChild(th);
    }
    thead.appendChild(hr); table.appendChild(thead);
    const tbody = node("tbody");

    for (const r of rows) {
      const tr = node("tr", r.method === selected ? "cost-selected" : "");
      tr.dataset.cost = r.id;
      const th = node("th", "", "");
      th.scope = "row";
      th.appendChild(node("span", "cost-name", r.name));
      if (r.method === selected) th.appendChild(node("span", "cost-badge", "Selected"));
      th.appendChild(node("span", "cost-desc", r.note));
      ref(th.lastChild, r.refs);
      tr.appendChild(th);

      const mc = rangeCell(r.plan);
      if (r.base > 0) {
        mc.replaceChildren();
        RATES.forEach(rate => {
          const line = node("div", "cost-rate");
          line.append(node("span", "", rate.name + " · " + rate.rate + " sat/vB"),
            node("strong", "", money(cents(r.base + miner(r.plan, rate.rate)))));
          mc.appendChild(line);
        });
      }
      tr.appendChild(mc);

      const td = node("td", "cost-value");
      td.dataset.label = "Traditional estimate";
      r.trad.forEach(t => {
        const line = node("div", "cost-rate traditional");
        line.append(node("span", "", t.label), node("strong", "", money(t.value)));
        td.appendChild(line);
      });
      const diff = cents(r.base + miner(r.plan, 10) - r.trad[0].value);
      let comparison;
      if (diff > 0) comparison = "At the typical Bitcoin fee rate, the estimate with Mastercoin is " + money(diff) + " more than " + r.trad[0].label + ".";
      else if (diff < 0) comparison = "At the typical Bitcoin fee rate, the estimate with Mastercoin is " + money(-diff) + " less than " + r.trad[0].label + ".";
      else comparison = "At the typical Bitcoin fee rate, the estimates are equal.";
      ref(td, r.tradRefs);
      td.appendChild(node("div", "cost-diff", comparison));
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    box.appendChild(table);

    const scope = node("p", "cost-scope", "This compares only the escrow and payment portion. Title companies also provide title insurance and legal work, which this does not replace.");
    box.appendChild(scope);
    box.appendChild(publicationCosts());

    const calc = node("details", "cost-details");
    calc.appendChild(node("summary", "", "How these estimates are calculated"));
    const add = (parent, text, refs) => {
      const p = node("p", "", text);
      if (refs) ref(p, refs);
      parent.appendChild(p);
      return p;
    };
    add(calc, "The draft settlement standard defines the transaction structure but does not list byte sizes. These sizes are calculated from that structure for a successful deal with two milestones and two arbiters, using one input per transaction and the listed change outputs. Each size is rounded up to a whole virtual byte. Virtual bytes equal the transaction weight divided by four, rounded up.", ["spec"]);
    const ul = node("ul");
    for (const [name, p] of [["BTC escrow", plans.btc], ["USDT on Omni", plans.usdt], ["Bank or card anchors", plans.fiat]]) {
      ul.appendChild(node("li", "", name + ": " + p.map(x => x[0] + " × " + x[1] + " vB (" + x[2] + ")").join(" + ") + " = " + totalSize(p).toLocaleString("en-US") + " vB."));
    }
    calc.appendChild(ul);
    calc.appendChild(Object.assign(node("p", "", "Publication anchor cost: transaction overhead is 10 bytes (version 4, input count 1, output count 1, locktime 4). One P2TR input is 41 bytes. The P2TR change output is 43 bytes (value 8, length 1, script 34). The OP_RETURN output for a 32-byte fingerprint is 43 bytes (value 8, length 1, OP_RETURN 1, push 1, fingerprint 32). These non-witness parts total 137 bytes. The witness is 68 or 69 bytes: SegWit marker and flag 2, item count 1, signature length 1, and a 64-byte signature, or 65 bytes when an explicit sighash byte is included. Weight = 137 × 4 + 68 = 616, or 137 × 4 + 69 = 617. Dividing by 4 and rounding up gives " + pubDefaultSize + " vB or " + pubSize + " vB. The comparison uses about " + pubSize + " vB. The 75-byte note shown in this demo's evidence drawer would make a larger transaction of " + demoPubSize + " vB. Bitcoin cost = " + pubSize + " vB × sat/vB ÷ 100,000,000 × " + money(BTC_USD) + ". Base uses its median transaction cost of $0.0011 for the 30 days to Dec 30, 2026; publishing on Base may cost a different amount. Per-record cost divides one anchor's cost by 1,000 or 10,000. These publication estimates are separate from the settlement costs above."), { id: "publication-cost-calc" }));
    ref(calc.lastChild, ["btc", "base"]);
    const rideCalc = add(calc, "Ride-along anchor: putting the commitment in an existing receipt or tweaking the recipient's key adds 0 vB. A separate OP_RETURN output for a 32-byte fingerprint is 8 (value) + 1 (output length) + 1 (OP_RETURN) + 1 (push) + 32 (fingerprint) = 43 bytes. It is not witness data, so the deal release grows from " + S.btcRelease + " vB to " + (S.btcRelease + rideExtra) + " vB, an added " + rideExtra + " vB. Extra cost = " + rideExtra + " vB × sat/vB ÷ 100,000,000 × " + money(BTC_USD) + ": " +
      [0.1, 1, 10, 50].map(rate => "$" + (rideExtra * rate / 1e8 * BTC_USD).toFixed(4) + " at " + rate + " sat/vB").join(", ") +
      ". These amounts exclude the fee for the deal spend itself, which would be sent anyway. Standalone low-fee anchor: " + pubSize + " vB × 0.1 sat/vB = " + (pubSize * 0.1) + " sats. Bitcoin Core 30.0 lowered the default minimum relay fee to 0.1 sat/vB; nodes can use their own setting.", ["btc", "core", "spec"]);
    rideCalc.id = "publication-ride-calc";
    add(calc, "Fee = total vB × sat/vB. The low, typical and high rates (1, 10 and 50 sat/vB) are illustrative scenarios, not live quotes. BTC price: " + money(BTC_USD) + ", fetched " + FETCHED + ".", ["btc"]);
    add(calc, "USDT uses a separate Omni simple send to fund and release each 2-of-3 P2SH escrow, following the multisig design of #1134, plus a separate receipt anchor for each release. Dollar payments use the evidence-anchor size for the signed deal and release instructions, because the draft does not yet define separate formats for those.", ["omni", "spec"]);
    add(calc, "Fiat collection is estimated as one upfront payment for the whole deal. Stripe ACH Direct Debit: 0.8%, capped at $5.00. Stripe domestic cards: 2.9% + $0.30. PayPal Checkout or Venmo: 3.49% + $0.49; PayPal cards: 2.99% + $0.49. Wells Fargo digital wire: $30.00, unless waived.", ["stripe", "paypal", "wells"]);
    add(calc, "Escrow.com standard fee for this amount: 1.5%. Escrow.com lists credit card and PayPal processing as unavailable above $5,000, so no card-funded Escrow.com price is shown.", ["escrow"]);
    add(calc, "Chicago Title is one published example from ten Northern California counties, not a national average. For $100,001 to $500,000 it lists $1,050 plus $10 per $10,000 over $100,000; this estimate applies that increment proportionally. The bank options assume the same escrow-agent fee.", ["title"]);
    add(calc, "Disputed Stripe card payments can add a $15.00 dispute fee. Card limits, international fees and availability depend on the processor and the buyer's card.", ["stripeLocal"]);
    add(calc, "Not included: exchange and conversion fees, spreads, arbitrator fees, escrow disbursements, receiving-bank fees, refunds, disputes and title insurance. Small BTC amounts left in USDT outputs are also excluded. These exclusions mean the on-chain estimates are not the full cost of converting bank dollars.", null);
    const ta = cents(total * .001);
    add(calc, "As a separate reference, direct acquisition from Tether is 0.1% (estimated " + money(ta) + " here), with a minimum of 100,000 USD per acquisition or redemption. Direct redemption is the greater of $1,000 or 0.1% (estimated " + money(Math.max(1000, ta)) + "). A one-time verification fee of 150 USD in Tether tokens also applies. These direct fees are not added to the USDT row.", ["tether"]);
    box.appendChild(calc);

    const foot = node("details", "cost-details cost-sources");
    foot.open = true;
    foot.appendChild(node("summary", "", "Sources and footnotes"));
    const ol = node("ol");
    sourceKeys.forEach(k => {
      const li = node("li");
      li.id = "cost-src-" + k;
      const a = node("a", "text-link", sources[k].text);
      a.href = sources[k].url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      li.append(a, document.createTextNode(" · fetched " + FETCHED));
      ol.appendChild(li);
    });
    foot.appendChild(ol);
    box.appendChild(foot);
    Array.from(box.querySelectorAll("details")).forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
    if (focused && $(focused)) $(focused).focus({ preventScroll: true });
  }

  function render() { renderChoice(); renderCosts(); }

  globalThis.HomePayments = {
    BTC_USD,
    money,
    deal: key => DEALS[key],
    sats: (key, i) => {
      const whole = Math.round(DEALS[key].total / BTC_USD * 1e8);
      const first = Math.round(whole * .1);
      return i === 0 ? first : whole - first;
    },
    dollars: (key, i) => {
      const first = cents(DEALS[key].total * .1);
      return i === 0 ? first : cents(DEALS[key].total - first);
    },
    selected: () => selected,
    name: () => options[selected].name,
    holder: () => options[selected].holder,
    init(config) {
      onChange = config.onChange;
      lockedCheck = config.locked;
      allowedCheck = config.allowed;
      render();
    },
    render,
    publicationAnswer: () => "The proposed default anchoring cost to you is $0. OpenTimestamps combines many fingerprints into a Bitcoin transaction at no cost to the user; the proof verifies against Bitcoin alone, typically within hours. If a deal spend is already being sent, adding the commitment to its receipt or to a key tweak costs $0 extra. An extra " + rideExtra + " vB output instead adds an estimated $" + (rideExtra / 1e8 * BTC_USD).toFixed(4) + " at 1 sat/vB. A standalone " + pubSize + " vB Bitcoin anchor is estimated at " +
      [0.1, 1, 10, 50].map(rate => "$" + (pubSize * rate / 1e8 * BTC_USD).toFixed(4) + " at " + rate).join(", ") +
      " sat/vB. Base's median transaction is $0.0011, so Base is still cheaper than a standalone Bitcoin anchor. These proposed options are not running in this demo; its anchors are built locally and not broadcast.",
    sizes: S
  };
})();
