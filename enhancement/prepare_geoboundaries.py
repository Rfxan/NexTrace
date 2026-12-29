"""Retrieve and audit gbOpen IND ADM1 without changing either commercial database.

Candidates stay outside the frontend. Publication requires a checksum-bound review
covering the source licence and official external AND administrative boundaries.
No repair, clipping, union, simplification or disputed-boundary patch is published.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import subprocess
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
API = 'https://www.geoboundaries.org/api/current/gbOpen/IND/ADM1/'
LICENSE = 'https://creativecommons.org/licenses/by/2.5/in/'
ALIASES = {
    'andaman & nicobar': 'Andaman And Nicobar Islands',
    'jammu & kashmir': 'Jammu And Kashmir',
    'orissa': 'Odisha', 'nct of delhi': 'Delhi', 'pondicherry': 'Puducherry',
    'dadra and nagar haveli and daman and diu': 'The Dadra And Nagar Haveli And Daman And Diu',
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=True) + '\n', encoding='utf8')


def download(url, path):
    if not url.startswith('https://www.geoboundaries.org/'):
        raise ValueError('Only official geoBoundaries HTTPS downloads are accepted')
    try:
        with urlopen(url, timeout=60) as response:
            path.write_bytes(response.read(100_000_001))
    except OSError:
        # Windows curl uses the system trust store. Never disable TLS verification.
        subprocess.run(['curl.exe', '--fail', '--location', '--max-time', '120',
                        '--proto', '=https', '--output', str(path), url], check=True)
    if path.stat().st_size > 100_000_000:
        raise ValueError('Boundary exceeds the preparation size budget')


def state_key(name):
    value = ' '.join(name.casefold().split())
    return ALIASES.get(value, name).casefold()


def validate(data, metadata):
    from shapely.geometry import shape
    from shapely.validation import explain_validity
    if data.get('type') != 'FeatureCollection':
        raise ValueError('Expected FeatureCollection')
    states = json.loads((ROOT / 'data/geography/states-ut.json').read_text())['states']
    by_name = {state_key(x['name']): x for x in states}
    rows, normalized, names, ids = [], [], set(), set()
    for feature in data['features']:
        properties, geometry = feature['properties'], feature['geometry']
        if properties.get('shapeGroup')!='IND' or properties.get('shapeType')!='ADM1':
            raise ValueError('Feature does not belong to India ADM1')
        name, identifier = properties['shapeName'], properties['shapeID']
        if name in names or identifier in ids:
            raise ValueError('Duplicate administrative name or source ID')
        names.add(name); ids.add(identifier)
        if geometry['type'] not in ('Polygon', 'MultiPolygon'):
            raise ValueError('Only Polygon and MultiPolygon are supported')
        polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
        vertices = 0
        for polygon in polygons:
            for ring in polygon:
                if len(ring) < 4 or ring[0] != ring[-1]:
                    raise ValueError('Ring is not closed')
                for point in ring:
                    if len(point) != 2 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in point):
                        raise ValueError('Invalid coordinate')
                    if not (66 <= point[0] <= 100 and 5 <= point[1] <= 39):
                        raise ValueError('Coordinate outside India review extent; check axis order')
                    vertices += 1
        geom = shape(geometry)
        if not geom.is_valid or geom.is_empty:
            raise ValueError(name + ': ' + explain_validity(geom))
        state = by_name.get(state_key(name))
        row = {'source_name': name, 'shape_id': identifier, 'shape_iso': properties.get('shapeISO'),
               'state_id': 'IN-STATE-LGD-' + state['lgd_state_code'] if state else None,
               'name': state['name'] if state else name, 'bounds': list(geom.bounds),
               'parts': len(polygons), 'holes': sum(len(p) - 1 for p in polygons), 'vertices': vertices}
        rows.append(row)
        normalized.append({**feature, 'id': row['state_id'] or identifier,
                           'properties': {**properties, 'state_id': row['state_id'], 'name': row['name']}})
    actual = len(rows)
    if actual != int(metadata['admUnitCount']):
        raise ValueError('Feature count differs from metadata')
    matched = {x['state_id'] for x in rows if x['state_id']}
    missing = [s['name'] for s in states if 'IN-STATE-LGD-' + s['lgd_state_code'] not in matched]
    database_names = {}
    for filename in ('nextrace.sqlite', 'nextrace_demo.sqlite'):
        path = ROOT / 'data' / filename
        with sqlite3.connect(path.as_uri() + '?mode=ro', uri=True) as db:
            values = [r[0] for r in db.execute('SELECT DISTINCT state FROM locations WHERE state IS NOT NULL ORDER BY state')]
        database_names[filename] = [{'original': v, 'normalized': by_name.get(state_key(v), {}).get('name'),
                                    'matched': state_key(v) in by_name} for v in values]
    return {'features': actual, 'valid_geometry': True, 'units': rows, 'missing_lgd_units': missing,
            'unmatched_features': [r['source_name'] for r in rows if not r['state_id']],
            'database_state_names': database_names, 'name_aliases': ALIASES,
            'vintage_warning': 'Metadata represents 2011 but includes Telangana, Ladakh and the 2020 merged UT; do not describe as a consistent 2011 or verified current boundary snapshot.',
            'source_iso_warning': 'Mizoram is supplied as IN-MA; stable application joins use explicit LGD name mapping, not unverified shapeISO.'}, {'type': 'FeatureCollection', 'features': normalized}


def prepare(args):
    folder = args.output.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    metadata_path = folder / 'metadata.json'
    if not args.offline:
        download(API, metadata_path)
    metadata = json.loads(metadata_path.read_text(encoding='utf-8-sig'))
    if (metadata['boundaryISO'], metadata['boundaryType']) != ('IND', 'ADM1'):
        raise ValueError('Unexpected country or administrative level')
    field = 'gjDownloadURL' if args.full else 'simplifiedGeometryGeoJSON'
    path = folder / ('india-adm1-full.geojson' if args.full else 'india-adm1-simplified.geojson')
    if not args.offline:
        download(metadata[field], path)
    raw = json.loads(path.read_text())
    validation, normalized = validate(raw, metadata)
    candidate = folder / 'candidate.geojson'
    write(candidate, normalized)
    review = json.loads(args.review.read_text()) if args.review else {}
    approved = all(review.get(k) is True for k in ('licence_redistribution_verified', 'official_external_boundary_compatible', 'official_administrative_boundaries_compatible'))
    full_path = folder / 'india-adm1-full.geojson'
    if args.full:
        topology_preserved = True
    elif full_path.is_file():
        full_validation, _ = validate(json.loads(full_path.read_text()), metadata)
        topology_preserved = all((a['parts'], a['holes']) == (b['parts'], b['holes']) for a,b in zip(validation['units'],full_validation['units']))
    else:
        topology_preserved = False
    validation['parts_and_holes_preserved_against_full_download'] = topology_preserved
    approved = approved and review.get('source_sha256') == digest(path) and review.get('metadata_sha256') == digest(metadata_path) and bool(review.get('evidence_urls')) and not validation['missing_lgd_units'] and not validation['unmatched_features'] and topology_preserved
    manifest = {'approved': approved, 'boundary_id': metadata['boundaryID'], 'metadata_api': API,
                'retrieved_at': datetime.now(timezone.utc).isoformat(), 'download_url': metadata[field],
                'represented_year': metadata['boundaryYearRepresented'], 'build_date': metadata['buildDate'],
                'source_sha256': digest(path), 'metadata_sha256': digest(metadata_path), 'asset_sha256': digest(candidate),
                'licence': metadata['boundaryLicense'], 'licence_url': LICENSE,
                'attribution': 'India State Boundaries: Data{Meet} Community Maps Project / geoBoundaries gbOpen. Upstream source: Election Commission of India polling-station data.',
                'geometry_changes': 'Property normalization and JSON encoding only; no coordinate changes, repair, clipping or simplification.',
                'review': review, 'validation': validation,
                'reason': 'Approved checksum-bound source/boundary review.' if approved else 'Boundary review incomplete or incompatible. Candidate is quarantined; city references remain available.'}
    write(folder / 'validation.json', manifest)
    if args.publish:
        if not approved:
            raise ValueError('Publication refused: licence and official external/administrative boundary review must pass for the exact source checksum')
        public = ROOT / 'frontend/public/geography'
        public.mkdir(parents=True, exist_ok=True)
        (public / 'india-adm1.geojson').write_text(json.dumps(normalized, separators=(',', ':')), encoding='utf8')
        manifest['asset_sha256'] = digest(public / 'india-adm1.geojson')
        write(public / 'india-adm1.manifest.json', manifest)
        write(public / 'india-adm1.source.json', metadata)
        write(public / 'india-adm1.names.json', validation['units'])
        (public / 'LICENSE.txt').write_text(manifest['attribution'] + '\nCC BY 2.5 India: ' + LICENSE + '\nNo endorsement or surveyed precision asserted.\n' + manifest['geometry_changes'] + '\n', encoding='utf8')
    print(json.dumps({k: manifest[k] for k in ('approved', 'boundary_id', 'source_sha256', 'reason')}, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'data/geography/geoboundaries-review')
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--review', type=Path)
    parser.add_argument('--publish', action='store_true')
    prepare(parser.parse_args())
