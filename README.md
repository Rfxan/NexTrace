# NexTrace

**Industrial Opportunity Intelligence**

NexTrace brings company records, purchases, business signals, and source evidence into a single workspace. Explore accounts, inspect their relationships and history, and review product opportunities with the evidence behind each result.

The repository includes a React web app, a FastAPI backend, a Python intelligence layer, and populated SQLite databases for local exploration. Demo records are explicitly labelled synthetic. Public company collection uses a separate live database.

## Start in one command

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
python start.py
```

The first time, this installs what it needs into this folder, builds the sample workspace and website, and opens the browser. It took about a minute on our laptop; later starts take a few seconds. It needs Python 3.12 or newer, Node.js 24 and, the first time only, the internet. On Windows you can double-click `NexTrace.cmd` instead.

| Command | What it does |
| --- | --- |
| `python start.py --reset` | Rebuild the sample data, ending today |
| `python start.py --phone` | Let phones on the same Wi-Fi sign in (not encrypted, so sample data only) |
| `python start.py new data/mine.sqlite --supplier "My Company" --catalogue products.csv` | Start an empty workspace for a real supplier |
| `python start.py --data data/mine.sqlite` | Open that workspace |
| `python start.py person "Asha" --role manager --data data/mine.sqlite` | Add a person, or change a password |
| `python start.py import orders.csv --data data/mine.sqlite` | Import an order file |
| `python start.py inbox <folder> --data data/mine.sqlite` | Import every new order file (CSV or Excel) in a folder; run it on a schedule |
| `python start.py undo --data data/mine.sqlite` | Take out the last file imported, if nothing has changed since |
| `python start.py products products.csv --data data/mine.sqlite` | Add products or update prices |
| `python start.py backup <folder> --data data/mine.sqlite` | Save a copy of the workspace and team accounts, and delete copies older than 14 days; run it daily |
| `python start.py tidy --data data/mine.sqlite` | Delete personal data past its keep-until date; run it daily |

The sales pages are **Today, Customers, Lead Discovery, Visits, Review and Data**. See the [demo script](docs/DEMO.md) and the [matching results](docs/MATCHING_RESULTS.md), including what it gets wrong. Website visits and public records are added under **Data → Add records**.

A web store or accounting system can also send records by itself. Make a key under **Data → Add records → Connect a system**, then send orders as JSON or CSV to `/api/connect/orders` (or `/products`, `/visits`, `/records`) with the header `Authorization: Bearer <key>`. The key can add records and nothing else: it cannot read anything or change a price. Bad rows are reported back by number, sending an order twice adds it once, and the page shows when each system was last heard from. Use HTTPS when the system is on another computer.

To time a larger made-up workspace, run `python -m benchmark.scale`.

Browser tests run from `frontend/`, each on a throwaway copy of the data: `npm run test:sales` (daily work), `npm run test:phones` (iPhone and Android engines; run `npx playwright install webkit` once first) and `npm run test:tools` (Advanced tools).

A `Dockerfile` for a private server is included; the commands are at the top of the file. The image was built from this `Dockerfile` with Buildah, which builds the same images as Docker, and the app inside it set up, signed in and imported orders. That build ran without root, so the one command that hands the workspace folder to the app's own user was skipped. Docker itself was not installed on the computer this was made on, so check that step on your first `docker build`. Add people first with `start.py person`, and put HTTPS in front of it. On a server, the Territory map shows cities without the India outline, because that file is licensed for local use only.

## Explore the analysis tools

| Workspace | What you can do |
| --- | --- |
| Accounts | Search companies and review profiles, purchases, activity, signals, opportunities, and evidence. |
| Account Constellation | Explore company relationships through an interactive knowledge graph with scoped evidence inspection. |
| Trajectory Intelligence | Review recorded timelines, signal changes, and stored opportunity revisions at a selected reference time. |
| Territory Atlas | Explore accounts and opportunities by geography. |
| Lead Discovery (sales) | Rank everyday prospects, inspect weighted evidence and compare up to three companies at `/prospects`. |
| Lead analysis (Advanced tools) | Investigate supplier catalogue relationships and retained evaluations at `/leads`. |
| Next-Need Intelligence | Review product opportunities informed by account context and retained evaluations. |
| Opportunity Pathfinder | Define a supplier objective, run an evaluation, and inspect ranked results and supporting evidence. |
| Public collection | Preview an official company website and import reviewed facts into a live workspace. |

## Run locally

Use **Python 3.12**, **Node.js 24**, and npm. The commands below use PowerShell and run from the repository root unless stated otherwise.

### 1. Install dependencies

```powershell
git clone https://github.com/Rfxan/NexTrace.git
cd NexTrace

