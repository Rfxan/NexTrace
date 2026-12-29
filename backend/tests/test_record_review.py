"""All decisions run on test_workspace's disposable sample copies."""
from contextlib import closing
import sqlite3
import pytest
from test_workspace import app, path, sample, reader, get, post, brief, W, APP


def pair(client, name, key='items'):
    i = next(x for x in get(client,'/review')[key] if name in x['record']['name'])
    return i['record']['id'], i['candidates'][0]['record']['id']


def preview(client, a, b):
    return get(client,'/identity/compare',left=a,right=b)


def save(client, v, action, status=200):
    a,b=v['records']
    return post(client,f"/review/{a['id']}",dict(action=action,peer=b['id'],token=v['token'],
                company_id=b['company_id'], reason='Checked source records'),status)


def totals(path):
    with closing(sqlite3.connect(path)) as db:
        return (db.execute("select count(*) from companies").fetchone()[0],
                *db.execute("select count(distinct id),sum(total_paise) from orders where status in ('paid','fulfilled') and currency='INR'").fetchone())


def test_compare_without_writes_and_block_conflict(app,path,reader):
    start=path.read_bytes()
    ids=pair(app,'Kaveri','kept_apart')
    v=preview(app,*ids)
    assert not {'move','join'}.intersection(v['actions']) and 'GSTIN' in v['block']
    assert path.read_bytes()==start
    save(app,v,'join',422)
    assert reader.post(W+f'/review/{ids[0]}',headers=APP,json=dict(action='join',peer=ids[1],token=v['token'],company_id=v['records'][1]['company_id'],reason='Test')).status_code==403
    assert app.get(W+'/identity/compare',params=dict(left=ids[0],right=ids[0])).status_code==422


@pytest.mark.parametrize('name,action',[('Rakesh','join'),('Nandi','move'),('Rakesh','separate')])
def test_real_decisions(app,path,name,action):
    ids=pair(app,name)
    v=preview(app,*ids)
    assert action in v['actions'], v['block']
    before=totals(path)
    result=save(app,v,action)
    after=totals(path)
    print(name,action,before,after,v['subject'],result['companies'])
    assert after[1:]==before[1:]
    assert result['action']==action and result['record_id']==ids[0]
    assert 'recommendations' in result and 'leads' in result
    if action!='separate':
        target=next(r for r in result['companies'] if r['id']==result['company_id'])
        assert target['orders']==v['combined']['orders']
        assert target['value_paise']==v['combined']['paise']
    else:
        assert 'join' not in preview(app,*ids)['actions']
    save(app,v,action,422)
    filtered = get(app, '/identity/history', action=action)['items']
    assert filtered and all(i['action']==action for i in filtered)
    assert any(i['reason']=='Checked source records' and i['manual'] and i['action']==action
               for i in get(app,'/identity/history')['items'])


def test_split_keeps_sales(app,path):
    page=brief(app,'Lakshmi Automation')
    a=next(r['id'] for r in page['records'] if r['pin_code']=='635109')
    b=next(r['id'] for r in page['records'] if r['id']!=a)
    v=preview(app,a,b)
    before=totals(path)
    result=save(app,v,'split')
    after=totals(path)
    print('Lakshmi split',before,after,v['subject'],result['companies'])
    assert before[1:]==after[1:] and before[0]+1==after[0]
    assert result['company_id']!=page['company']['id']
    assert not preview(app,a,b)['actions']
    save(app,v,'split',422)
    splits = get(app, '/identity/history', action='split')
    assert not splits['more'] and all(row['action']=='split' for row in splits['items'])
    assert any(row['original']==a for row in splits['items'])
    assert not get(app, '/identity/history', action='split', offset=30)['items']
    assert app.get(W+'/identity/history', params={'action':'invalid'}).status_code==422


def test_unlisted_candidate_and_rollback(app,path,monkeypatch):
    from app.services import workspace_changes
    item=get(app,'/products')['items'][0]['name']
    text='Order no,Date,Customer,Phone,Address,PIN,Product,Qty\n'+f'M-1,27-12-2026,Tejaswini Robotics,9811100001,4 Mill Road,641021,"{item}",1\nM-2,27-12-2026,Tejaswni Robotics Pvt Ltd,9811100002,90 Lake View,641021,"{item}",1'
    post(app,'/orders/import',{'text':text})
    a,b=pair(app,'Tejas')
    # Simulate a historically unscanned pair on the disposable fixture.
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('DELETE FROM identity_matches WHERE record_a=? AND record_b=?',sorted((a,b)))
    v=preview(app,a,b)
    assert not v['paired'] and 'join' in v['actions']
    assert len(post(app,'/identity/search',{'q':'9811100001'})['items'])==1
    before=totals(path)
    def fail(*args,**kwargs):
        raise ValueError('forced rollback')
    with monkeypatch.context() as mp:
        mp.setattr(workspace_changes,'refresh_opportunities',fail)
        save(app,v,'join',422)
    assert not preview(app,a,b)['paired'] and totals(path)==before
    assert get(app,'/last-import')['import']
    result=save(app,v,'join')
    after=totals(path)
    print('Manual join',before,after,result['companies'])
    assert before[1:]==after[1:] and before[0]-1==after[0]
    assert result['companies'][0]['orders']==2


