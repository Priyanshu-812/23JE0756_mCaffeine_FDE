# PEP Brands PO approval tool

## Completed

- Read the assignment and inspected the text layers of all four sample PDFs.
- Confirmed the scope: Ops reviews and submits purchase orders, Finance decides, and the app preserves the original PDF and action history.
- Identified the four sample cases: clean digital PO, mismatched total, re-sent duplicate, and garbled text requiring manual entry.

- Scaffolded React/Vite and Express, added a backend Dockerfile, and included environment variable templates and ignore rules.
- Verified the production frontend build and the Express liveness response with the frontend CORS origin.

- Added SQL for the PO schema, unique PO number index, private bucket, demo roles, and limited API database role.
- Added Supabase sign-in, Express session verification and role middleware, database-aware health check, and a Creator-only PDF extraction preview.
- Added Flask extraction with PyMuPDF, optional Tesseract OCR, and opt-in Gemini suggestions. Verified digital extraction on all four samples with OCR disabled, including five rows in the clean and resent PDFs, three rows and the printed amount in the mismatch PDF, and manual fallback for the garbled PDF. Verified optional Tesseract OCR on the garbled sample (four rows), auth decisions with mocked Supabase/Postgres, Gemini request and response handling with mocked HTTP, and the frontend build.
- Documented hosted Supabase provisioning, local environment setup, and manual verification in SETUP.md. Applied the schema in the hosted Supabase project. Verified all four tables have RLS enabled and the PDF bucket is private. Verified the four confirmed hosted demo accounts and their assigned roles. Configured the Supabase project URL and publishable key in the local apps and a shared local processor token. The frontend production build passes with this configuration. Configured the session pooler URL and verified the TLS certificate with the Supabase CA. Hosted SQL confirms the runtime role and its policy exist. The pooler currently rejects the local runtime password (28P01), so hosted application sign-in is pending.

- Added and tested the processor's authenticated PO validator. It checks required fields, dates, positive quantity and unit prices, totals within ₹1, and returns exact integer paise as strings. It flags the mismatch sample and reports when there are no line items. The Express submit workflow still needs to call it.

- Implemented the PO workflow and React UI: upload and store the original PDF, review/edit drafts, reserve PO numbers, validate on submit, approve/reject, resubmit, and view append-only history. The decision and history writes commit in one transaction.
- Applied both migrations to local Postgres in a temporary integration check. Verified duplicate upload cleanup, role and ownership checks, amount-error forwarding, the full rejection/resubmission/approval path, repeated decision rejection, and denial of audit deletes. Auth, Storage, and processor responses were mocked for this check. The processor has separate PDF tests and the frontend production build passed.

- Prepared the single-service Render deployment with a root Dockerfile and Blueprint. The production-mode smoke test served the React build, exposed only public Supabase configuration, and returned 401 for an unauthenticated PO request.
- Render is signed out and the existing GitHub CLI token is rejected. Public deployment also needs the second SQL migration, a working database runtime password, and a server-only Storage key.

- Added and ran a localhost-only demo independent of hosted credentials. Browser sign-in and the Creator upload form loaded. A separate disposable localhost run exercised all four real PDFs through Flask, local Postgres, and file storage, including mismatch, duplicate, manual fallback, original PDF download, ownership, self-approval, rejection, resubmission, approval, history, and sign-out.

- Styled the sign-in, role-aware queue, responsive PO review screen, decision controls, validation feedback, and audit history. Verified in the browser with a separate local database: uploaded and submitted the clean sample as Creator 1, approved it as Approver 1, and confirmed both history entries as Creator 1. The original local demo stays available at port 5174.

- Fixed duplicate uploads so the Creator's own saved PO opens with its persisted details. A cross-owner duplicate returns only a generic warning. Verified both API responses and the full localhost workflow in a disposable database.

- Switched port 5174 to the Supabase-backed app with `scripts/start-local.sh`. The hosted dashboard still shows zero POs, five role assignments, and no workflow migration. The Supabase pooler rejected the configured password (28P01), and the backend has no Storage secret. The local UI now reports database health separately from API connectivity.

- Fixed the runtime database URL by removing encoded square brackets around the existing working password. Verified the restarted localhost API returns 200 from `/health` and reads all five hosted role assignments. At that point PO writes still needed the workflow migration and Storage configuration.