python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd ci --prefix frontend
```

The backend requirements also install the root Python dependencies. Virtual environment activation is optional when using the executable paths shown here.

### 2. Start the API

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The API opens the included `data/nextrace.sqlite` database by default. No seeding or migration is needed to explore the included dataset.

### 3. Start the frontend

In a second terminal, from the repository root:

```powershell
cd frontend
npm.cmd run dev
```

- App: <http://localhost:5173>
- Interactive API docs: <http://127.0.0.1:8000/docs>
- Health check: <http://127.0.0.1:8000/api/health>

Stop either server with `Ctrl+C` in its terminal. On macOS or Linux, use `.venv/bin/python` in place of `.venv\Scripts\python.exe` and `npm` in place of `npm.cmd`.

## Run the local hackathon demo

Keep the live workspace on port 5173. The demo uses a separate copy of the
110-company synthetic dataset. From the repository root, run
`.\.venv\Scripts\python.exe enhancement/prepare_pin_demo.py` once. It assigns
illustrative PINs to demo locations using city examples from the smaller
synthetic fixture. These are not verified premises. The script refuses to
overwrite an existing demo copy.

Start the demo API in a separate PowerShell terminal from the repository root.
The map shows a public domain outline of India by default. The more detailed
option below requires the local Survey of India display
asset described in the [geography guide](docs/GEOGRAPHIC_INTEGRATION.md).
That asset stays outside Git and is for the local educational demo only.

```powershell
$env:NEXTRACE_DATABASE_PATH='data/nextrace_pin_demo.sqlite'
$env:NEXTRACE_LOCAL_MAP='1'
$env:NEXTRACE_REFERENCE_TIME='2026-11-28T00:00:00Z'
$env:CORS_ORIGINS='http://127.0.0.1:5174'
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8002
```

In another terminal from the repository root, start the demo frontend.

```powershell
$env:VITE_API_BASE_URL='http://127.0.0.1:8002/api'
$env:VITE_WORKSPACE_DATA_MODE='demo'
cd frontend
node scripts/preview-enhanced.mjs
```

Open [Territory Intelligence](http://127.0.0.1:5174/territory), enter
`560001`, and select **Apply PIN**. The filter matches exact stored Indian
location PINs. **Clear PIN** keeps the other filters in place.

## Configuration

Defaults support the local demo without environment files. To customize them, copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`. Restart the affected server after changing configuration.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXTRACE_DATABASE_PATH` | `data/nextrace.sqlite` | Database used by the API. Relative paths resolve from the repository root. |
| `NEXTRACE_LIVE_DATABASE_PATH` | `data/nextrace-live.sqlite` | Separate database used for reviewed public imports. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Frontend origins allowed by the API. |
| `NEXTRACE_REFERENCE_TIME` | Unset | Optional timezone-aware ISO 8601 reference time; otherwise the API uses current UTC. |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000/api` | API URL used by the frontend, including `/api`. |
| `VITE_WORKSPACE_DATA_MODE` | `auto` | Controls workspace provenance labelling. |

For reproducible exploration of historical demo data, set an explicit reference time, such as `2026-11-26T00:00:00+00:00`. A reference time filters events using current stored identities and lifecycle information; it does not reconstruct every historical database state.

### Collect public company data

Initialize a separate empty database:

