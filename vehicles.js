function vehicleRegistry(){return Array.isArray(routesByDate.__vehicles)?routesByDate.__vehicles:[];}
let editingVehicleId=null, editingVehicleSnapshot=null;
// El servidor puede devolver las claves en otro orden. El orden del historial sí importa.
function vehicleSnapshot(vehicle){
    return JSON.stringify(vehicle, (_, value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map(key => [key,value[key]]));
    });
}
function maintenanceStatus(date,today=getTodayFormatted()){
    if(!date)return 'Sin fecha de vencimiento';
    if(date<today)return 'Vencido · '+date;
    const [y,m,d]=date.split('-').map(Number);
    const start=new Date(y,m-2,1);start.setDate(Math.min(d,new Date(y,m-1,0).getDate()));
    const threshold=`${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`;
    return today>=threshold?'Por vencer · '+date:'Vigente · '+date;
}
function renderVehicleAlerts(){
    const box=document.getElementById('vehicleAlerts');if(!box)return;
    const alerts=[];
    for(const v of vehicleRegistry())for(const [key,label] of [['vtv','VTV'],['insurance','Seguro']]){
        if(v[key]?.done)continue;
        const status=maintenanceStatus(v[key]?.expires);
        if(status.startsWith('Vencido')||status.startsWith('Por vencer'))alerts.push(`${esc(v.plate)} — ${label}: ${esc(status)}`);
    }
    box.hidden=true;
    box.innerHTML='<strong>Recordatorios de vehículos</strong> · <a href="#" onclick="event.preventDefault();switchTab(\'vehicles\')">Revisar</a><br>'+alerts.join('<br>');
    const dialog=document.getElementById('vehicleReminderDialog');
    if(dialog?.open){
        if(!currentUser||!alerts.length)dialog.close();
        else document.getElementById('vehicleReminderList').innerHTML=alerts.map(text=>'<li>'+text+'</li>').join('');
    }
    return alerts;
}
function vehicleStatusSummary(label,date){
    const status=maintenanceStatus(date);
    const tone=status.startsWith('Vencido')?'expired':status.startsWith('Vigente')?'valid':status.startsWith('Por vencer')?'upcoming':'unknown';
    return '<p class="vehicle-status vehicle-status--'+tone+'">'+esc(label)+' · '+esc(status)+'</p>';
}
function lastServiceSummary(vehicle){
    const latest=(vehicle.serviceHistory||[]).reduce((date,item)=>item.date>date?item.date:date,vehicle.oil?.performed||'');
    return '<p class="vehicle-status">Último Service · '+(latest?esc(latest.split('-').reverse().join('/')):'Sin registrar')+'</p>';
}
function canManageVehicles(){return currentUser?.role==='admin';}
function clearVehicleDetails(){
    const dialog=document.getElementById('serviceDialog');
    if(dialog?.open)dialog.close();
    dialog?.querySelector('form')?.reset();
    const editor=document.getElementById('vehicleEditor');
    editor.hidden=true;
    editor.replaceChildren();
    editingVehicleId=null;
    editingVehicleSnapshot=null;
    document.getElementById('vehicleAdminActions').hidden=true;
}
function renderVehicles(){
    const el=document.getElementById('vehicleCards');if(!el)return;
    const admin=canManageVehicles();
    document.getElementById('vehicleAdminActions').hidden=!admin;
    if(!admin)clearVehicleDetails();
    const intro=document.querySelector('.vehicle-sidebar p');
    intro.textContent=admin?'Registrá las unidades que vas a usar en tus hojas de ruta.':'Consultá las unidades y sus vencimientos.';
    el.replaceChildren();
    for(const v of vehicleRegistry()){
        const card=document.createElement(admin?'button':'article');
        card.className='vehicle-card';
        card.innerHTML='<strong style="overflow-wrap:anywhere">'+esc(v.plate)+'</strong><p>'+esc(v.brand||'')+' '+esc(v.model||'')+'</p>'+
            vehicleStatusSummary('VTV',v.vtv?.expires)+lastServiceSummary(v)+vehicleStatusSummary('Seguro',v.insurance?.expires);
        if(admin){
            card.type='button';
            card.onclick=()=>editVehicle(v.id);
            card.insertAdjacentHTML('beforeend','<p>Ver ficha →</p>');
        }
        el.appendChild(card);
    }
    if(!el.childElementCount)el.innerHTML='<div class="vehicle-empty">Todavía no hay vehículos.'+(admin?'<br>Usá el botón + para crear el primero.':'')+'</div>';
    renderVehicleAlerts();
}