- Applied the hosted workflow and Storage migrations. Express uses the account's access token and scoped Supabase Storage policies for the private bucket. Verified a real `sample_1_digital.pdf` upload through the localhost API with the hosted Creator account: Supabase Postgres now contains draft `PO-2026-001` with five extracted lines, and the private Storage object returned the exact PDF bytes through a signed URL.

- Added live validation to editable PO review. The UI compares printed and calculated totals and highlights mismatches before submission. Verified real Supabase draft PO-2026-003 reports ₹1,42,500 versus ₹1,24,500, rejects a direct submit, and passes preview once the total is corrected without changing the saved draft or history.

- Enabled page-level OCR in the Supabase-backed localhost app and Render configuration. Digital pages keep their text layer. Image-only and garbled pages use Tesseract, with manual fallback if extraction fails. Verified all four assignment samples, an image-only scan, the manual fallback, and the shared validator. Verified samples 1 and 4 through the running localhost API without creating extra PO rows.

- Reproduced a same-number scanned upload whose printed total differed from the saved PO. Duplicate uploads now show the incoming scan's validation separately from the existing order. Verified the supplied scan through the hosted-backed localhost API: OCR read ₹2,01,400 versus ₹1,91,400, returned a duplicate warning, and preserved the saved PO and row count.

- Fixed ruled-table OCR after reproducing the failure on the original PDF saved in the latest manual draft. The processor removes grid strokes from an OCR copy, prefers the extraction with more recognized rows and fields, and parses alternate date and supplier labels. Verified the original PO-2026-008 through localhost: four rows, ₹1,36,000 printed versus ₹1,41,000 calculated, and a blocking validation error. All four assignment samples and the earlier wrong-total scan still pass their expected extraction and validation results.

- Simplified the frontend into a compact, neutral PO workspace. Verified hosted sign-in, the Creator queue, the scanned PO review form, and the mismatch-driven disabled Submit button in the browser. The production frontend build passed.

- Published the audited source to GitHub and deployed the free Render service. Verified public database health, unauthenticated API rejection, OCR, synthetic draft upload, amount validation, private original PDF download, and persistence across separate logins. The public approval and rejection path still needs an Approver account check.

## Stack and service boundaries

- One Render Docker service serves React and Express on the same origin. Flask stays on loopback inside that service.
- Supabase Auth provides sessions. Express verifies sessions and enforces roles, ownership, and approval transitions.
- Supabase Postgres stores PO records and audit events and enforces unique PO numbers. Supabase Storage holds original PDFs in a private bucket.
- Express will call Flask internally for PyMuPDF extraction and exact amount validation. Express will require successful validation before submission.
- Deliver manual uploads, digital extraction, and manual fallback first. Revisit Tesseract OCR, Gemini structuring, and Gmail import after the assessed scope is working.
- Keep privileged credentials in server environment variables. Vite environment variables are public.

## Working agreement

- Use this chat for the project and preserve the full transcript for submission.
- Discuss each part before implementing it. Record decisions and verification here as work progresses.
- Use this folder for the build and the separate assignment folder for the source brief and samples.

## Remaining

- [ ] Publish the assignment repository and deploy the prepared Render Blueprint, then verify the public app.
- [ ] Core A: verify the remaining hosted demo accounts and the full hosted approval cycle. Hosted Creator login and draft creation passed.
- [ ] Core B: configure the public app, hosted database with a unique PO number, original PDF storage, database-aware health check, friendly errors, logs, and environment configuration.
- [ ] PDF Level 1: verify the deployed PDF upload, manual fallback, editable draft, and amount validation.
- [ ] PDF Level 2: verify the deployed line-item extraction, review table, and totals.
- [ ] Wire the processor into hosted deployment and verify opt-in Gemini with real credentials if used.
- [ ] Verify end-to-end workflows, including direct API permission checks and duplicate handling.
- [ ] Prepare the public repository, README, live URL, four test logins, and unedited chat export plus a share link if supported.

## Next discussion

Verify hosted accounts, then agree on PO creation, submit validation, transactional approval transitions, and audit history. Assignment deadline: 28 November 2026 at 10:00 PM IST.