```powershell
.\.venv\Scripts\python.exe -m nextrace init --db data/nextrace-live.sqlite
```

Set both database paths in `backend/.env`, then restart the API:

```dotenv
NEXTRACE_DATABASE_PATH=data/nextrace-live.sqlite
NEXTRACE_LIVE_DATABASE_PATH=data/nextrace-live.sqlite
```

Open `/collect`, enter an official HTTPS company website, preview the extracted facts, and review them before importing. Basic metadata extraction requires no model API key. Optional Claude extraction uses server-side `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` settings.

Imported website claims retain source evidence and are labelled unverified. Website collection is a local operator workflow without scheduling, and there are no CRM integrations. See the [live collection guide](docs/LIVE_DATA.md) for setup, extraction limits, and data handling.

## Architecture

```text
frontend/       React, TypeScript, Vite, Tailwind CSS, React Flow, Recharts
backend/        FastAPI routes, schemas, services, and integration tests
nextrace/       SQLAlchemy models, CLI, identity, graph, and intelligence logic
data/           SQLite databases, synthetic input, and geographic assets
enhancement/    Dataset and geographic preparation utilities
docs/           API contracts, data-source notes, and integration guides
```

SQLite stores company records, transactions, observations, relationships, and evidence. SQLAlchemy provides data access, while NetworkX supports graph analysis. The account intelligence APIs use read-only database connections. Explicit workflows, including reviewed collection and Pathfinder evaluation, handle their own writes.

Opportunity scores are engineering ranking measures, not calibrated probabilities. Stored prospective results should be reviewed alongside their evidence, freshness, and reference time.

## Development checks

Run backend tests from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -c backend/pytest.ini backend/tests -q
```

Run frontend checks from `frontend/`:

```powershell
npm.cmd run build
npm.cmd run lint
```

Check every sales workflow in a browser, on a throwaway copy of the sample data (run `python start.py` once first):

```powershell
npm.cmd run test:sales
```

With both servers running, check the frontend API integration:

```powershell
npm.cmd run test:api
```

Browser test setup and additional checks are documented in the [frontend guide](frontend/README.md). Backend fixtures use temporary database copies to protect the included data.

## Python CLI

The intelligence layer is also accessible without the web app:

```powershell
.\.venv\Scripts\python.exe -m nextrace --help
.\.venv\Scripts\python.exe -m nextrace search --query RoboTech
.\.venv\Scripts\python.exe -m nextrace brief --company-id 1
.\.venv\Scripts\python.exe -m nextrace territory --pin 560001
.\.venv\Scripts\python.exe -m nextrace timeline --company-id 1
```

The CLI uses its own demo reference-time default. Pass `--as-of` to choose another cutoff and `--db` to select a database. See the [Pathfinder guide](PATHFINDER_GUIDE.txt) for evaluation requests and sales-route commands.

## Documentation

- [Backend setup and configuration](backend/README.md)
- [Frontend workspace and browser checks](frontend/README.md)
- [Account Intelligence API](docs/ACCOUNT_INTELLIGENCE_API.md)
- [Knowledge Graph API](docs/KNOWLEDGE_GRAPH_API.md)
- [Trajectory Intelligence API](docs/TRAJECTORY_INTELLIGENCE_API.md)
- [Territory Intelligence API](docs/TERRITORY_INTELLIGENCE_API.md)
- [Daily Lead Discovery scoring](docs/LEAD_DISCOVERY_SCORING.md) and [90-second demo](docs/LEAD_DISCOVERY_DEMO_GUIDE.md)
- [Advanced Lead analysis API](docs/LEAD_DISCOVERY_API.md)
- [Next-Need Intelligence API](docs/NEXT_NEED_INTELLIGENCE_API.md)
- [Opportunity Pathfinder API](docs/OPPORTUNITY_PATHFINDER_API.md)
- [Geographic data sources](docs/GEOGRAPHIC_DATA_SOURCES.md)
- [Data dictionary](data_dictionary.txt) and [database schema](schema.sql)
