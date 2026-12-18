const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const source=fs.readFileSync('vehicle-actions.js','utf8');
const vehicle={id:'v1',plate:'ABC123',serviceHistory:[{date:'2026-11-01',comments:'Cambio de filtros'}]};
const elements={};let tables=[],saved,closed=false;
class PDF{
 constructor(){this.pages=1;} addPage(){this.pages++;}getNumberOfPages(){return this.pages;}
 autoTable(options){tables.push(options);this.lastAutoTable={finalY:options.startY+30};}
 setPage(){}setFont(){}setFontSize(){}setTextColor(){}text(){}setFillColor(){}rect(){}splitTextToSize(s){return [s];}save(s){saved=s;}
}
const ctx={currentUser:{},editingVehicleId:'v1',editingVehicleSnapshot:JSON.stringify(vehicle),routesByDate:{__vehicles:[vehicle],'2026-11-27':[{vehicleId:'v1'}]},
 checkPermission:()=>true,confirm:()=>true,alert:()=>{},document:{getElementById:id=>elements[id]||(elements[id]={}),querySelector:()=>({})},
 closeVehicleEditor:()=>{closed=true;},renderVehicles:()=>{},saveShared:async()=>({version:1}),window:{jspdf:{jsPDF:PDF}},getTodayFormatted:()=> '2026-11-27'};
ctx.vehicleRegistry=()=>ctx.routesByDate.__vehicles;
ctx.currentUser.role='admin';
vm.runInNewContext(htmlForPermissions(),ctx);
function htmlForPermissions(){
 const h=fs.readFileSync('index.html','utf8');
 return h.slice(h.indexOf('function canManageVehicles()'),h.indexOf('function clearVehicleDetails()'));
}
const html=fs.readFileSync('index.html','utf8');
vm.createContext(ctx);
vm.runInContext(html.slice(html.indexOf('function vehicleSnapshot('),html.indexOf('function maintenanceStatus(')),ctx);
ctx.editingVehicleSnapshot=ctx.vehicleSnapshot(vehicle);
vm.runInContext(source,ctx);
(async()=>{
 for(const role of ['operator','spectator']){
   ctx.currentUser.role=role;
   ctx.exportVehiclesPDF();await ctx.deleteVehicle();
   assert.equal(saved,undefined);assert.equal(ctx.routesByDate.__vehicles.length,1);
 }
 ctx.currentUser.role='admin';
 ctx.exportVehiclesPDF();assert.ok(saved.endsWith('.pdf'));assert.ok(tables.some(t=>t.body.some(row=>row.includes('Cambio de filtros'))));
 await ctx.deleteVehicle();assert.equal(ctx.routesByDate.__vehicles.length,0);assert.equal(ctx.routesByDate['2026-11-27'].length,1);assert.ok(closed);
 ctx.routesByDate.__vehicles=[vehicle];ctx.saveShared=async()=>null;closed=false;
 await ctx.deleteVehicle();assert.equal(ctx.routesByDate.__vehicles.length,1);assert.equal(closed,false);
 ctx.confirm=()=>false;await ctx.deleteVehicle();assert.equal(ctx.routesByDate.__vehicles.length,1);
 console.log('PASS: PDF includes Service comments; deletion preserves routes; failed and cancelled deletions preserve registry.');
})().catch(error=>{console.error(error);process.exitCode=1;});
