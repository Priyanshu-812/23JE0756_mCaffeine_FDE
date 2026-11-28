# PEP Brands purchase order workflow

**Candidate:** Priyanshu Patel
**Admission number:** 23JE0756
**Live URL:** [pep-po-workflow.onrender.com](https://pep-po-workflow.onrender.com/)

This app replaces spreadsheet-based PO entry and approvals. Operations uploads a PDF, reviews the extracted values, and submits the PO. Finance approves or rejects it. Rejected POs can be corrected and resubmitted from the same record.

## Demo accounts

| Email | Password | Role |
| --- | --- | --- |
| `creator1@example.com` | `creator1@example.com` | Creator |
| `creator2@example.com` | `creator2@example.com` | Creator |
| `approver1@example.com` | `approver1@example.com` | Approver |
| `lead1@example.com` | `lead1@example.com` | Creator and Approver |

These credentials are for the hosted assignment demo. Select an account on the sign-in page to fill its email, then enter the password shown above.

## Run and deploy

From the project root, run `bash scripts/start-local.sh` and open `http://127.0.0.1:5174/`. This launcher starts the frontend, API, and PDF processor using the Supabase settings in `backend/.env`.

See [SETUP.md](SETUP.md) for the Supabase SQL, environment variables, local commands, deployment steps, and sample-based verification. Node 24 and Python 3.11+ are used locally. The root Dockerfile packages React, Express, and Flask on one Render web service. Render exposes Express, and Express reaches Flask on loopback.

```text
Browser (React) ── sign-in ──► Supabase Auth
      │
      └── HTTPS: PDF and access token ──► Express
                                             ├── local HTTP ──► Flask / PyMuPDF
                                             ├── HTTPS ───────► Supabase private Storage
                                             └── verified TLS ► Supabase Postgres
```

On upload, Express checks the Supabase session and Creator role, enforces a 5 MB limit, and hands the PDF to Flask. Flask returns extracted fields or an empty manual-entry draft. Express uploads the original to the private bucket, inserts the draft in Postgres, and returns it for review. Express checks access again before issuing a short-lived PDF link.

## Extraction and validation

Digital PDFs use PyMuPDF's text layer. The parser looks for recognizable PO headers and item rows in the supplied templates. Tesseract OCR runs on image-only or garbled pages. Readable pages use their existing text layer. OCR reads the supplied garbled sample, and PDFs whose fields still cannot be read fall back to manual entry. Review the result because unusual layouts, faint scans, and OCR character substitutions can change values. Optional Gemini previews require explicit enablement and a per-request opt-in. Gemini suggestions still require human review.

Python uses decimal amounts for arithmetic and returns integer paise as strings. It validates required fields, positive quantities and prices, valid dates, line totals, and the sum of line totals within ₹1. Postgres reserves PO numbers with a unique index that ignores case and surrounding spaces.

## Permissions and diagnostics

- **401** means no valid Supabase session. Express verifies the access token with Supabase and reads roles from a server-managed table.
- **403** covers an authenticated user with the wrong role or an attempt to approve or reject their own PO. The check applies to a dual-role account too.
- **404** covers a missing PO or a record outside the caller's view. Creators see their own POs and approvers see submitted POs.
- **409** covers duplicates, edits to locked records, and decisions on POs that already left the Finance queue.

Each submit or decision locks the PO row and commits the action history entry with the status change. The database runtime role has no update or delete grants on history. If Finance reports a failed approval, check `/health` for database reachability, then inspect the request's status and Render logs to distinguish authorization, transition conflicts, and runtime failures. Confirm the deployed service has the intended Supabase and processor configuration before retrying.

The parser supports the supplied templates, with manual entry for other layouts. PDFs are limited to 5 MB and ten pages. Gmail integration is outside the delivered scope. The web app, SQL, and Flask processor were built directly with React/Vite, Express, Postgres, the Supabase JS client, Flask, and PyMuPDF. Local integration used the two migrations with a temporary Postgres database and mocked hosted services.
