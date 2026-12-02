# Draft Quote editing repair

- Status: release_candidate; development only, not deployed.
- Base: f37c8a9900bc3a192dbd62536dab46e4962d73e2 (fresh origin/master).
- Validation observed: 2026-12-02 10:45 HKT / Asia/Hong_Kong.

## Problem and behavior

The shared Create Quote layout had retained disabled product/accessory/offer controls, while the save API accepted only dimensions and text. Unlocking the browser alone would therefore discard edits. The editor now accepts, validates, recalculates and persists existing items' product type, size basis, dimensions, levels, quantity, structure, lights, standard/custom accessories, optional add-on selections and content. Language, expiry, Notes, Terms and offer controls are also editable. A successful save offers a fresh **繼續修改報價** action instead of leaving the owner on a permanently disabled form.

Existing China freight, Hong Kong freight and profit are preserved as saved row totals, including when quantity changes. Text-only edits and offer-only edits preserve historic agreed item prices; only changed pricing inputs reprice the affected item. Outside-based Display Boxes derive inside dimensions using the newly selected structure/light allowances. Saved legacy product/accessory choices remain visible rather than disappearing during hydration. Custom Terms are displayed as saved on English documents, with escaping; the exact default Chinese Terms still use the existing English translation.

Customer identity, source/Inquiry/month links, delivery charge mode and existing item count remain protected. Converted/non-Draft documents cannot be overwritten. No new customer, Quote, Order, Invoice or Item is created by this editor. The original public link and immutable item identities remain unchanged. Dimension/structure image changes still invalidate only the changed render contract and use the existing image pipeline. Both attribution activation gates stay false. The non-selling reissue document guard from the base is retained.

## Validation

- Full `npm test`: 291 passed, zero failed/skipped; `npm run build` passed.
- Full underlying test script and TypeScript build also verified with Production-compatible Node 22.23.5; the default workstation commands use Node 24.14.1.
- Synthetic owner-route regression: structure/RGB/background changes, custom zero-price extra, optional mirror, fixed discount, product-type/panel-face changes, invalid negative accessory quantity, custom English Terms escaping, unchanged costs and immutable item ID. Offer-only edits retain a manually agreed item price.
- Actual local browser edit/preview/confirm/reopen: Notes-only edit retained total; RGB/backlight and discount persisted; type change to an individual panel, dimensions, quantity and description persisted; preview total matched the live form and fresh saved form; saved freight/profit values were unchanged. Synthetic fixtures only, with no Production writes or customer data.
- Existing CSRF/session ownership, stale snapshot, confirmation expiry, idempotency, conversion lock, Invoice/Receipt/customer/finance/image/Supplier regressions passed.

## Release boundary and recovery

Keep this branch/Draft PR separate from unpaid-Invoice PR 28. Merge and Production deployment require scope-specific Owner approval. No Airtable schema, credentials, Railway settings or real business records were changed. Before an approved release, re-fetch master and verify the exact tested tree. Code rollback target is the base f37c8a9, which retains the independent reissue protection. Do not roll back further to a version that exposes fulfilment-only lines on historical customer documents. Do not delete saved Quote edits during rollback.
