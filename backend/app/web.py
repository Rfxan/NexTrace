"""Serve the built website from the API process, so one service runs the whole product."""
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse


def mount_website(application: FastAPI, folder: Path):
    root = folder.resolve()
    if not (root / 'index.html').is_file():
        raise FileNotFoundError('NEXTRACE_WEB_DIR must contain a built website (index.html)')

    @application.get('/{path:path}', include_in_schema=False)
    def website(path: str):
        if path == 'api' or path.startswith('api/'):
            raise HTTPException(404, 'Not Found')
        file = (root / path).resolve()
        if path and file.is_file() and file.is_relative_to(root):
            # Built asset names contain a content hash, so they can be cached for good.
            return FileResponse(file, headers={'Cache-Control': 'public, max-age=31536000, immutable'} if path.startswith('assets/') else None)
        if path.startswith('assets/'):
            raise HTTPException(404, 'Not Found')
        return FileResponse(root / 'index.html', headers={'Cache-Control': 'no-cache'})
