# India map restored locally — 4 December 2026

The running website at http://localhost:5173 now visibly renders the existing official Survey of India outline. This was confirmed in actual browser screenshots in all five geographic workspaces. The original 28-company dataset remains active.

The immediate blocker was **configuration**: `NEXTRACE_LOCAL_MAP` was disabled. The 1,526,545-byte local display GeoJSON existed, and the frontend's `/api/territories/map` request was correct. Enabling the opt-in and restarting the same-dataset backend returns `available=true`, HTTP 200 and GeoJSON. No map data was copied into the frontend bundle.

The earlier geoBoundaries review contains measured geometry differences, not just an unfinished checklist, although its sampled outline comparison is not complete official ADM1 certification. Simplified geometry also loses 93 disconnected parts relative to the full download. That separate candidate remains withheld; none of it is needed for the restored official outline.

## Restart

The backend is currently running with the map enabled. Leave it running for the recording. To restart later, stop the backend in its terminal and run this from the repository root:

```powershell
& .\enhancement\start_map_demo.ps1
```

The launcher sets these **process-local** variables and runs the backend on port 8000:

```powershell
$env:NEXTRACE_DATABASE_PATH = (Resolve-Path .\data\nextrace.sqlite).Path
$env:NEXTRACE_REFERENCE_TIME = '2026-11-26T00:00:00+00:00'
$env:NEXTRACE_LOCAL_MAP = '1'
$env:CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

The existing frontend on 5173 needs no restart. If it has stopped, run this in another terminal from the repository root:

```powershell
Set-Location frontend
$env:VITE_API_BASE_URL = 'http://127.0.0.1:8000/api'
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open [the verified Bengaluru state](http://localhost:5173/territory?supplier_id=677&as_of=2026-11-26T00%3A00%3A00Z&state_id=IN-STATE-LGD-29&city_id=IN-CITY-Q1355). Use **Fit India** to show the entire country in compact maps that initially fit the relevant cities.

## Actual verification

- Official outline visible in Territory, Account Geography, Constellation, Trajectory and live Pathfinder results; missing-outline warning absent.
- Supplier 677, reference 2026-11-26: Karnataka and Bengaluru each show 5 accounts; Bengaluru has 36 events and INR 1,33,650 completed value. State/city dropdowns and URL remain synchronized.
- Constellation displays 134 existing geographic relationship line instances. Trajectory order filter retains 3 records.
- Live warehouse-automation evaluation returns Bayline 73.78 and Coromandel 69.91, confidence 0.7629; one evaluation POST. No engine changes.
- Zoom, pointer pan over the national land area, reset, light and dark themes checked. Source attribution remains visible.
- Shared EPSG:4326 longitude/latitude projection is used for the outline, city markers and line endpoints. Existing preparation validation preserves all 1,044 polygon parts and 7 holes and covers all 19 curated city points. No arbitrary background image or invented state geometry was used.
- Production build passed; changed-component ESLint passed; 6 focused backend tests passed. No new broad enhancement was undertaken.
- Both database SHA-256 values remain unchanged from the previous preservation report. Official source/display geometry is unchanged; display SHA-256 is `51e94b13445701c13538c4755e17f6dbf84a5ea1dd89b11b2185bb15a5246a42`.

Actual screenshots and browser checks are local and gitignored in `docs/map-recording-local/`: national, Karnataka, Bengaluru, dark mode, account, supplier constellation, trajectory and Pathfinder. They contain restricted official geometry and must not be added to Git automatically.

## Official sources and remaining rights limit

The [official outline page](https://surveyofindia.gov.in/pages/outline-maps-of-india) links international-boundary vectors and state-boundary/name PDFs. Both state PDF links returned HTTP 500 during this check. The [political-map page](https://surveyofindia.gov.in/pages/political-map-of-india) lists the English 13th edition/2026, but free download does not establish additional reuse permission. State boundaries are therefore **not included** in this quick fix; regional dropdowns, statistics and city markers work.

The [specific vector notice](https://surveyofindia.gov.in/documents/ibd-vectorformat.pdf) permits specified individual/internal/educational/research/website purposes and excludes commercial use. This supports the local noncommercial educational demonstration. It does **not explicitly clear publication of a hackathon video**. The [general copyright policy](https://surveyofindia.gov.in/pages/copyright-policy) requires written permission for reproduction in any media. Public video publication and public GitHub redistribution are therefore not claimed cleared. The quickest route to those rights is written SoI authorization specifically covering the recorded demonstration and, separately, any geometry redistribution. No request was sent on the user's behalf.

Only the local-display configuration and a small shared-renderer correction were needed: the national base now uses theme-aware fill instead of the ADM1 unavailable-data hatch, allows drag-to-pan over land, and correctly describes state summaries without claiming state polygons. Neither `.env` nor scoring engines nor databases were edited. Nothing was staged, committed or pushed.
