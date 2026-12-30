# Hong Kong Quote date and January inquiry-month readiness

As of 2026-12-30 HKT (Asia/Hong_Kong). Month provision: `production_live`. Application date fix: `release_candidate`, not merged or deployed at this milestone.

## Verified baseline and duplicate check

Fresh GitHub master is `935364fbffe2aeaa503682baed4a1441c722be79`. Actual Railway Active deployment Details were re-read on 2026-12-30 HKT: deployment `468853bd-8031-42c9-8e67-874aa297f17d`, that exact source commit, Node 22.23.5. Production still has Create Quote's UTC date expression. No runtime variables or credentials were read.

Control Plane immediate work orders, relevant inbox/handoff/conflict records, and GitHub PR searches were checked before implementation. Existing Draft PR 50 concerns invoice-conversion month-option acceptance, not this new-Quote date defect. It and PR 28 remain separate. No duplicate date-fix task was found; a failed GitHub Issue-search request is not counted as a successful zero-result search.

## Production month provision

The selected existing Monthly Performance table had seven month records, no January 2027 duplicate (including trimmed names), and no matching provisioner in the Quote source or Control Plane procedure records. Airtable listed one unrelated, undeployed weekly-document automation; no automation was executed, edited or enabled. The existing Quote path only reads Monthly Performance; it does not create a missing month.

The Owner's explicit instruction authorized one blank `2027-01` month record. Only Month, Month Start and Month End were set, using date-only values `2027-01-01` and `2027-01-31`, following existing inclusive month boundaries. No metrics or links were populated. Readback confirmed exactly one January record, all seven historical month/date values unchanged, and empty acquisition/Quote/Order/Delivery/marketing links and Notes. Actual record identity remains in the owning business system, not this public repository.

A fresh, read-only Production Create Quote form contains exactly one `2027-01` option. Selecting it locally was verified without submitting the form. Quick Inquiry's current `getHongKongMonth()` lookup is verified offline against the matching January seed; no real Inquiry or Quote was created for QA. The full live table and field identities are recorded only in the private Control Plane.

## Minimal application change

Create Quote changes only:

```ts
const quoteDate = getHongKongDate();
```

This replaces the UTC `toISOString().split('T')[0]` business date. The existing value is reused for the new Quote, its automatically created Inquiry, and the creator/customer-facing date. An existing Inquiry keeps its original date and first-touch month. `Created At` still uses the unchanged UTC ISO timestamp. Quick Inquiry already uses Hong Kong date/month helpers and needs no runtime change.

The package test script now includes the new offline HTTP acceptance file. The existing strict whole-source fingerprint test was updated only after verifying that `src/index.ts` differs from deployed source by exactly this one line. Both attribution gates remain literal false; the guard itself was not relaxed. No dependency or lockfile change.

## Actual acceptance

The new `src/test-only/hkt-quote-inquiry-date.e2e.test.ts` invokes the actual Create Quote, Quick Inquiry, Create Quote selector and public Quote routes with synthetic data and a simulated Date. Its fetch guard rejects non-loopback traffic; it prohibits local Monthly Finance writes and confirms no test Customer creation or month-seed mutation.

| UTC clock | Hong Kong business date | New Quote / auto Inquiry / displayed date | Quick Inquiry month | Quote Created At |
| --- | --- | --- | --- | --- |
| 2026-12-31 15:59 | 2026-12-31 | 2026-12-31 | 2026-12 | 2026-12-31T15:59:00.000Z |
| 2026-12-31 16:00 | 2027-01-01 | 2027-01-01 | 2027-01 | 2026-12-31T16:00:00.000Z |

Before the fix, the new tests reproduced two January Quote-date failures while the already-correct Quick Inquiry boundary tests passed. After the fix, all five new scenarios passed, including reuse of an active December Inquiry with its original date, acquisition month and timestamp intact while the new Quote belongs to January.

Final Node 22.23.5 validation: `npm test` **296 passed, zero failed/skipped**; `npm run build` **passed**; diff whitespace check passed. Initial full-suite failure was the intentionally pinned source fingerprint after the one-line change; the exact reviewed new fingerprint was recorded and the full suite rerun successfully. No release package was built or deployed from the failing state.

No real customer, Inquiry or Quote was created for testing; no historical data, numbering rule, existing invoice-month option, Monthly Finance, Production Finance refresh or test message was changed/run.

## Release gate and rollback

The month record is already live under the explicit one-record instruction. The application date fix remains a separate Draft until the exact tested PR is approved for merge and Railway Production deployment. Do not describe the date fix as live before the actual deployment is verified.

The source-only rollback target is previous Active deployment `468853bd-8031-42c9-8e67-874aa297f17d` / commit `935364fbffe2aeaa503682baed4a1441c722be79`. No schema migration, configuration change, credential change or record rollback is needed. Retain January Monthly Performance and the already-approved Order/Item month choices during rollback. Never rewrite existing Quote/Inquiry dates or change any issued document number. A source rollback temporarily restores the old UTC-date defect, so it is only recovery from an actual new-release problem, not a recommended steady state.
