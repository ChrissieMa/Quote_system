# Shared Quote form and mobile readability

- Status: approved_for_production. Owner explicitly approved both UI changes and direct deployment on 2026-12-01 HKT; deployment evidence will be recorded on the release PR after success.
- Version: SYS-QUOTE-UI-20261201-RC2.
- Base: af6c57ecb4024ade5bfbcbd1204c62dd84b71f52, fetched again at 2026-12-01 15:19 HKT. This is the verified previous Production release, not an unmerged Draft branch.

## Changes

Draft editing now renders the original Create Quote form, including the original item table, dimension/level controls, accessory groups, pricing summary and Notes. Saved values are populated automatically. Existing customer/source links, item types/accessory selections, terms, freight, profit and discounts remain protected within the previously approved editing scope. Dimensions, levels, quantity and descriptive text can be edited. Preview and confirmation retain the same Quote identity and the existing owner/session, origin, CSRF, stale-record, conversion-lock and idempotency protections.

Shared controls normalize legacy level-height text and derived dimensions on load. Unchanged specifications are sent back in their saved form so text-only edits do not reprice historical records. Changed dimensions use authoritative pricing; outer-based boxes retain their existing structure/light allowances.

Public mobile Quotes group every item's dimensions, accessories, description, quantity, amount, optional add-ons and quotation image (when present) inside one bordered table body. The number header now uses a sufficiently specific background selector, fixing white numbers on white backgrounds. Dimensions use 19px/800 weight; accessory tags use 17px/800 weight and thicker borders. Each complete item has a 3px outer border. The mobile material banner reads `全線採用 5MM 高清亞加力厚板` on one line; desktop keeps its full wording. Desktop Quote tables and Invoice/Receipt templates retain their layout.

## Validation

2026-12-01 15:20 HKT, Node 22.23.5: full `npm test` 289 passed, zero failed/skipped; `npm run build` passed; `git diff --check` passed. Tests cover shared form rendering/script syntax, escaping, each numbered item keeping dimensions/accessories/amount within its own group, unchanged Invoice grouping, all existing Quote editing safety and financial regressions.

Task-owned Chrome, synthetic loopback fixtures only:

- Stair depth 18 to 14: preview 142 to 130 and successful same-record save; costs 40/10/20 retained.
- Multi-item Quote hydration: integrated magnetic box with single lighting, custom accessory and stair preserved. Changing outside length 28 to 30 derived inside length 27 to 29, previewed/saved total 956 to 972, costs 50/100/200 retained; reopening showed saved dimensions.
- Three-item legacy cabinet fixture: Notes-only change preserved the manually saved cabinet amount 777 and Quote total 1733 despite normalized level-height display.
- Actual CSS viewport 390 x 844 and 320px wide: page scroll width equals viewport width; banner remains one line; all four Item numbers and complete outer borders present; long accessories/descriptions wrap. Desktop table remains a table after viewport reset.

No real business records, Airtable schema, credentials or Production settings were changed during development. Both attribution gates remain disabled, matching the base. Rollback target: af6c57ecb4024ade5bfbcbd1204c62dd84b71f52 / previous deployment 60b0e9d2-a9a2-46b0-af83-a5daeaa925db. Final Production status requires actual deployment evidence.
