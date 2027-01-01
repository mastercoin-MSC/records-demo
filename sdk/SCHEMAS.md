# Schema registry — @mastercoin/records

Published record schemas. A schema's `uid` is the SHA-256 of its name
and ordered field list, computed by `defineSchema` — anyone can
recompute it and check a record's schema against this page. Reuse a
schema where one fits; define a new one only for a genuinely new
record type.

| Schema | UID | Fields |
|---|---|---|
| `home_deed` | `0xb98a9e9efae734fc3829e21f5f1c050cc6755d00a6cbbfaaa76ac3cee3825a11` | record_kind, property_address, parcel_id, title_status, owner_verified, owner_ssn |
| `homeowners_policy` | `0x87a19fb398f8a0c2dcdcedc0a753781daa0fa34f7be08b8c3ab600c39bef2019` | record_kind, insurer, policy_number, insured, coverage_type, coverage_usd, active_from, active_through |
| `hvac_warranty_escrow` | `0x09d53254bd40409e69a72702014efdd500d2138d84e48796176c27b6aadc8a98` | record_kind, provider, coverage_type, coverage_years, coverage_start, coverage_end, escrow_usd, milestone_count, escrow_security |
| `nic_attestation` | `0x289ecf8a182c88bc51fb5ca5f7b8df2e29f577cd39fbc282d91cb9dc4341c4df` | record_kind, record_root, eas_chain, eas_schema_uid, note |

Notes:

- `nic_attestation` is the envelope schema for dual-anchored NIC
  records: it wraps an inner record's root and names the chain and
  EAS schema the envelope's root is mirrored under. NIC is Alex
  Gibson's records concept. See `sdk/examples/dual-anchor.mjs`.

- Field values in records are strings. Private fields (for example a
  policy number) stay inside the encrypted record; proofs disclose
  only the fields a verifier needs.
- Custom schemas: `defineSchema({ name, fields })` registers a schema
  and returns its uid. Custom schemas are local until published here
  by a pull request.
