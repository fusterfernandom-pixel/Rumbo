const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const html=fs.readFileSync('index.html','utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
const js=fs.readFileSync('vehicles.js','utf8');
const ctx={getTodayFormatted:()=> '2026-11-20'};vm.createContext(ctx);
vm.runInContext(js.slice(js.indexOf('function maintenanceStatus'),js.indexOf('function renderVehicleAlerts')),ctx);
for(const [due,today,prefix] of [['2026-12-20','2026-11-20','Por vencer'],['2026-12-21','2026-11-20','Vigente'],['2026-11-19','2026-11-20','Vencido'],['2027-03-31','2027-02-28','Por vencer'],['2028-03-31','2028-02-28','Vigente'],['2028-03-31','2028-02-29','Por vencer'],['2027-01-10','2026-12-10','Por vencer']])assert.ok(ctx.maintenanceStatus(due,today).startsWith(prefix),due+' '+today);
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(new Set(ids).size,ids.length);
assert.ok(html.indexOf('id="btn-tab-route"')<html.indexOf('id="btn-tab-vehicles"'));
assert.ok(html.indexOf('id="btn-tab-vehicles"')<html.indexOf('id="btn-tab-db"'));
assert.ok(html.includes('<select id="truckModalName"'));
console.log('PASS: JavaScript syntax, unique IDs, tab order, registered-vehicle selector, month/year/leap-year alert boundaries.');
const reminderContext={
 currentUser:{id:'test'},esc:String,
 vehicleRegistry:()=>[{plate:'TEST',vtv:{expires:'2026-11-01',done:true},oil:{expires:'2026-11-01',done:false}}],
 maintenanceStatus:(date)=>date?'Vencido · 2026-11-01':'Sin fecha de vencimiento',
 document:{getElementById:()=>({hidden:false,open:false,innerHTML:''})}
};
vm.createContext(reminderContext);
vm.runInContext(html.slice(html.indexOf('function renderVehicleAlerts(){'),html.indexOf('function renderVehicles(){')),reminderContext);
const reminders=reminderContext.renderVehicleAlerts();
assert.equal(reminders.length,0,'Legacy Service dates should not trigger reminders');
reminderContext.vehicleRegistry=()=>[{plate:'TEST',vtv:{expires:'2026-11-01',done:false}}];
assert.ok(reminderContext.renderVehicleAlerts()[0].includes('VTV'));
reminderContext.vehicleRegistry=()=>[{plate:'TEST',vtv:{expires:'2026-11-01',done:true},oil:{expires:'2026-11-01',done:true}}];
assert.equal(reminderContext.renderVehicleAlerts().length,0);
assert.ok(!html.includes("field(key+'Next'"));
console.log('PASS: completed services suppress reminders independently; next-service fields removed.');
reminderContext.vehicleRegistry=()=>[{plate:'TEST',insurance:{expires:'2026-11-01',done:false}}];
assert.equal(reminderContext.renderVehicleAlerts().length,1);
assert.ok(reminderContext.renderVehicleAlerts()[0].includes('Seguro'));
reminderContext.vehicleRegistry=()=>[{plate:'TEST',insurance:{expires:'2026-11-01',done:true}}];
assert.equal(reminderContext.renderVehicleAlerts().length,0);
assert.ok(html.includes("service('insurance','Seguro')"));
assert.ok(html.includes("vehicleStatusSummary('Seguro',v.insurance?.expires)"));
assert.ok(html.includes("for(const key of ['vtv','oil','insurance'])"));
console.log('PASS: insurance form, summary, persistence and reminder confirmation.');
