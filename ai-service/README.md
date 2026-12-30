# AI service

## Run locally in PowerShell

From the repository root:

```powershell
Set-Location .\ai-service
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Create `ai-service\.env` locally and set the existing MongoDB, model,
embedding, and service-secret configuration keys from `app\config.py`.
Keep real credentials in that local file and do not commit it. The default
vector index name is `vector_index`; override it with `VECTOR_INDEX` only if
your Atlas index uses a different name. The weak-evidence cutoff defaults to
`0.84` and can be overridden with `WEAK_EVIDENCE_THRESHOLD`.

For the Express app to call this service, set `AI_SERVICE_URL=http://127.0.0.1:8000`
and `AI_SERVICE_SECRET` in `server\.env`. Set the same secret in `ai-service\.env`.
The browser calls Express; only Express sends the service secret to this API.

Start the service:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

## Run the full app

Start each command in its own PowerShell window from the repository root. Set up
the local `.env` files first; do not put real credentials into these commands.

```powershell
# Window 1: Python API
Set-Location .\ai-service
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

```powershell
# Window 2: Express API
Set-Location .\server
npm install
npm run dev
```

```powershell
# Window 3: React client
Set-Location .\client
npm install
npm run dev
```

The endpoint is `POST http://127.0.0.1:8000/ask`. Send JSON with a `question`
field and set the `X-Service-Secret` header to the locally configured service
secret. The endpoint returns an `answer` and `sources`; each source has a PDF
`title` and `page` number.

To try it from PowerShell without putting the secret in shell history:

```powershell
$ServiceSecret = Read-Host "Enter the local service secret"
$Body = @{ question = "What physical activity guidance is available?" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/ask" `
  -Headers @{ "X-Service-Secret" = $ServiceSecret } `
  -ContentType "application/json" -Body $Body
Remove-Variable ServiceSecret
```

## Tests

With the virtual environment active:

```powershell
python -m pytest -q
```

These tests mock retrieval and answer generation. They do not connect to Atlas
or call an external model.

## Atlas diagnostics and cleanup preview

Run the exact comparison and cleanup preview from the `ai-service` directory:

```powershell
python scripts/cleanup_duplicates.py
```

The script runs the local loader, chunker, and filters to build expected IDs,
then reports expected, present, stale, and missing counts per source. It uses no
embedding calls. It defaults to dry-run mode and only considers Atlas IDs absent
from the expected list stale. It aborts if the expected list is empty or if a
source would be emptied. `--apply` deletes only the exact stale Atlas document
IDs. Review the report and samples before using `--apply`.

## Ingestion

From `ai-service`, ingest with:

```powershell
python -m app.ingest
```

Each chunk has a deterministic ID. Ingestion uses a unique Atlas index and
set-on-insert upserts, so an identical rerun does not create duplicate IDs or
replace existing embeddings.