def test_examples(app,path):
    start=path.read_bytes()
    def run(a,b):
        return post(app,'/identity/try',[a,b])
    a=dict(name='Lakshmi Automation',phone='9999911000',address='3 Park Road',gstin='29ABCDE1234F1ZW')
    assert run(a,dict(a,name='Laxmi Automation Pvt Ltd'))['status']=='accepted'
    assert run(a,dict(a,gstin='29ZYXWV4321K1ZE'))['reasons']['gstin_conflict']
    assert run(a,dict(name='Sunray Foods',address=a['address']))['status']!='accepted'
    assert run({}, {})['score']==0
    assert run(dict(name='Nandi Machines Pvt Ltd'),dict(name='Nandi Machines Private Limited'))['reasons']['name_match']=='same'
    assert path.read_bytes()==start


def test_stale_preview_and_missing_pair_are_refused(app,path):
    ids=pair(app,'Rakesh')
    v=preview(app,*ids)
    before=totals(path)
    save(app,{**v,'token':'stale'},'join',422)
    post(app,f'/review/{ids[0]}',dict(token=v['token'],reason='Wrong request',action='join',
         company_id=v['records'][1]['company_id']),422)
    assert before==totals(path)
    assert preview(app,*ids)['token']==v['token']


def test_established_single_record_customers_cannot_be_combined(app,path):
    item=get(app,'/products')['items'][0]['name']
    text='Order no,Date,Customer,Phone,Address,PIN,Product,Qty\n'+f'M-1,27-12-2026,Tejaswini Robotics,9811100001,4 Mill Road,641021,"{item}",1\nM-2,27-12-2026,Tejaswni Robotics Pvt Ltd,9811100002,90 Lake View,641021,"{item}",1'
    post(app,'/orders/import',{'text':text})
    a,b=pair(app,'Tejas')
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("UPDATE record_links SET confidence_status='verified' WHERE record_id IN (?,?)",(a,b))
    v=preview(app,a,b)
    assert v['actions']==['separate'] and 'established' in v['block']
    save(app,v,'join',422)
    save(app,v,'move',422)


def test_group_by_customer_and_select_every_pair(app):
    from itertools import combinations
    def groups(size):
        return post(app, '/identity/joined-groups', dict(count_filter=size, q='Laxmi Automations'))['items']
    group, = groups('3plus')
    assert group['record_count'] == 4 and group['source_count'] == 4
    assert not groups('2')
    assert len({m['id'] for m in group['records']}) == 4
    assert bool(groups('review')) == bool(group['needs_review'])
    records = brief(app, 'Lakshmi Automation')['records']
    assert len(records) == 4
    for left, right in combinations(records, 2):
        ids = [left['id'], right['id']]
        assert [row['id'] for row in preview(app, *ids)['records']] == ids


def test_history_search_and_dates(app):
    path = '/identity/history'
    ids = pair(app, 'Rakesh')
    save(app, preview(app, *ids), 'join')
    query = dict(q='rakesh', action='join')
    response = get(app, path, origin='manual', **query)
    assert response['total'] == 1
    row, = response['items']
    assert row['original'] == ids[0]
    assert not get(app, path, origin='automatic', **query)['items']
    assert not get(app, path, date_to='2000-01-01', **query)['items']
    assert not get(app, path, date_from='2099-01-01', **query)['items']
    assert app.get(W+path, params=dict(date_from='2026-03-01', date_to='2026-02-01')).status_code == 422


@pytest.mark.parametrize('action',['split','join'])
def test_identity_undo_lasts_until_commit(app,action):
    text = app.get(W + '/orders/sample?simple=true').text
    post(app,'/orders/import',{'text':text})
    offered = get(app,'/last-import')['import']
    assert offered
    if action=='split':
        records=brief(app,'Lakshmi Automation')['records']
        ids = [r['id'] for r in records[:2]]
    else:
        ids=pair(app,'Rakesh')
    view=preview(app,*ids)
    save(app,dict(view,token='0'*len(view['token'])),action,422)
    assert get(app,'/last-import')['import']==offered
    save(app,view,action)
    assert get(app,'/last-import')['import'] is None
