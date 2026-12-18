const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const app = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => m[1]).find(js => js.includes('function handleSaveEditDbClient('));
const copy = data => JSON.parse(JSON.stringify(data));
const day = '2026-12-18';
const client = {id:'c1', name:'Sucursal', clientNumber:'A-12', address:'Calle 1', zone:'Zona Sur'};
const nearby = {...client, id:'c2', address:'Calle 2'};
const oldStop = {id:'delivery', clientNumber:'A12', name:client.name, address:client.address,
    lat:-34, lng:-58, remito:'R-5', bultos:7, pedido:'P-51', tipo:'V', obs:'Puerta lateral'};
const stop = (id, extra={}) => ({...oldStop, id, ...extra});
const truck = (id, ...stops) => ({id, name:id, stops});
const initial = {
    me:{role:'operator', id:'u1'}, versions:{routes:8,clients:9},
    clients:[client, nearby, {id:'empty', clientNumber:'', name:'Local', address:'Otra 3'}],
    routes:{
        '2026-11-01':[truck('last',stop('earlier'),stop('branch',{address:nearby.address}))],
        [day]:[truck('now',stop('one'),stop('two'),stop('manual',{isEventual:true})),
            {...truck('hidden', stop('hidden-stop'),stop('pickup',{isRetiroService:true})), visible:false}],
        '2027-01-11':[truck('later',stop('future',{clientId:'c1',clientNumber:'old'}),
            stop('ref',{clientId:'deleted'}),stop('unknown',{address:'Sin coincidencia'}),
            stop('unnumbered',{name:'Local',clientNumber:'',address:'Otra 3'}),
            stop('blank',{name:'Local',clientNumber:'',address:'Calle 1'}))],
        __vehicles:[{id:'v', stops:[oldStop]}], __factoryPickups:{[day]:[{clientId:'c1'}]}
    }
};

function setup(snapshot=initial) {
    const db=copy(snapshot), writes=[], warnings=[], lookups=[], paths=[], nodes={};
    const get=id=>nodes[id] ||= {value:'',style:{},hidden:true, textContent:'Guardar'};
    const context=vm.createContext({
        AbortSignal, localStorage:{getItem(){}, removeItem(){}}, window:{},
        document:{addEventListener(){},getElementById:get,querySelectorAll:()=>[get('submit')]},
        alert:text=>warnings.push(text),
        L:{
            divIcon:x=>x, marker:pos=>({addTo(){return this},bindPopup(html){this.html=html;return this},getLatLng(){return pos}}),
            polyline:path=>({path,addTo(){},getBounds:()=>({isValid:()=>true})}),
            latLngBounds:()=>({extend(){},isValid:()=>true})
        }
    });
    vm.runInContext(app,context);
    Object.assign(context,{
        checkPermission:()=>true, renderTrucksView(){}, updateDbCounts(){}, renderDbTable(){},
        apiRequest:async(path,opts)=>{
            if(path==='/api/state')return copy(db);
            const key=path.split('/').pop();
            const {data,baseVersion}=JSON.parse(opts.body);
            assert.equal(baseVersion,db.versions[key]);
            if(context.reject===key)throw new Error('sin conexión');
            db[key]=data;
            writes.push(key);
            return {version:++db.versions[key]};
        },
        geocodeAddress:async address=>{lookups.push(address); return {lat:-35,lng:-59}},
        getStreetRouteCoordinates:async points=>{paths.push(copy(points));return points.map(p=>[p.lat,p.lng])}
    });
    const run=code=>vm.runInContext(code, context);
    run("activeDate='"+day+"'; map={hasLayer:()=>true,removeLayer(){},fitBounds(){}}; depotMarker={setLatLng(){}}");
    context.applyState(copy(db));
    async function edit(address, number=client.clientNumber) {
        context.openEditDbModal(client.id);
        get('editDbAddress').value=address;
        get('editDbClientNumber').value=number;
        await context.handleSaveEditDbClient({preventDefault(){},currentTarget:{querySelector:()=>get('submit')}});
        assert.equal(get('submit').disabled,false);
    }
    return {db,context,run,edit,writes,lookups,warnings,paths};
}

