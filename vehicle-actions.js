async function deleteVehicle(){
    if(!canManageVehicles())return;
    if(!checkPermission('operate')||!editingVehicleId)return;
    const list=vehicleRegistry(),vehicle=list.find(v=>v.id===editingVehicleId);
    if(!vehicle)return;
    if(vehicleSnapshot(vehicle)!==editingVehicleSnapshot){alert('La ficha cambió en otro equipo. Volvé a abrirla antes de borrar.');return;}
    if(!confirm(`¿Borrar el vehículo ${vehicle.plate} y su historial de Service? Esta acción no se puede deshacer. Las hojas de ruta ya guardadas se conservarán.`))return;
    const button=document.getElementById('deleteVehicleButton'),status=document.getElementById('vehicleSaveStatus');
    button.disabled=true;
    const saveButton=document.querySelector('#vehicleEditor button[type=submit]');saveButton.disabled=true;
    const before=routesByDate.__vehicles;
    const pending=list.filter(v=>v.id!==vehicle.id);
    routesByDate.__vehicles=pending;status.textContent='Borrando vehículo…';
    const result=await saveShared('routes',routesByDate);
    if(!result){
        if(routesByDate.__vehicles===pending)routesByDate.__vehicles=before;
        button.disabled=false;saveButton.disabled=false;
        status.textContent='No se pudo borrar el vehículo. Intentá nuevamente.';return;
    }
    closeVehicleEditor();renderVehicles();
}
function exportVehiclesPDF(){
    if(!canManageVehicles())return;
    if(!currentUser)return;
    const vehicles=vehicleRegistry();
    if(!vehicles.length){alert('No hay vehículos para exportar.');return;}
    if(!window.jspdf?.jsPDF){alert('No se cargó el generador de PDF. Recargá la aplicación e intentá nuevamente.');return;}
    const doc=new window.jspdf.jsPDF({unit:'mm',format:'a4',compress:true});
    const date=value=>value?String(value).split('-').reverse().join('/'):'Sin registrar';
    const text=value=>String(value||'—');
    const today=getTodayFormatted();
    const table=(head,body,startY,columnStyles={})=>{
        doc.autoTable({head,body,startY,margin:{top:32,bottom:18,left:16,right:16},theme:'grid',
            styles:{font:'helvetica',fontSize:9,cellPadding:3,overflow:'linebreak',textColor:[30,35,28],lineColor:[211,216,206]},
            headStyles:{fillColor:[39,45,32],textColor:[255,255,255]},columnStyles});
        return doc.lastAutoTable.finalY+8;
    };
    const section=(title,y)=>{
        if(y>252){doc.addPage();y=34;}
        doc.setFont('helvetica','bold');doc.setFontSize(12);doc.setTextColor(30,35,28);doc.text(title,16,y);
        return y+5;
    };
    vehicles.forEach((vehicle,index)=>{
        if(index)doc.addPage();
        const firstPage=doc.getNumberOfPages();
        let y=table([['Identificación','Datos del vehículo']],[[text(vehicle.plate),`${text(vehicle.brand)} ${text(vehicle.model)}`],['Año',text(vehicle.year)],['Observaciones',text(vehicle.notes)]],34,{0:{cellWidth:44}});
        y=section('Vencimientos y confirmaciones',y);
        y=table([['Control','Realizado','Fecha de realización','Próximo vencimiento']],
            [['vtv','VTV'],['oil','Service'],['insurance','Seguro']].map(([key,label])=>{
                const item=vehicle[key]||{};
                if(key==='oil'){
                    const performed=(vehicle.serviceHistory||[]).reduce((last,row)=>row.date>last?row.date:last,item.performed||'');
                    return [label,performed?'Sí':'No',date(performed),'—'];
                }
                return [label,item.done?'Sí':'No',date(item.performed),date(item.expires)];
            }),y);
        y=section('Historial de Service',y);
        const history=Array.isArray(vehicle.serviceHistory)?[...vehicle.serviceHistory]:[];
        history.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
        table([['Fecha','Comentarios']],history.length?history.map(entry=>[date(entry.date),entry.comments||'Service confirmado sin comentarios.']):[['—','Sin registros de Service.']],y,{0:{cellWidth:32}});
        const lastPage=doc.getNumberOfPages();
        for(let page=firstPage;page<=lastPage;page++){
            doc.setPage(page);doc.setFillColor(198,247,74);doc.rect(16,12,3,12,'F');
            doc.setFont('helvetica','bold');doc.setFontSize(17);doc.setTextColor(25,30,20);doc.text('Rumbo',23,18);
            doc.setFont('helvetica','normal');doc.setFontSize(9);
            const label=doc.splitTextToSize(`Ficha técnica · ${vehicle.plate}`,168);
            doc.text(label[0],23,24);
        }
        doc.setPage(lastPage);
    });
    const pages=doc.getNumberOfPages();
    for(let page=1;page<=pages;page++){
        doc.setPage(page);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(90,98,84);
        doc.text(`Emitido: ${date(today)}`,16,287);doc.text(`${page} / ${pages}`,194,287,{align:'right'});
    }
    doc.save(`Rumbo_Fichas_Vehiculos_${today}.pdf`);
}

