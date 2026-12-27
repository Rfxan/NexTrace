"""Build an isolated demo copy using fictional postal assignments."""
from contextlib import closing
from pathlib import Path
import sqlite3

DATA = Path(__file__).resolve().parents[1] / "data"


def prepare():
    target = DATA / "nextrace_pin_demo.sqlite"
    if target.exists():
        raise FileExistsError(target)
    with closing(sqlite3.connect((DATA / "nextrace_demo.sqlite").as_uri() + "?mode=ro", uri=True)) as source, closing(sqlite3.connect(target)) as demo:
        source.backup(demo)
        if demo.execute("SELECT count(*) FROM companies WHERE verification_status != 'synthetic'").fetchone()[0]:
            raise ValueError("Expected a fully synthetic demo")
        # Reuse only unambiguous city/PIN examples from the smaller synthetic fixture.
        with closing(sqlite3.connect((DATA / "nextrace.sqlite").as_uri() + "?mode=ro", uri=True)) as examples:
            pins = examples.execute("""
                SELECT min(pin_code), city FROM locations
                WHERE country='India' AND pin_code IS NOT NULL
                GROUP BY city HAVING count(DISTINCT pin_code)=1
            """).fetchall()
        with demo:
            demo.executemany("""
                UPDATE locations SET pin_code=? WHERE city=? AND country='India'
                AND address_type='demo_city_marker' AND pin_code IS NULL
            """, pins)
        print(demo.execute("SELECT pin_code,count(*) FROM locations WHERE pin_code IS NOT NULL GROUP BY pin_code").fetchall())


if __name__ == "__main__":
    prepare()
