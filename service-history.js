function buildServiceHistory(existing,service,comments){
    const history=Array.isArray(existing?.serviceHistory)?existing.serviceHistory.map(entry=>({...entry})):[];
    const detail=String(comments||'').trim();
    if(service.done && service.performed){
        const duplicate=history.some(entry=>entry.date===service.performed && (!detail || entry.comments===detail));
        if(!duplicate)history.push({id:'service_'+crypto.randomUUID(),date:service.performed,comments:detail,recordedAt:new Date().toISOString()});
    }
    return history;
}
function serviceHistoryMarkup(vehicle){
    const history=Array.isArray(vehicle.serviceHistory)?[...vehicle.serviceHistory]:[];
    history.sort((a,b)=>b.date.localeCompare(a.date)||(b.recordedAt||'').localeCompare(a.recordedAt||''));
    return `<section class="service-history"><h3>Historial de Service</h3><p>Los registros guardados se conservan aunque cambies la fecha del próximo Service.</p>${history.length?history.map(entry=>`<article><strong>${esc(entry.date.split('-').reverse().join('/'))}</strong><p class="service-history-detail">${esc(entry.comments||'Service confirmado sin comentarios.')}</p></article>`).join(''):'<p>Todavía no hay services registrados.</p>'}</section>`;
}
function updateServiceComments(form){
    const section=form.querySelector('#serviceCommentsSection');
    if(!section)return;
    const enabled=form.elements.oilDone.checked && !!form.elements.oilPerformed.value;
    section.hidden=!enabled;
    form.elements.serviceComments.disabled=!enabled;
}
