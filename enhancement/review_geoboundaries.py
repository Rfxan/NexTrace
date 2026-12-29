"""Reproducible local comparison audit; outputs statistics, never official geometry.

The official outline is already a restricted local reference. This script neither
downloads nor redistributes it. Sampling is a diagnostic, not certification of
external or administrative boundary compatibility.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Point, shape
from shapely.ops import unary_union

ROOT=Path(__file__).resolve().parents[1]


def run():
    folder=ROOT/'data/geography/geoboundaries-review'
    simplified=json.loads((folder/'india-adm1-simplified.geojson').read_text())
    full=json.loads((folder/'india-adm1-full.geojson').read_text())
    official_path=ROOT/'data/geography/restricted-soi/local-display/india-outline-display.geojson'
    official=json.loads(official_path.read_text())
    # Comparison only: bounded diagnostic meshes. These are never exported.
    g=unary_union([shape(f['geometry']).simplify(.03,preserve_topology=True) for f in simplified['features']])
    s=unary_union([shape(f['geometry']).simplify(.03,preserve_topology=True) for f in official['features']])
    gs,ss=shapely.get_coordinates(g)[::3],shapely.get_coordinates(s)[::3]
    gd,sd=shapely.distance(shapely.points(gs),s),shapely.distance(shapely.points(ss),g)
    point=ss[np.argmax(sd)]
    full_distance=min(shape(f['geometry']).distance(Point(point)) for f in full['features'])
    parts=lambda f:len(f['geometry']['coordinates']) if f['geometry']['type']=='MultiPolygon' else 1
    by_name={f['properties']['shapeName']:f for f in full['features']}
    losses=[{'name':f['properties']['shapeName'],'simplified_parts':parts(f),'full_parts':parts(by_name[f['properties']['shapeName']])} for f in simplified['features'] if parts(f)!=parts(by_name[f['properties']['shapeName']])]
    report={'reviewed_at':datetime.now(timezone.utc).isoformat(),'approved_for_distribution':False,
        'metadata':json.loads((folder/'metadata.json').read_text(encoding='utf-8-sig')),
        'files':{name:{'bytes':(folder/name).stat().st_size,'sha256':hashlib.sha256((folder/name).read_bytes()).hexdigest()} for name in ('metadata.json','india-adm1-simplified.geojson','india-adm1-full.geojson')},
        'geometry':{'simplified_features':len(simplified['features']),'full_features':len(full['features']),
                    'all_full_features_valid':all(shape(f['geometry']).is_valid for f in full['features']),
                    'simplified_parts':sum(parts(f) for f in simplified['features']),'full_parts':sum(parts(f) for f in full['features']),'part_losses':losses},
        'official_comparison':{'source':'Preserved local Survey of India outline; no geometry reproduced in this report',
            'source_sha256':hashlib.sha256(official_path.read_bytes()).hexdigest(),
            'diagnostic_method':'Topology-preserving 0.03-degree temporary comparison meshes; every third vertex sampled, distance to opposing polygon area. Angular distances are not metre accuracy or a complete Hausdorff bound.',
            'gb_sample_outside_official_degrees':float(max(gd)),
            'official_sample_outside_gb_degrees':float(max(sd)),
            'same_official_point_distance_to_unsimplified_full_gb_degrees':full_distance,
            'official_adm1_comparison':'Not established: official ABDB administrative geometry redistribution conditions unresolved. No invented internal-boundary corrections.'},
        'blockers':['Simplified download removes 93 disconnected polygon parts, including island parts; not suitable for the requested preservation requirement.',
                    'Full-resolution data does not resolve the sampled Andaman-region discrepancy against the preserved official reference. The source of this discrepancy requires investigation; no assertion is made that either representation was repaired.',
                    'Represented year 2011 conflicts with features for post-2011 Telangana, Ladakh and the merged 2020 UT; upstream pre-delimitation/shift warnings remain relevant.',
                    'Official current ADM1 compatibility has not been established. No compatible openly redistributable official replacement has been verified.'],
        'licensing':{'original_licence':'CC BY 2.5 India','source_page':'https://projects.datameet.org/maps/states/','licence_url':'https://creativecommons.org/licenses/by/2.5/in/',
            'assessment':'The published source licence permits attributed redistribution/adaptation. Retain creator credit, licence URL and modification notices. This does not establish boundary compatibility or remove source disclaimers.',
            'source_lineage':'Metadata names DataMeet India community. DataMeet describes scraping ECI polling-station data; ECI is upstream lineage, not a separate licence grant inspected here.',
            'official_standard':'https://surveyofindia.gov.in/documents/uploads/document-776-Final%20Approved%20Guidelines%20on%20Geospatial%20Data.pdf',
            'alternative_investigated':'https://surveyofindia.gov.in/pages/administrative-boundary-data-base-abdb-',
            'restricted_asset':'No original, derived official geometry or boundary screenshots copied into distributable assets.'}}
    output=ROOT/'docs/GEOGRAPHIC_BOUNDARY_REVIEW.json'
    output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps({'report':str(output),'approved':False,'part_losses':len(losses),'full_point_distance_degrees':full_distance}))


if __name__=='__main__':run()
