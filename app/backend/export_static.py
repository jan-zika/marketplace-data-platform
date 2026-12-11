"""
Export the static data the deployed site reads (app/frontend/public/cities.json and routes.json) from the local
SQL Server database, using the same functions that serve /api/cities and /api/routes.

Run from the repo root (needs LOCAL_DB_NAME in .env, like main.py), then check the files against the base tables:
    python app/backend/export_static.py
    python app/backend/check_exports.py
"""
from __future__ import annotations

import json
from pathlib import Path

from main import get_cities, get_routes

PUBLIC_DIR = Path(__file__).parent.parent / "frontend" / "public"


def write(name: str, rows: list) -> None:
    assert rows, f"{name}: the export returned no rows"
    path = PUBLIC_DIR / name
    # Same format as the files exported before: compact one-line JSON, ASCII escapes, no trailing newline.
    path.write_text(json.dumps(rows), encoding="utf-8", newline="")
    print(f"{path}: {len(rows):,} rows, {path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    write("cities.json", get_cities())
    write("routes.json", get_routes())
