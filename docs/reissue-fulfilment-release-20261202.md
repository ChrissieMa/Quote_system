# Non-selling reissue fulfilment boundary

- Status: approved_for_production.
- Base: 7f59349a802c3d837c4c39fcc4d47672cced582a.
- Scope: Owner approved the reviewed independent reissue repair, protection of historical customer documents, a specified local-delivery fee override and separate fulfilment records on 2026-12-02 HKT. This is not authorization to confirm the Supplier's open shipment draft or mark any freight/payment settled.

## Code and data boundary

An explicit fulfilment-only line has Item Type `補發配件`, a strict `MMMYYNN-Rn` Item No and numeric Product Amount zero. Only this combination is excluded before confirmed Order Items are overlaid onto public Quote and Invoice documents. Regular product sales, positive-price replacements and legacy A/B suffixes keep their existing behavior. The original Order, customer identity, receipt, original sale and historical item weights are preserved.

No change is made to Supplier's mapping, signing, outbox, receipt or freight calculation. A new, independently identifiable Order Item with no previous China Shipment is supported by the existing receiver. Existing shipped Items remain blocked from another batch. The same Supplier draft/parcels can therefore be matched after the separate record exists without recreating or resending the draft.

## Controlled business repair safeguards

Actual record IDs, shipment numbers, weights, monetary amounts and customer contents are not stored here. Before an approved record change, re-read the exact targets, verify unique identity and compare the saved state. Create only the independently reviewed fulfilment line linked to the existing Order; do not clone the original sale or create a new customer/Invoice. Unknown supplier cost stays blank.

Deliveries already has a `Reissue` type and a `Draft` label state. A separately reviewed delivery may remain without an arrival/delivery date or arrival status while Supplier confirmation is pending. Do not put it into `到貨`, mark the batch shipped, invent Hong Kong package counts, or manufacture extra lamp packages from the China parcel count. The native normal-order creation flow is not used because it returns the original Delivery for Orders that already have one.

Add a nullable currency `Driver Cost Override HKD` to Deliveries. Its Driver Cost formula uses the explicit override (including zero) when populated and otherwise retains the exact old weight formula. This changes no existing delivery costs because their override remains blank. Preserve the old formula in the controlled schema readback for rollback. Record the reviewed incremental local fulfilment cost once in the existing Order reissue-cost field, never also as a new sale, supplier cost or Business Expense. Keep payment status untouched. This scoped repair does not introduce a general split-shipment or automatic reissue workflow.

## Validation and rollback

2026-12-02 HKT, Node 22.23.5: full `npm test` 290 passed, zero failed/skipped; `npm run build` and diff check passed. A synthetic legacy Quote/Invoice test verifies byte-identical public documents before/after adding a non-selling reissue line. Classification guards retain positive-price replacements and normal suffixes. Existing receiver/Airtable mock tests cover independent target writes, unchanged weights, failure recovery and duplicate replay protection.

Both attribution gates remain disabled. Merge/deployment are limited to this boundary correction. Rollback code to the base commit and restore the previous Driver Cost formula if needed; preserve newly created business records for review rather than deleting or overwriting history. Do not confirm or resend an open Supplier draft as part of rollback.
