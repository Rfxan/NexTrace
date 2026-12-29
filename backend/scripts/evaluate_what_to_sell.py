"""CLI to run a read-only, leakage-safe historical evaluation of What to sell.

Example:
    python backend/scripts/evaluate_what_to_sell.py --db data/nextrace_showcase.sqlite --window-days 90
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from nextrace.evaluation import evaluate_what_to_sell, format_markdown_report, with_hit_rates


def main() -> int:
    parser = argparse.ArgumentParser(description='Read-only historical evaluation of NexTrace What to sell.')
    parser.add_argument('--db', default=str(ROOT / 'data' / 'nextrace_showcase.sqlite'), help='Path to SQLite database (opened read-only).')
    parser.add_argument('--cutoff', default=None, help='UTC ISO-8601 cutoff timestamp (default: final window_days before max order date).')
    parser.add_argument('--window-days', type=int, default=90, help='Future outcome window length in days (default: 90).')
    parser.add_argument('--supplier-id', type=int, default=None, help='Optional supplier company ID.')
    parser.add_argument('--top-k', type=int, default=3, help='Number of top recommendations evaluated (default: 3).')
    parser.add_argument('--json-out', default=str(ROOT / 'data' / 'evaluation' / 'what_to_sell_eval.json'), help='Output path for JSON report.')
    parser.add_argument('--md-out', default=str(ROOT / 'data' / 'evaluation' / 'what_to_sell_eval.md'), help='Output path for readable Markdown report.')
    args = parser.parse_args()
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')  # the Windows console may not know every sign in the report

    options = dict(db_path=args.db, cutoff=args.cutoff, window_days=args.window_days, supplier_id=args.supplier_id, top_k=args.top_k)
    result = with_hit_rates(evaluate_what_to_sell(**options), **options)
    json_path = Path(args.json_out)
    md_path = Path(args.md_out)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(result, indent=2), encoding='utf-8')
    md_report = format_markdown_report(result)
    md_path.write_text(md_report, encoding='utf-8')
    print(md_report)
    print(f'Saved JSON: {json_path}')
    print(f'Saved Markdown: {md_path}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
