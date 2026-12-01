# Quote editor release candidate

- Status: release_candidate; development only, not merged or deployed.
- Version: SYS-QE-20261201-RC1.
- Base: fc6a47db349d7fbf1f76b6d873056cca942a49ff (master fetched 2026-12-01 HKT).
- Owner-approved behavior: changing dimensions recalculates product/accessory pricing while retaining each row's saved China freight, HK delivery and quoted profit. Preview the old/new total before saving.

## Included

- Owner-only `修改報價` entry for unconverted Draft Quotes. Edit dimensions, levels/heights, quantity, description, display-item text, Notes, language and expiry. Existing structure/accessories, terms, customer identity and acquisition links remain unchanged.
- Reuse authoritative pricing. Outer-based Display Boxes derive inner dimensions using the existing structure/light allowances; manual outer rules for cases, stairs and standalone panels remain intact.
- Notes/description-only changes retain saved pricing. Ambiguous legacy discount records fail closed when repricing would lose their discount.
- Same Quote identity/link; no new Quote, Customer, Order, Invoice or Delivery is created.
- Owner session, same-origin and CSRF checks; session-bound 15-minute preview plans; full-record stale checks; idempotent confirmation and read-back verification. Quote edits and conversion share a lifecycle lock, with existing item-metadata locking retained.
- Changed-size quotation images are invalidated and enter the existing renderer workflow if configured. Unchanged images retain their metadata.
- Inquiry options: latest 100 by Inquiry Date descending; show date and retain related Quote history.
- Stair inputs: show outer-only requirements, hide irrelevant inner fields, explain missing outer size/Levels beside Amount, handle both input and committed change events. Formula unchanged.

## Evidence

2026-12-01 HKT, Node 22.23.5: full npm test 288 passed, 0 failed/skipped; TypeScript build passed. Tests include retained freight/profit despite tampered browser values, exact stair repricing, outer-based magnetic/light geometry, stale image invalidation, no preview writes, concurrent/replayed save, stale/converted/partial-conversion rejection, owner-session isolation, CSRF/origin checks, escaped content, Inquiry ordering and original regressions.

Task-owned local Chrome QA used synthetic records only: stair 50 x 14 x 6 with Levels 2 immediately calculates; missing Levels is explained. Synthetic draft edit changed depth 18 to 14, previewed total 142 to 130 while retaining row costs 40/10/20, and saved successfully. No Production business records or schema were changed during development.

The reported original no-price failure was not reproduced with complete outer fields and Levels in a fresh Production page. Confirmed UI ambiguity and silent missing-field behavior are addressed; do not claim a proven pricing-formula outage.

## Release gate

Separate Owner approval is required for this candidate's merge/Production deployment. Both attribution gates remain disabled, matching the current Production baseline. Roll back by redeploying the prior fc6a47d release if acceptance fails. Production acceptance should use read-only existing pages or a separately approved disposable synthetic record; no customer/financial contents belong in shared evidence.