function serviceHistoryMarkup(vehicle){
    const entries=[...(vehicle.serviceHistory||[])].map((entry,index)=>({entry,index})).reverse().sort((a,b)=>b.entry.date.localeCompare(a.entry.date));
    return entries.map(({entry,index})=>'<button type="button" class="service-preview" onclick="openServiceDialog('+index+')"><strong>'+esc(entry.date.split('-').reverse().join('/'))+' · Ver detalle</strong><span>'+esc(entry.comments||'Sin comentarios')+'</span></button>').join('')||'<small>Sin servicios registrados.</small>';
}
function openServiceDialog(index){
    if(!canManageVehicles())return;
    const vehicle=vehicleRegistry().find(item=>item.id===editingVehicleId);
    if(!vehicle||vehicleSnapshot(vehicle)!==editingVehicleSnapshot){alert('La ficha cambió. Volvé a abrirla.');return;}
    const entry=vehicle.serviceHistory?.[index];
    const dialog=document.getElementById('serviceDialog'),form=dialog.querySelector('form');
    form.reset();
    form.dataset.index=entry?String(index):'';
    form.querySelector('#serviceEdit').hidden=!entry;
    form.querySelector('#serviceDelete').hidden=!entry;
    form.querySelector('[type=submit]').textContent='Guardar';
    form.elements.date.value=entry?entry.date:getTodayFormatted();
    form.elements.comments.value=entry?entry.comments||'Sin comentarios':'';
    for(const input of [form.elements.date,form.elements.comments])input.readOnly=!!entry;
    form.elements.comments.rows=entry?10:5;
    dialog.querySelector('h3').textContent=(entry?'Detalle del Service':'Agregar servicio')+' · '+vehicle.plate;
    form.querySelector('[type=submit]').hidden=!!entry;
    form.querySelector('output').textContent='';
    dialog.showModal();
}
function enableServiceEdit(form){
    if(!canManageVehicles())return;
    const vehicle=JSON.parse(editingVehicleSnapshot);
    form.elements.comments.value=vehicle.serviceHistory[Number(form.dataset.index)].comments||'';
    form.elements.comments.readOnly=form.elements.date.readOnly=false;
    form.querySelector('#serviceEdit').hidden=true;
    form.querySelector('#serviceDelete').hidden=true;
    form.querySelector('[type=submit]').hidden=false;
    form.querySelector('[type=submit]').textContent='Guardar cambios';
    form.closest('dialog').querySelector('h3').textContent='Editar Service · '+vehicle.plate;
    form.elements.comments.focus();
}
async function saveService(form,remove=false){
    if(!canManageVehicles())return;
    const button=form.querySelector('[type=submit]'),output=form.querySelector('output');
    if(button.disabled||(!remove&&button.hidden)||!checkPermission('operate'))return;
    const list=vehicleRegistry(),vehicle=list.find(item=>item.id===editingVehicleId);
    if(!vehicle||vehicleSnapshot(vehicle)!==editingVehicleSnapshot){output.textContent='La ficha cambió. Volvé a abrirla.';return;}
    const comments=form.elements.comments.value.trim(),date=form.elements.date.value;
    if(!remove&&(!comments||!date)){output.textContent='Completá la fecha y el detalle.';return;}
    const history=[...(vehicle.serviceHistory||[])];
    const index=form.dataset.index===''?-1:Number(form.dataset.index);
    const previous=history[index];
    if(remove){
        if(!previous||!confirm('¿Borrar el Service del '+previous.date.split('-').reverse().join('/')+' de '+vehicle.plate+'? Esta acción no se puede deshacer.'))return;
        history.splice(index,1);
    }else if(previous){
        history[index]={...previous,date,comments};
    }else{
        history.push({id:'service_'+Date.now(),date,comments,recordedAt:new Date().toISOString()});
    }
    const updated={...vehicle,serviceHistory:history};
    const latest=history.reduce((last,item)=>item.date>last?item.date:last,'');
    const prior=vehicle.oil?.performed||'';
    const performed=previous?.date===prior||latest>prior?latest:prior;
    updated.oil={...vehicle.oil,performed,done:!!performed};
    const pending=list.map(item=>item===vehicle?updated:item);
    routesByDate.__vehicles=pending;
    form.querySelectorAll('button').forEach(b=>b.disabled=true);
    output.textContent='Guardando…';
    const result=await saveShared('routes',routesByDate);
    form.querySelectorAll('button').forEach(b=>b.disabled=false);
    if(!result){
        if(routesByDate.__vehicles===pending)routesByDate.__vehicles=list;
        output.textContent='No se pudo guardar. Intentá nuevamente.';return;
    }
    editingVehicleSnapshot=vehicleSnapshot(updated);
    const editor=document.querySelector('#vehicleEditor form');
    editor.querySelector('#serviceEntries').innerHTML=serviceHistoryMarkup(updated);

    form.closest('dialog').close();renderVehicles();
}
function editVehicle(id=null){
    if(!canManageVehicles())return;
    if(!checkPermission('operate'))return;
    const v=vehicleRegistry().find(v=>v.id===id)||{};
    editingVehicleId=id;editingVehicleSnapshot=vehicleSnapshot(v);
    const field=(name,label,value='',type='text',required=false)=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} maxlength="120"></label>`;
    const service=(key,title)=>{const s=v[key]||{};
    if(key==='oil')return `<fieldset style="min-width:0"><legend>Service</legend>${id?'<button type="button" class="service-add" onclick="openServiceDialog()">+ Agregar servicio</button>':'<small>Guardá el vehículo para agregar servicios.</small>'}<div id="serviceEntries">${serviceHistoryMarkup(v)}</div></fieldset>`;
    return `<fieldset><legend>${title}</legend><label class="vehicle-check"><input name="${key}Done" type="checkbox" ${s.done?'checked':''}>Realizado / confirmado</label>${field(key+'Performed','Fecha de realización',s.performed||'','date')}${field(key+'Expires','Próximo vencimiento',s.expires||'','date',true)}</fieldset>`;};
    const editor=document.getElementById('vehicleEditor');editor.hidden=false;
    editor.innerHTML=`<div class="vehicle-toolbar"><h2>${id?'Ficha del vehículo':'Crear vehículo'}</h2><button type="button" onclick="closeVehicleEditor()" aria-label="Cerrar ficha">✕</button></div><form onsubmit="saveVehicle(event)"><div class="vehicle-fields">${field('plate','Patente / identificación',v.plate||'','text',true)}${field('brand','Marca',v.brand||'')}${field('model','Modelo',v.model||'')}${field('year','Año',v.year||'','number')}${service('vtv','VTV')}${service('oil','Service')}${service('insurance','Seguro')}<label>Observaciones<textarea name="notes" maxlength="2000">${esc(v.notes||'')}</textarea></label></div><button class="vehicle-save" type="submit">Guardar vehículo</button>${id?'<button type="button" id="deleteVehicleButton" class="vehicle-delete" onclick="deleteVehicle()">Borrar vehículo</button>':''}<p id="vehicleSaveStatus" role="status"></p></form>`;
    editor.scrollTop=0;

    editor.querySelector('input').focus({preventScroll:true});
}
function closeVehicleEditor(){document.getElementById('vehicleEditor').hidden=true;}
async function saveVehicle(event){
    event.preventDefault();if(!canManageVehicles())return;
    const form=event.target, data=new FormData(form),plate=String(data.get('plate')).trim().toUpperCase();
    const status=document.getElementById('vehicleSaveStatus');
    if(!plate){status.textContent='Ingresá una patente o identificación.';return;}
    const list=vehicleRegistry();
    if(list.some(v=>v.id!==editingVehicleId&&v.plate.replace(/\s/g,'').toUpperCase()===plate.replace(/\s/g,''))){status.textContent='Ya existe un vehículo con esa identificación.';return;}
    const existing=list.find(v=>v.id===editingVehicleId);
    if(editingVehicleId&&vehicleSnapshot(existing)!==editingVehicleSnapshot){status.textContent='La ficha cambió en otro equipo. Cerrala y volvé a abrirla antes de guardar.';return;}
    const v={id:editingVehicleId||'vehicle_'+crypto.randomUUID(),plate,brand:data.get('brand').trim(),model:data.get('model').trim(),year:data.get('year'),notes:data.get('notes').trim()};
    for(const key of ['vtv','oil','insurance']){
        if(key==='oil'){
            const performed=(existing?.serviceHistory||[]).reduce((last,item)=>item.date>last?item.date:last,existing?.oil?.performed||'');
            v.oil={...existing?.oil,performed,done:!!performed};
            continue;
        }
        v[key]={done:data.has(key+'Done'),performed:data.get(key+'Performed'),expires:data.get(key+'Expires')};
        if(v[key].done&&!v[key].performed){status.textContent='Indicá la fecha de realización de cada servicio confirmado.';return;}
        if(v[key].performed&&v[key].expires&&v[key].expires<v[key].performed){status.textContent='El próximo vencimiento no puede ser anterior a la fecha de realización.';return;}
    }
    v.serviceHistory=existing?.serviceHistory||[];
    const before=routesByDate.__vehicles;
    routesByDate.__vehicles=existing?list.map(item=>item.id===v.id?v:item):[...list,v];
    const pending=routesByDate.__vehicles;
    form.querySelector('button[type=submit]').disabled=true;status.textContent='Guardando…';
    const result=await saveShared('routes',routesByDate);
    if(!result){if(routesByDate.__vehicles===pending)routesByDate.__vehicles=before||[];status.textContent='No se guardó. Revisá la conexión e intentá nuevamente.';form.querySelector('button[type=submit]').disabled=false;return;}
    closeVehicleEditor();renderVehicles();
}
const previousSwitchTab=switchTab;
switchTab=function(tab){
    previousSwitchTab(tab);
    document.getElementById('view-vehicles').classList.toggle('hidden',tab!=='vehicles');
    document.getElementById('btn-tab-vehicles').className=`px-3 py-1 rounded-md text-xs font-semibold ${tab==='vehicles'?'bg-blue-600 text-white':'text-slate-400 hover:text-white'}`;
    if(tab==='vehicles')renderVehicles();
};
const previousApplyState=applyState;
applyState=function(state){previousApplyState(state);renderVehicles();};
const previousOpenTruckModal=openTruckModal;
openTruckModal=function(truckId=null){
    if(!checkPermission('operate'))return;
    const registry=vehicleRegistry(),truck=(routesByDate[activeDate]||[]).find(t=>t.id===truckId);
    if(!truck&&!registry.length){switchTab('vehicles');if(canManageVehicles())editVehicle();else alert('Pedile a un administrador que registre el vehículo.');return;}
    const select=document.getElementById('truckModalName');
    select.innerHTML='<option value="">Seleccionar vehículo…</option>'+registry.map(v=>`<option value="${esc(v.plate)}" data-vehicle-id="${esc(v.id)}">${esc(v.plate)}</option>`).join('');
    // Existing route snapshots remain editable, including units from before the registry.
    if(truck&&!registry.some(v=>v.plate===truck.name))select.add(new Option(truck.name,truck.name));
    previousOpenTruckModal(truckId);
    select.value=truck?truck.name:'';
    select.disabled=!!truck;
};
const previousHandleSaveTruck=handleSaveTruck;
handleSaveTruck=function(event){
    if(!editingTruckId){
        const name=document.getElementById('truckModalName').value;
        const vehicle=vehicleRegistry().find(v=>v.plate===name);
        if(!vehicle){event.preventDefault();alert('Seleccioná un vehículo registrado.');return;}
        if((routesByDate[activeDate]||[]).some(t=>t.vehicleId===vehicle.id||t.name===name)){event.preventDefault();alert('Ese vehículo ya está asignado a la flota del día.');return;}
    }
    previousHandleSaveTruck(event);
};
let vehicleReminderShownThisOpening=false;
function showVehicleOpeningReminder(){
    if(!currentUser||vehicleReminderShownThisOpening)return;
    vehicleReminderShownThisOpening=true;
    const alerts=renderVehicleAlerts()||[];
    if(!alerts.length)return;
    document.getElementById('vehicleReminderList').innerHTML=alerts.map(text=>'<li>'+text+'</li>').join('');
    document.getElementById('vehicleReminderDialog').showModal();
}
function dismissVehicleReminder(viewNow=false){
    document.getElementById('vehicleReminderDialog').close();
    if(viewNow){switchTab('vehicles');document.getElementById('btn-tab-vehicles').focus();}
    else document.getElementById('btn-tab-route').focus();
}
const previousVehicleInitApp=initApp;
initApp=function(){previousVehicleInitApp();showVehicleOpeningReminder();};
setInterval(renderVehicleAlerts,60000);

