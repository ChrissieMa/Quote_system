# Quote / Invoice 2027 month readiness

Status: `production_live` for the two approved month-option additions only. Verified 2026-12-20 00:23:40 HKT (Asia/Hong_Kong). Application source, numbering policy and Finance reports are unchanged.

## Current source and deployment

Fresh GitHub master: `935364fbffe2aeaa503682baed4a1441c722be79`. Railway's actual Active deployment Details were re-read on 2026-12-20 HKT and identify the same exact commit, deployment `468853bd-8031-42c9-8e67-874aa297f17d`, Node 22.23.5, Production service https://quote.lksdisplaybox.online. This is a new verification of the old deployment, not an assumption that master equals Production and not a new deployment.

Control Plane immediate work-order sources, relevant inbox/conflicts and GitHub PR/Issue searches found no matching 2027 rollover task. PR 28's payment-deferred workflow is still a separate Draft and was not used as the development base. Existing Drafts were not changed.

## Minimal approved change

The invoice conversion uses its Hong Kong invoice date, not the old Quote's year. The two literal arrays in `src/index.ts` intentionally differ. Added January through December 2027 to both existing single-select fields, retaining every old choice ID, name, colour, position and the field IDs/types. The pre-existing extra legacy Order-month option was also retained. No record, link, table name or formula was changed; no next-year Order table was created.

| Existing table / field | Added labels with distinct spelling |
| --- | --- |
| Order_2026 / Order Month & Year | January_2027 through December_2027; February position is **Febuary_2027**, September position is **Sepember_2027** |
| Order Items / Month | January_2027 through December_2027; **February_2027**, **September_2027** |

Owner explicitly approved saving only these two fields after viewing the test results and proposed configuration. Existing option totals were 13 and 12; final totals are 25 and 24. Independent metadata readback and reopening both customization dialogs confirmed all 24 additions. The full before/after schema snapshots, field/base identities, verification time and checksums belong to the **private Control Plane evidence**, not this public repository. A read-only Production dashboard record-lineage check matched the selected Airtable base without reading runtime variables or secrets.

## Isolated acceptance

The new `src/test-only/year-rollover-readiness.e2e.test.ts` executes the unchanged actual HTTP conversion and payment routes with synthetic two-item December Quotes, a strict in-memory select-option adapter and Airtable-style inverse links. Only Date is simulated; non-loopback fetch is forbidden. No real credentials, customer orders, Production test records, messages or Production Finance refresh are used.

- HKT 2026-12-31 23:59: one December Order, two December Items with correct content and both link directions. January replay keeps the same invoice date, Order and Invoice identities.
- HKT 2027-01-01 00:00: the same kind of December Quote creates one January Order and two January Items; exact replay creates nothing additional.
- Neither field extended: conversion fails before creating an Order. Only Order extended: one Order and zero Items, error response, no converted-success marker. Extending Items then retrying reuses that Order and creates exactly two linked Items, retaining the original invoice date even on a next-day retry.
- Deliberately persisted one-of-two Item failure: request and retry remain errors, one Order/one Item retained for explicit review, no duplicate and no false success. This does not claim automatic repair of an already-corrupt partial order.
- All twelve 2027 months execute the real conversion path, including the distinct February and September spellings.
- December Invoice paid at January midnight: original Order and two Items retained, December invoice/month unchanged, January pay date and one Receipt; payment replay retains that Receipt.

Final validation on Node 22.23.5: **18/18 dedicated tests**, **291/291 existing full-suite tests**, **npm run build passed**; zero skipped/failed in final runs. The first harness revisions corrected test-only empty-field typing and re-authenticated after a simulated next-day session expiry. Application code was not altered to make tests pass. Expected injected failure messages are intentional.

Run the dedicated acceptance separately because the existing npm test script is intentionally unchanged:

```sh
node --test -r ts-node/register src/test-only/year-rollover-readiness.e2e.test.ts
```

This evidence/test-only branch does not need to merge or deploy for the metadata additions to work. No runtime code, dependency, package script, QT/ORD/INV/RCPT sequence, Finance logic or PR 28 behavior changed.

## Safe recovery

No application rollback is needed because nothing was deployed. Preserve the private before/after snapshots. If a problem is found, pause manual new-year conversions and inspect option usage counts without changing records. Removing even a new option can clear cell values: only consider removing the exact newly created choice IDs after confirming zero usage and obtaining separate deletion approval. If any option is used, retain it and review a data-preserving correction. Never replace the full options array with the old snapshot, recreate old IDs, rename spellings, remove used choices, delete orders or restore an older database.