(async()=>{
    const x=setup();
    const original=copy(initial.routes);
    const newAddress='Calle 101';
    assert.equal(x.run('clientStop(dbClients[0]).clientId'),'c1');
    await x.edit(newAddress,'B7');
    assert.deepEqual(x.lookups,[newAddress]);
    assert.deepEqual(x.writes,['routes','clients','routes']);
    const past=x.db.routes['2026-11-01'][0], today=x.db.routes[day], future=x.db.routes['2027-01-11'][0];
    const changed=[past.stops[0],today[0].stops[0],today[0].stops[1],today[1].stops[0],future.stops[0]];
    for(const item of changed) {
        assert.equal(item.clientId,'c1');
        assert.equal(item.address,newAddress);
        assert.equal(item.lat,-35);
        assert.equal(item.lng,-59);
        for(const field of ['remito','obs','pedido','bultos','tipo'])assert.equal(item[field],oldStop[field]);
    }
    assert.deepEqual(changed.map(s=>s.id),['earlier','one','two','hidden-stop','future']);
    assert.equal(past.stops[1].clientId,'c2');
    assert.equal(past.stops[1].address,nearby.address);
    assert.equal(future.stops[3].clientId,'empty');
    for(const n of [1,2,4])assert.deepEqual(future.stops[n],original['2027-01-11'][0].stops[n]);
    assert.deepEqual(today[0].stops[2],original[day][0].stops[2]);
    assert.deepEqual(today[1].stops[1],original[day][1].stops[1]);
    for(const k of ['__vehicles','__factoryPickups'])assert.deepEqual(x.db.routes[k],original[k]);
    assert.deepEqual(x.paths[0].slice(1,3),[{lat:-35,lng:-59},{lat:-35,lng:-59}]);
    const markers=x.context.window.mapTruckLayers.get('now').markers;
    assert.equal(markers.length,2);
    assert.ok(markers[0].html.includes(newAddress));
    assert.deepEqual(copy(markers[0].getLatLng()),[-35,-59]);
    const other=setup(x.db);
    await other.edit('Nueva 102','B7');
    assert.equal(other.db.routes['2026-11-01'][0].stops[0].address,'Nueva 102');
    assert.deepEqual(other.writes,['clients','routes']);
    await other.edit('Nueva 102','B7');
    assert.equal(other.lookups.length,1);
    assert.equal(other.writes.filter(k=>k==='routes').length,1);

    const offline=setup();
    offline.context.geocodeAddress=async()=>null;
    await offline.edit(newAddress);
    assert.ok(offline.warnings.some(text=>text.includes('mapa')));
    for(const when of [day,'2026-11-01','2027-01-11']) {
        const s=offline.db.routes[when][0].stops[0];
        assert.equal(s.address,newAddress);
        assert.ok(!('lat' in s) && !('lng' in s));
    }
    const fail=setup();
    fail.context.reject='clients';
    await fail.edit(newAddress);
    assert.equal(fail.run('dbClients[0].address'),client.address);
    assert.equal(fail.db.routes[day][0].stops[0].address,client.address);
    assert.equal(fail.paths.length,0);
    const partial=setup(x.db);
    partial.context.reject='routes';
    await partial.edit('Dirección guardada','B7');
    const reload=setup(partial.db);
    assert.equal(reload.run('routesByDate[activeDate][0].stops[0].address'),'Dirección guardada');
    assert.equal(reload.run('routesByDate[activeDate][0].stops[0].lat'),-35);

    const remote=setup(x.db);
    remote.db.clients[0].address='Cambio remoto';
    remote.db.clients[0].routePoint={address:'Cambio remoto',lat:-33,lng:-56};
    ++remote.db.versions.clients;
    await remote.context.refreshSharedState();
    assert.equal(remote.paths[0][1].lat,-33);
    assert.equal(remote.run('routesByDate["2026-11-01"][0].stops[0].lng'),-56);
    assert.equal(remote.writes.length,0);

    const late=setup();
    late.run('delete routesByDate[activeDate][0].stops[0].lat');
    let finish;
    late.context.geocodeAddress=()=>new Promise(resolve=>finish=resolve);
    const oldRender=late.context.renderMapRoutes();
    late.context.geocodeAddress=async()=>({lat:-36,lng:-57});
    await late.edit(newAddress);
    finish({lat:-32,lng:-52});
    await oldRender;
    assert.equal(late.run('routesByDate[activeDate][0].stops[0].lat'),-36);
    assert.equal(late.db.routes[day][0].stops[0].lng,-57);
    console.log('PASS: historical, current, future, repeated and hidden stops, duplicate or missing numbers, map pins, route shape, reload, concurrency and failed saves.');
})().catch(err=>{ console.error(err); process.exitCode=1; });
