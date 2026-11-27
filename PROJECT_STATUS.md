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
- [ ] Core A: fix the hosted runtime login, apply the workflow migration, and verify the four hosted demo accounts end to end.
- [ ] Core B: configure the public app, hosted database with a unique PO number, original PDF storage, database-aware health check, friendly errors, logs, and environment configuration.
- [ ] PDF Level 1: verify the deployed PDF upload, manual fallback, editable draft, and amount validation.
- [ ] PDF Level 2: verify the deployed line-item extraction, review table, and totals.
- [ ] Wire the processor into hosted deployment and verify opt-in Gemini with real credentials if used.
- [ ] Verify end-to-end workflows, including direct API permission checks and duplicate handling.
- [ ] Prepare the public repository, README, live URL, four test logins, and unedited chat export plus a share link if supported.

## Next discussion

Verify hosted accounts, then agree on PO creation, submit validation, transactional approval transitions, and audit history. Assignment deadline: 28 November 2026 at 10:00 PM IST.
