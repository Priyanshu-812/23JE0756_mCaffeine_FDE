# PEP Brands Purchase Order Workflow

**Name - Priyanshu Patel**

**Addmission No.- 23JE0756**

**Live app:** [pep-po-workflow.onrender.com](https://pep-po-workflow.onrender.com/)

**Health check:** [`/health`](https://pep-po-workflow.onrender.com/health)

Operations uploads a purchase order (PO), checks the extracted details, and submits it to Finance. Finance approves or rejects it. The Creator can correct and resubmit a rejected PO on the same record.

## Test logins

| Email | Password | Role |
| --- | --- | --- |
| `creator1@example.com` | `creator1@example.com` | Creator |
| `creator2@example.com` | `creator2@example.com` | Creator |
| `approver1@example.com` | `approver1@example.com` | Approver |
| `lead1@example.com` | `lead1@example.com` | Creator and Approver |

Click a demo account to fill both fields, then click **Sign in**. Use Creator 2 to check PO isolation and Lead 1 to check that a dual-role user cannot decide on their own PO.

## Part 1 coverage and sample PDFs

- **L1 works.** Upload a digital PDF up to 5 MB. The review form pre-fills the PO number, date, vendor, and printed total. The app stores and displays the extraction method.
- **L2 works for the tested layouts.** The app fills an editable table with each extracted SKU, description, quantity, unit price, and line total.
- **Optional OCR works for the supplied garbled sample and tested image-only scans.** An unreadable document opens as a manual-entry draft.

The supplied PDFs are loaded by clicking **Upload PDF** as a Creator. No seed script is needed. `sample_1_digital.pdf` checks clean extraction. `sample_2_mismatch.pdf` checks the total warning. Upload `sample_3_resent.pdf` after sample 1 to test duplicates. `sample_4_garbled.pdf` checks OCR fallback. Use a fresh database or a new PO number to repeat a successful upload because saved numbers remain reserved.

## Run locally

Requires Node 24, npm, and Python 3.11+. For a new Supabase project, follow [SETUP.md](SETUP.md) to apply the migrations and create the four test accounts. Fill `backend/.env` using the provided example. The database connection string and processor token belong in the backend environment.

```sh
npm --prefix frontend ci
npm --prefix backend ci
python3 -m venv processor/.venv
processor/.venv/bin/python -m pip install -r processor/requirements.txt
bash scripts/start-local.sh
```

Open [localhost:5174](http://127.0.0.1:5174/). The launcher starts React, Express, and Flask. For local OCR, point `TESSDATA_PREFIX` to English Tesseract trained data or place `eng.traineddata` in `processor/.tessdata/`. The Render image includes that data.

## Architecture and upload journey

```mermaid
flowchart TB
    Browser["Browser · React UI"]

    subgraph Render["Render · Single Docker service"]
        API["Express API"]
        Processor["Flask · PyMuPDF and Tesseract"]
        API -->|Extract and validate over loopback| Processor
    end

    subgraph Supabase["Supabase"]
        Auth["Auth"]
        DB[("Postgres · POs, roles and audit history")]
        Storage["Private Storage · Original PDFs"]
    end

    Browser -->|Sign in| Auth
    Browser -->|Upload PDF with access token| API
    API -->|Verify access token| Auth
    API -->|Read roles and save workflow state| DB
    API -->|Store PDFs and request signed links| Storage
    API -->|Return draft for review| Browser
```

1. **Browser → API.** The browser sends the PDF and access token. Express verifies the session and Creator role and checks the upload size.
2. **API → processor → storage.** Express sends the bytes to Flask to extract fields, then saves the original PDF in the private `po-originals` bucket.
3. **API → database → browser.** Express records the draft, Creator, extraction method, and object key in Postgres, then returns the draft for review. Postgres enforces unique PO numbers. Opening the original PDF requires an access check before Express issues a short-lived signed link.

## PDF readability and amount checks

The processor checks each page's selectable text for enough recognizable words and a reasonable proportion of letter sequences. Image-only pages and pages with garbled text go through Tesseract. For ruled scans, the processor also tries an OCR copy with long grid strokes removed and keeps the pass that recovered more complete rows and fields. If the parser still cannot identify PO data, the Creator enters it manually.

Python uses `Decimal` for quantity and price arithmetic and stores money as integer paise. It compares each line total with quantity × unit price and the printed PO total with the sum of the lines, allowing ₹1 of tolerance. The review screen flags mismatches, and Express runs the same checks again on submit. When there are no line items, the app shows **Line items not checked**.

## Permissions and status codes

| Code | When and where |
| --- | --- |
| **401 Unauthorized** | Missing or invalid session. [`authenticate()`](backend/src/auth.js) verifies the bearer token with Supabase and loads the database roles. |
| **403 Forbidden** | The account has the wrong role, or an Approver tries to decide on their own PO. [`requireRole()`](backend/src/auth.js) gates routes, and the [decision route](backend/src/po-routes.js) checks the Creator ID. |
| **404 Not Found** | The PO is missing, or a caller tries to read or edit a PO outside their allowed view. [`canRead()` and `ownDraft()`](backend/src/po-routes.js) protect the record and its PDF link. Using the same response avoids revealing that another Creator's PO exists. |
| **409 Conflict** | Duplicate PO number, locked draft edit, or a decision on a PO no longer awaiting approval. [PO routes](backend/src/po-routes.js) map these conflicts to user-facing errors. |

Creators list their own POs. Approvers see submitted POs across Creators. Submit and decision routes lock the PO row and save the status and audit event in the same transaction. Audit history is append-only through the app.

## Key decisions and limitations

- **Stack.** React and Vite for the UI, Express and `pg` for the API, Supabase Auth and Storage, and Flask with PyMuPDF, Tesseract, and Gunicorn for the processor. The project was built directly with these libraries without a starter template.
- **Deployment.** A single Render Docker service serves React and Express, with Flask reachable on loopback. Supabase persists PO records and PDFs. If approval fails, check `/health` for database reachability, the request status for authorization or a state conflict, and the Render logs for runtime errors.
- **Limits and next steps.** The parser is layout-dependent. Skewed, faint, handwritten, and unfamiliar table layouts can require edits or manual entry. The app accepts unlocked PDFs up to 5 MB and ten pages. Next, expand the set of test layouts, use cell coordinates to improve table extraction, and add confidence indicators for fields that need a closer review.
