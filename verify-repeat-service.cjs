const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const vehicle={plate:'TEST',id:'v1',oil:{done:false,performed:''},serviceHistory:[]};
const nodes={},alerts=[];
const form={dataset:{},elements:{date:{},comments:{}},reset(){},querySelector:k=>nodes[k]??={},querySelectorAll:()=>[],closest:()=>dialog};
const dialog={querySelector:k=>k==='form'?form:{},showModal(){},close(){}};
const ctx={routesByDate:{__vehicles:[vehicle]},editingVehicleId:'v1',esc:String,getTodayFormatted:()=> '2026-12-14',
    alert:msg=>alerts.push(msg),checkPermission:()=>true,saveShared:async()=>({version:1}),renderVehicles(){},
    document:{getElementById:()=>dialog,querySelector:()=>({querySelector:()=>({})})}};
ctx.currentUser={role:'admin'};
ctx.canManageVehicles=()=>ctx.currentUser.role==='admin';
ctx.vehicleRegistry=()=>ctx.routesByDate.__vehicles;
vm.createContext(ctx);
vm.runInContext(html.slice(html.indexOf('function vehicleSnapshot('),html.indexOf('function maintenanceStatus(')),ctx);
vm.runInContext(html.slice(html.indexOf('function serviceHistoryMarkup('),html.indexOf('function editVehicle(')),ctx);
ctx.editingVehicleSnapshot=ctx.vehicleSnapshot(vehicle);
(async()=>{
    for(const detail of ['Batería','Filtros']){
        ctx.openServiceDialog();
        assert.equal(alerts.length,0);
        form.elements.comments.value=detail;
        await ctx.saveService(form);
        ctx.routesByDate.__vehicles=JSON.parse(JSON.stringify(ctx.vehicleRegistry(),(_,value)=>
            value && typeof value==='object' && !Array.isArray(value)
                ? Object.fromEntries(Object.entries(value).reverse()) : value));
    }
    const saved=ctx.vehicleRegistry()[0];
    assert.deepEqual(saved.serviceHistory.map(s=>s.comments),['Batería','Filtros']);
    assert.ok(saved.serviceHistory.every(s=>s.date==='2026-12-14'));
    saved.plate='CAMBIO';
    ctx.openServiceDialog();
    assert.equal(alerts.length,1);
    console.log('OK: two same-day records and real conflict detected');
})().catch(e=>{console.error(e);process.exitCode=1;});
