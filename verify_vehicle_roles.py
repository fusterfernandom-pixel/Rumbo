from pathlib import Path
from tempfile import TemporaryDirectory
import server

with TemporaryDirectory() as tmp:
    server.DB_PATH = str(Path(tmp) / 'test.db')
    server.init_db()
    assert server.read_resource('users') == []
    assert server.read_resource('clients') == []
    assert server.read_resource('routes') == {}
    client = server.app.test_client()
    vehicle = dict(id='v1', plate='TEST', notes='private', year=2020,
                   oil={'performed': '2026-01-01'}, vtv={'expires': '2026-12-20'},
                   serviceHistory=[{'date':'2026-11-01','comments':'private'}])
    user = dict(id='test', role='admin')
    server.current_user = lambda: user
    def put(data):
        return client.put('/api/state/routes', json={'data':data})
    def read():
        return client.get('/api/state').get_json()['routes']
    assert put({'__vehicles':[vehicle]}).status_code == 200
    assert read()['__vehicles'] == [vehicle]
    for role in ('spectator', 'operator'):
        user['role'] = role
        routes = read()
        card = routes['__vehicles'][0]
        assert card['plate']=='TEST' and card['oil']['performed']=='2026-11-01'
        assert 'serviceHistory' not in card and 'notes' not in card and 'year' not in card
        assert put({'__vehicles':[]}).status_code == 403
        assert put({'__vehicles':[dict(card,plate='OTHER')]}).status_code == 403
        assert put({'__vehicles':[card,card]}).status_code == 403
        routes['2026-12-14'] = [{'name':'TEST','vehicleId':'v1'}]
        assert put(routes).status_code == (200 if role=='operator' else 403)
    user['role']='admin'
    assert read()['__vehicles']==[vehicle]
    assert read()['2026-12-14'][0]['name']=='TEST'
    assert put({'__vehicles':[]}).status_code==200
    print('OK: summaries, route editing, protected vehicle details and admin deletion')
