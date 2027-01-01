/* Agent access: the owner delegates two questions to an AI agent.
 * Run: node sdk/examples/agent-access.mjs
 *
 * The agent may ask about the insurance expiry and the warranty term.
 * Anything else — the coverage amount, the policy number — is denied,
 * and every allowed answer carries a verifiable proof.
 */
import { attest, anchorBatch, prove, verify, createIdentity, delegateAccess, agentQuery } from "../src/index.js";

const owner = await createIdentity();

const insurance = await attest("homeowners_policy", {});
const warranty = await attest("hvac_warranty_escrow", {});
const batch = anchorBatch([insurance, warranty]);
console.log("Anchored 2 records under one root:", batch.merkleRoot.slice(0, 20) + "…");

const records = { homeowners_policy: insurance, hvac_warranty_escrow: warranty };
function resolve(field) {
  const [kind, name] = field.split(".");
  const p = prove(records[kind], name);
  const v = verify(p);
  return { value: p.disclosed.value, rootHex: v.root_hex, proofState: v.state };
}

const token = await delegateAccess({
  signer: owner,
  anchor: batch,
  fields: ["homeowners_policy.active_through", "hvac_warranty_escrow.coverage_years"],
  ttlMinutes: 15,
});
console.log("\nDelegated a 15-minute capability token:", token.payload.token_id);

const allowed = await agentQuery({ token, field: "homeowners_policy.active_through", resolve });
console.log("\nAgent asks: when does the insurance expire?");
console.log(" ", allowed.state, "→", allowed.value, "(proof:", allowed.proofState + ")");

const denied = await agentQuery({ token, field: "homeowners_policy.coverage_usd", resolve });
console.log("\nAgent asks: what is the coverage amount?");
console.log(" ", denied.state, "—", denied.reason);
