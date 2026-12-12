# NexTrace

**Industrial Opportunity Intelligence**

NexTrace brings company records, purchases, business signals, and source evidence into a single workspace. Explore accounts, inspect their relationships and history, and review product opportunities with the evidence behind each result.

The repository includes a React web app, a FastAPI backend, a Python intelligence layer, and populated SQLite databases for local exploration. Demo records are explicitly labelled synthetic. Public company collection uses a separate live database.

## Explore the workspace

| Workspace | What you can do |
| --- | --- |
| Accounts | Search companies and review profiles, purchases, activity, signals, opportunities, and evidence. |
| Account Constellation | Explore company relationships through an interactive knowledge graph with scoped evidence inspection. |
| Trajectory Intelligence | Review recorded timelines, signal changes, and stored opportunity revisions at a selected reference time. |
| Territory Atlas | Explore accounts and opportunities by geography. |
| Lead Discovery | Review potential accounts and the reasons behind their ranking. |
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

Imported website claims retain source evidence and are labelled unverified. This is a local operator workflow; authentication, scheduled collection, and CRM integrations are not configured. See the [live collection guide](docs/LIVE_DATA.md) for setup, extraction limits, and data handling.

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
- [Lead Discovery API](docs/LEAD_DISCOVERY_API.md)
- [Next-Need Intelligence API](docs/NEXT_NEED_INTELLIGENCE_API.md)
- [Opportunity Pathfinder API](docs/OPPORTUNITY_PATHFINDER_API.md)
- [Geographic data sources](docs/GEOGRAPHIC_DATA_SOURCES.md)
- [Data dictionary](data_dictionary.txt) and [database schema](schema.sql)
