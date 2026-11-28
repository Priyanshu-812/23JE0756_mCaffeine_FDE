# Authentication and PDF processor setup

## Localhost with the real Supabase database

After provisioning Supabase and filling in the environment files below, run `bash scripts/start-local.sh` from the project folder. Open [the Supabase-backed local app](http://127.0.0.1:5174/), sign in using your Supabase account password, and upload a PDF. Its record will appear in Supabase Table Editor under `po_app.purchase_orders`. Check [the local API health endpoint](http://127.0.0.1:3101/health) first.

## Local demo without Supabase

Install the frontend and backend Node dependencies with `npm --prefix frontend ci` and `npm --prefix backend ci`. Create the Python virtual environment and install the requirements as shown below. Then run `bash scripts/local-demo.sh` from the project folder and open [the local app](http://127.0.0.1:5174/).

Use `creator1@example.com`, `creator2@example.com`, `approver1@example.com`, or `lead1@example.com` with password `pep-demo-local`. This mode uses embedded Postgres and a private local PDF folder under `backend/.local-data/`. It shares the PO API and Flask processor with the hosted app. The demo binds to loopback and cannot be started in production mode. Run `bash scripts/local-demo.sh --fresh` to open a separate empty demo on port 5176 and replay the sample PDFs. Stop an earlier fresh demo with Ctrl+C before starting another. The regular demo data stays in place.

## Supabase

1. Create a Supabase project. In its SQL Editor, run `supabase/migrations/001_core.sql` once. It creates the private application schema and the private `po-originals` bucket.
2. In Authentication settings, disable public signups. Use Authentication → Users → Add user to create and confirm four email/password users with distinct passwords. The sample email addresses are in `supabase/assign-demo-roles.sql`. Edit those addresses if needed, then run that SQL. The expected roles are Creator, Creator, Approver, and Creator + Approver.
3. In the SQL Editor, run `supabase/create-runtime-role.sql` with a strong generated password substituted in the editor. Use Supabase's **session pooler** connection details. Replace the pooler username with `pep_api.<project-ref>` and URL-encode the database role password. Add `?sslmode=verify-full&sslrootcert=supabase-ca.crt` to the URL. Then run `supabase/migrations/002_workflow.sql` once. Its grants let the runtime role manage PO and line records and append history. Then run `supabase/migrations/003_storage_access.sql` to allow signed-in Creators and Approvers to access only the PDFs they are entitled to use.
4. Copy the environment examples to local `.env` files. Keep the database URL, processor token, and Gemini key out of every Vite variable and out of git.

   | File | Values |
   | --- | --- |
   | `frontend/.env` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; locally `VITE_API_BASE_URL=http://localhost:3001` |
   | `backend/.env` | `PORT=3001`, `FRONTEND_ORIGIN=http://localhost:5173`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `PROCESSOR_URL=http://127.0.0.1:5001`, `PROCESSOR_TOKEN` |
   | `processor/.env` | The same random `PROCESSOR_TOKEN`, `ENABLE_OCR=1` with English OCR data installed. Optional `GEMINI_API_KEY` and `GEMINI_MODEL` from your Gemini project. |

   Use `openssl rand -hex 32` to generate the shared processor token. Store the generated passwords privately. Use Supabase's project URL and publishable key for both apps.

## Start locally

From the project root, run each service in a separate terminal.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev

npm --prefix backend ci
npm --prefix backend start

cd processor
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
set -a
source .env
set +a
.venv/bin/gunicorn --bind 127.0.0.1:5001 --workers 1 --timeout 45 app:app
```

For the Supabase-backed localhost launcher, place English `eng.traineddata` in `processor/.tessdata/` or set `TESSDATA_PREFIX` to a directory containing the file. The launcher enables OCR by default. On a standalone processor, set `ENABLE_OCR=1` and `TESSDATA_PREFIX`. The Docker image includes English trained data. To test the Docker image locally, use this command from the project root after building it:

```sh
docker build -t pep-processor processor
docker run --rm --env-file processor/.env -e PROCESSOR_BIND=0.0.0.0:5001 -p 127.0.0.1:5001:5001 pep-processor
```

## Verify

- Open `http://localhost:3001/health`. Expect HTTP 200 when Postgres is reachable, or 503 if the database is unavailable.
- Open `http://localhost:5173`. Sign in with each demo account and confirm that the displayed roles match the SQL.
- With a short-lived Creator access token kept in your shell environment as `ACCESS_TOKEN`, run the preview endpoint using an absolute sample path. The endpoint takes raw PDF bytes. Expect 401 without a valid token, 403 for the Approver-only account, and extracted suggestions for a Creator. This endpoint previews extraction before the PO workflow is added.

```sh
curl -sS -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H 'Content-Type: application/pdf' --data-binary @"$SAMPLE_PDF" \
  http://localhost:3001/api/extraction-preview
```

- To test Gemini with a supplied sample PDF, set `ALLOW_GEMINI=1` in Express and add `?gemini=true` to the preview URL. The processor sends extracted text to Google and returns suggestions for review. Use sample data unless you have permission to send the document text to Google.
- The root Dockerfile packages all three app processes for Render. The backend and processor subdirectory Dockerfiles can still build their respective services independently.

## Verify the full PO flow

1. As Creator 1, upload the clean sample. Verify that the original PDF opens, the five rows are filled, and Submit moves the PO into the queue.
2. Upload the resent sample and verify that the duplicate is rejected. Upload the mismatch sample and verify that Submit highlights the PO total.
3. As Creator 2, verify that Creator 1's PO is absent. As Approver 1, reject the submitted PO with a reason. Reopen it as Creator 1, verify the audit entry, and resubmit.
4. Approve as Approver 1. Check that the final PO and all action history are visible to Creator 1. Use Lead 1 to verify that a dual-role user cannot approve or reject their own submitted PO.

## Deploy on Render

Use the root `render.yaml` as a Blueprint from the GitHub repository. It configures a free Docker web service with `/health` as its health check and generates the internal processor token. Set the deployed `DATABASE_URL` with full TLS verification and `sslrootcert=supabase-ca.crt`, the Supabase project URL, and the publishable key. Apply all three migrations before testing the PO workflow. The included CA certificate is public and comes from the Supabase database settings download.

Render serves React and Express from the same origin. React fetches public Supabase configuration from `/api/config` at startup, so the frontend build has no dependency on runtime secrets. Flask listens on loopback within the container. The separate frontend and backend remain usable for local development.
