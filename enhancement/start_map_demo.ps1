# Local educational/noncommercial display only. SOI geometry remains gitignored.
# Run from any working directory; leave the existing frontend on port 5173.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$mapPath = Join-Path $projectRoot 'data/geography/restricted-soi/local-display/india-outline-display.geojson'
if (-not (Test-Path -LiteralPath $mapPath)) {
    throw 'The local SOI display asset is missing. See docs/GEOGRAPHIC_INTEGRATION.md; do not substitute unreviewed geometry.'
}
if (Get-NetTCPConnection -State Listen -LocalPort 8000 -ErrorAction SilentlyContinue) {
    throw 'Port 8000 is occupied. Stop the existing backend in its terminal, then rerun this script.'
}
$env:NEXTRACE_DATABASE_PATH = (Resolve-Path -LiteralPath 'data/nextrace.sqlite').Path
$env:NEXTRACE_REFERENCE_TIME = '2026-11-26T00:00:00+00:00'
$env:NEXTRACE_LOCAL_MAP = '1'
$env:CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173'
& '.\.venv\Scripts\python.exe' -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
exit $LASTEXITCODE
