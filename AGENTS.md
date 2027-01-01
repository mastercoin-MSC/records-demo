# AGENTS.md — briefing for AI agents working in this repo

## What this is

Mastercoin Records: EAS-shaped attestations (schema + ordered fields +
values) with contents off-chain and encrypted, and salted hashes
anchored to Bitcoin. The SDK is `@mastercoin/records` on npm.

## Layout

- `sdk/` — the library. Entry point `sdk/src/index.js`. Verbs:
  `attest`, `anchor`, `prove`, `verify`; OpenTimestamps:
  `timestamp`, `parseTimestamp`, `upgradeTimestamp`, `verifyTimestamp`.
  Schemas: `builtinSchemas`, `defineSchema` (uid = `"0x" + sha256(name + "|" + fields.join(","))`).
  Agent access: `createIdentity`, `delegateAccess`, `agentQuery`.
- `sdk/examples/` — runnable examples: `quickstart.mjs`,
  `signet-quickstart.mjs`, `timestamp.mjs`, `agent-access.mjs`,
  `dual-anchor.mjs` (one root to Bitcoin via OTS + the EAS payload
  for Base).
- `sdk/SCHEMAS.md` — the published schema registry. The
  `nic_attestation` uid there is pinned by a test; if you change the
  schema, update the registry in the same commit.
- `recorder/` — Signet recorder CLI (`record.mjs`, `verify.mjs`,
  `status.mjs`). Broadcasts to Signet only, via public APIs. Wallet
  at `recorder/.wallet.json` (gitignored, test key, worthless coins).
- Root — the demo site (static, GitHub Pages).

## Commands

- Tests: `node --test sdk/test/*.mjs recorder/test/*.mjs` — all must
  pass before you push. Tests never call live calendars; live OTS
  behaviour is exercised by running `sdk/examples/timestamp.mjs`.
- The SDK has zero dependencies and no build step. Keep it that way.

## Rules

- Work on a fresh branch off `main`; open a **draft** PR; signed
  commits (`git commit -s`). Never merge your own PR.
- No claim comments on issues. The draft PR is the signal.
- Never broadcast to mainnet. The recorder is Signet-only; the SDK
  never broadcasts at all. OTS timestamping is safe: the public
  calendars do the broadcasting.
- Never commit `recorder/.wallet.json` or any key material.
- Public copy is understated and factual. No superlatives, no "first"
  claims you have not verified against the chain or the code.
- Errors must teach: when something fails, say what happened and
  what to do next, in plain language — never a bare code or stack.
