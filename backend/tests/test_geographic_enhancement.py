"""Read-only state aggregation and publication gate regression coverage."""
import hashlib
import json
from app import PROJECT_ROOT
from app.services import territory_service as service

PIN='2026-11-26T00:00:00Z'


def test_state_counts_are_deduplicated_and_pin_preserved(client,database_path):
    import sqlite3
    result=client.get('/api/territories/regions',params={'as_of':PIN,'supplier_id':'677','group_by':'state'})
    assert result.status_code==200
    state=next(r for r in result.json()['items'] if r['region']['name']=='Karnataka')
    with sqlite3.connect(database_path) as db:
        truth=db.execute("SELECT COUNT(DISTINCT company_id) FROM locations WHERE state='Karnataka'").fetchone()[0]
    assert state['metrics']['company_count']==truth==5
    assert state['metrics']['event_count']==36
    assert state['metrics']['completed_customers']==2
    assert result.json()['reference_mode']=='explicit'


def test_workspace_reuses_existing_contracts_and_does_not_add_city_counts(client):
    params={'as_of':PIN,'supplier_id':'677','page_size':10}
    response=client.get('/api/territories/workspace',params=params)
    assert response.status_code==200
    data=response.json()
    for name in ('overview','companies'):
        assert data[name]==client.get('/api/territories/'+name,params=params).json()
    assert data['states']==client.get('/api/territories/regions',params={**params,'group_by':'state'}).json()
    assert data['regions']==client.get('/api/territories/regions',params={**params,'group_by':'city'}).json()
    assert data['products']==client.get('/api/territories/products',params={**params,'page':1,'page_size':6}).json()


def test_known_empty_state_is_zero_and_arbitrary_state_remains_invalid(client):
    response=client.get('/api/territories/overview',params={'as_of':PIN,'state_id':'IN-STATE-LGD-11'})
    assert response.status_code==200 and response.json()['metrics']['company_count']==0
    assert client.get('/api/territories/overview',params={'state_id':'invented-state'}).status_code==422


def test_explicit_spelling_aliases_do_not_merge_historical_territories():
    assert service.state_name('Orissa')=='odisha'
    assert service.state_name('NCT of Delhi')=='delhi'
    assert service.state_name('Pondicherry')=='puducherry'
    assert service.state_name('Daman and Diu')!=service.state_name('The Dadra And Nagar Haveli And Daman And Diu')


def test_unreviewed_and_tampered_asset_never_becomes_public(tmp_path,monkeypatch):
    manifest=tmp_path/'manifest.json';asset=tmp_path/'map.geojson';asset.write_text('{}')
    monkeypatch.setattr(service,'OUTLINE',tmp_path/'none.geojson')
    monkeypatch.setattr(service,'PUBLIC_MAP',asset);monkeypatch.setattr(service,'PUBLIC_MANIFEST',manifest)
    monkeypatch.delenv('NEXTRACE_LOCAL_MAP',raising=False)
    manifest.write_text(json.dumps({'approved':False,'asset_sha256':hashlib.sha256(asset.read_bytes()).hexdigest()}))
    assert service.approved_map() is None and not service.map_asset().available
    manifest.write_text(json.dumps({'approved':True,'asset_sha256':'wrong'}))
    assert service.approved_map() is None


def test_only_safe_source_review_manifest_is_distributed():
    public=PROJECT_ROOT/'frontend/public/geography'
    manifest=json.loads((public/'india-adm1.manifest.json').read_text())
    if not manifest['approved']:
        assert not (public/'india-adm1.geojson').exists()


def test_public_outline_is_shown_only_while_unchanged(tmp_path,monkeypatch):
    monkeypatch.delenv('NEXTRACE_LOCAL_MAP',raising=False)
    assert 'Natural Earth' in service.map_asset().attribution and not service.map_asset().state_polygons
    changed=tmp_path/'map.geojson';changed.write_bytes(service.OUTLINE.read_bytes()+b' ')
    monkeypatch.setattr(service,'OUTLINE',changed)
    assert service.open_outline() is None and not service.map_asset().available


def test_public_outline_covers_the_whole_country():
    feature,=json.loads(service.OUTLINE.read_text(encoding='utf8'))['features']
    def inside(lon,lat):
        hits=0
        for polygon in feature['geometry']['coordinates']:
            for ring in polygon:
                assert ring[0]==ring[-1] and all(66<=x<=100 and 5<=y<=39 for x,y in ring)
                hits+=sum((y1>lat)!=(y2>lat) and lon<x1+(lat-y1)*(x2-x1)/(y2-y1) for (x1,y1),(x2,y2) in zip(ring,ring[1:]))
        return hits%2==1
    for place in [(77.21,28.61),(74.31,35.92),(75.63,35.30),(79.5,35.2),(91.87,27.60),(92.74,11.65),(77.55,8.10),(69.67,23.25)]:
        assert inside(*place),place  # Delhi, Gilgit, Skardu, Aksai Chin, Tawang, Port Blair, Kanyakumari, Bhuj
    for place in [(74.35,31.55),(85.3,27.7),(90.4,23.8),(79.86,6.93)]:
        assert not inside(*place),place  # Lahore, Kathmandu, Dhaka, Colombo
