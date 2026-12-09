# Document logo refresh

- Status: release_candidate; not merged or deployed.
- Fresh base: 00b19bb385dbb1d8ea458e48612e149a613b0247, origin/master.
- Owner's final mapping: Package Detail and DRIVER DELIVERY NOTE use the PDF-derived line logo; every other document uses the supplied three-dimensional PNG logo. This repository owns Quote, Invoice and Receipt, all of which use the PNG.

The supplied PNG is copied byte-for-byte into `assets/lks-document-logo-20261209.png` (SHA-256 `220333757ba00a77a2d32a2ce8eefb0b49495cf6f71d8ce60379ae2fbf78516d`). A single fixed same-origin public asset route serves it with a versioned immutable URL; there is no general filesystem/static-directory exposure. The shared document header uses that URL, replacing the old external image dependency. Header image sizing displays the original square artwork without stretching or modifying the source bitmap.

Validation on 2026-12-09 HKT: full 291 tests and build passed on workstation Node 24.14.1. The served PNG returned HTTP 200 and was byte-identical to the committed asset. Actual local synthetic Quote, Invoice and Receipt browser previews loaded the new image, with correct titles/company information and no logo overlap or clipping. Screenshots are local-only synthetic evidence. All existing business logic, document content, totals, item data and security boundaries are retained. Both attribution activation gates remain false; the whole-source review hash was updated for this logo-only change.

No production data, schema, settings, credentials or other repositories were modified. Merge and deployment require separate Owner approval. Code rollback target is the fresh base above; do not remove the existing reissue document guard or alter saved business records. Existing previously downloaded PDFs remain unchanged; future document rendering uses the new image after deployment.
