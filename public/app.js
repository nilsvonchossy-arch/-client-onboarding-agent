'use strict';
const $=s=>document.querySelector(s);
const state={view:'overview',data:null,client:null,filter:'active',search:'',portalToken:new URLSearchParams(location.search).get('portal'),portal:null};
const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
 spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
 check:'<path d="m5 12 4 4L19 6"/>',plus:'<path d="M12 5v14M5 12h14"/>',
 arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',back:'<path d="M19 12H5m5-5-5 5 5 5"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
 settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="currentColor"/><circle cx="15" cy="17" r="3" fill="currentColor"/>',
 logout:'<path d="M9 21H4V3h5m4 9h9m-4-4 4 4-4 4"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
 link:'<path d="m10 13 4-4m-6 6-2 2a4 4 0 0 1-6-6l4-4m12 2 2-2a4 4 0 0 0-6-6l-2 2" transform="translate(2 2)"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
 shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
 upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
 external:'<path d="M15 3h6v6m0-6L10 14m-1-9H3v16h16v-6"/>'
};
const icon=name=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||icons.file)+'</svg>';
const brand=()=>'<div class="brand"><span class="brand-mark">'+icon('check')+'</span><span>onboard<span class="brand-dot">.</span></span></div>';
const date=value=>value?new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'short',year:'numeric'}).format(new Date(value.length===10?value+'T12:00:00':value)):'Noch offen';
const time=value=>value?new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Noch offen';
const initials=name=>String(name).split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase();
const badge=(label,tone='neutral')=>'<span class="badge '+tone+'">'+e(label)+'</span>';
const progressBar=n=>'<div class="progress-track" role="progressbar" aria-valuenow="'+n+'" aria-valuemin="0" aria-valuemax="100" aria-label="Onboarding-Fortschritt"><span style="width:'+n+'%"></span></div>';
const button=(label,action,cls='secondary',extra='')=>'<button type="button" class="btn '+cls+'" data-action="'+action+'" '+extra+'>'+label+'</button>';
let toastTimer;
function toast(text,error=false){const box=$('#toast');box.textContent=text;box.className='visible'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.className='',5500);}
async function api(path,method='GET',data) {
  let response;
  try {response=await fetch(path,{method,headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});}
  catch {throw new Error('Keine Verbindung zum Server. Bitte erneut versuchen.');}
  const value=await response.json().catch(()=>({error:'Unerwartete Serverantwort.'}));
  if(!response.ok){if(response.status===401&&!state.portalToken){$('#modal').close();renderLogin();}throw new Error(value.error||'Die Anfrage ist fehlgeschlagen.');}
  return value;
}
function portalUrl(client){return (state.data?.publicUrl||location.origin)+'/?portal='+client.portalToken;}
function dialog(title,content,wide=false){
  const modal=$('#modal');modal.className=wide?'wide':'';
  modal.innerHTML='<div class="modal-heading"><div><span class="eyebrow">ONBOARD WORKSPACE</span><h2>'+e(title)+'</h2></div><button type="button" class="icon-button" data-action="close-modal" aria-label="Schließen">'+icon('close')+'</button></div>'+content;
  if(!modal.open) modal.showModal();
}
function formError(form,message){let box=form.querySelector('.form-error');if(!box){box=document.createElement('p');box.className='form-error';box.setAttribute('role','alert');form.prepend(box);}box.textContent=message;}
async function refresh() {
  state.data=await api('/api/overview');
  if(state.client) state.client=await api('/api/clients/'+state.client.id);
  render();
}
async function openClient(id){state.client=await api('/api/clients/'+id);state.view='detail';render();window.scrollTo(0,0);}
function renderLogin(){
  $('#app').innerHTML='<main class="login-screen"><section class="login-story">'+brand()+'<div><span class="eyebrow">EIN GUTER ANFANG. JEDES MAL.</span><h1>Neue Kunden.<br>Ein klarer Start.</h1><p>Ein Ort für Unterlagen, nächste Schritte und einen gelungenen Kickoff.</p><div class="story-steps"><span>'+icon('users')+' Kunde begrüßen</span><span>'+icon('file')+' Unterlagen sammeln</span><span>'+icon('check')+' Gemeinsam starten</span></div></div><small>Client Onboarding Workspace</small></section><section class="login-form"><div><span class="eyebrow">DEIN ARBEITSBEREICH</span><h2>Willkommen zurück.</h2><p>Melde dich an, um deine Onboardings zu verwalten.</p><form data-form="login"><label>Passwort<input name="password" type="password" required autocomplete="current-password" placeholder="Dein Zugangspasswort"></label><button class="btn primary full" type="submit">Arbeitsbereich öffnen '+icon('arrow')+'</button></form><div class="login-note">'+icon('shield')+' Dein Teamzugang. Kunden nutzen ihren persönlichen Portal-Link.</div></div></section></main>';
}
function shell(content){
  const draftCount=state.data.messages.filter(m=>m.state==='draft').length;
  const nav=[['overview','grid','Übersicht'],['clients','users','Kunden'],['agent','spark','Agent & Entwürfe'],['settings','settings','Verbindungen']];
  $('#app').innerHTML='<div class="workspace"><aside class="sidebar">'+brand()+'<div class="workspace-name"><span class="workspace-avatar">'+e(initials(state.data.agency))+'</span><div><strong>'+e(state.data.agency)+'</strong><small>Dein Arbeitsbereich</small></div></div><span class="nav-label">ARBEITSBEREICH</span><nav aria-label="Hauptnavigation">'+nav.map(([id,ico,label])=>'<button class="nav-item '+((state.view===id||(state.view==='detail'&&id==='clients'))?'active':'')+'" data-action="navigate" data-view="'+id+'">'+icon(ico)+'<span>'+label+'</span>'+(id==='agent'&&draftCount?'<b>'+draftCount+'</b>':'')+'</button>').join('')+'</nav><div class="sidebar-bottom"><div class="mode-note"><span class="status-dot"></span><strong>'+ (state.data.integrations.ai?'KI verbunden':'Vorlagenmodus')+'</strong><p>'+(state.data.integrations.ai?'Persönliche Pläne mit KI.':'Bereit zum Start. KI optional verbinden.')+'</p></div><button class="nav-item" data-action="logout">'+icon('logout')+'<span>Abmelden</span></button></div></aside><div class="workspace-body"><header class="topbar"><span>'+e(state.data.agency)+' <span class="separator">/</span> <strong>Client Onboarding</strong></span><div class="topbar-right">'+badge('Workspace','green')+'<span class="account-avatar">Du</span></div></header><main class="main-content">'+content+'</main><footer class="app-footer"><span>Ein guter Start macht den Unterschied.</span><span>Onboard · v0.1</span></footer></div></div>';
}
function render(){if(state.view==='detail'&&state.client) return shell(detailView());shell(state.view==='clients'?clientsView():state.view==='agent'?agentView():state.view==='settings'?settingsView():overviewView());}
function pageHeading(kicker,title,sub,action=''){return '<div class="page-heading"><div><span class="eyebrow">'+kicker+'</span><h1>'+title+'</h1><p>'+sub+'</p></div>'+action+'</div>';}
function metrics(){
  const clients=state.data.clients,active=clients.filter(c=>c.status==='active');
  const items=[
    ['users','Aktive Onboardings',active.length,'Vom Willkommen bis zum Kickoff'],
    ['file','Zur Prüfung',active.reduce((n,c)=>n+c.reviewCount,0),'Eingereichte Anforderungen'],
    ['mail','Nachrichtenentwürfe',state.data.messages.filter(m=>m.state==='draft').length,'Warten auf deine Freigabe'],
    ['check','Abgeschlossen',clients.filter(c=>c.status==='completed').length,'Bereit für die Zusammenarbeit']
  ];
  return '<div class="metrics">'+items.map(([ico,label,value,sub])=>'<section class="metric"><div class="metric-label">'+e(label)+icon(ico)+'</div><strong>'+value+'</strong><small>'+e(sub)+'</small></section>').join('')+'</div>';
}
function overviewView(){
  const active=state.data.clients.filter(c=>c.status==='active'),reviews=active.filter(c=>c.reviewCount),due=active.filter(c=>c.dueDate<new Date().toISOString().slice(0,10)&&c.progress<100);
  return pageHeading('DEIN ÜBERBLICK','Alles für einen guten Start.','Behalte deine Kunden im Blick. Der nächste Schritt ist schon vorbereitet.',button(icon('plus')+' Neuer Kunde','new-client','primary'))+metrics()+
    '<div class="dashboard-grid"><div><section class="card"><div class="card-heading"><div><h2>Laufende Onboardings</h2><p>Jeder Kunde. Jeder nächste Schritt.</p></div>'+button('Alle ansehen '+icon('arrow'),'navigate','text','data-view="clients"')+'</div>'+
    (active.length?clientTable(active.slice(0,5)):emptyClients())+'</section><section class="card activity-card"><div class="card-heading"><h2>Letzte Aktivitäten</h2>'+icon('clock')+'</div>'+activityList(state.data.activities.slice(0,5))+'</section></div>'+
    '<aside class="right-column"><section class="agent-card"><div class="agent-orb">'+icon('spark')+'</div><span class="eyebrow">DEIN ONBOARDING-AGENT</span><h2>Weniger Nachfragen.<br>Mehr Überblick.</h2><p>Der Agent prüft fällige Anforderungen und bereitet passende Erinnerungen vor.</p><div class="agent-mode">'+icon('shield')+' Versand nur nach Freigabe</div>'+button('Agentenlauf starten '+icon('arrow'),'run-agent','primary full')+'<small>Erinnerungsprüfung zusätzlich alle 15 Minuten, solange der Server läuft.</small></section>'+
    '<section class="card attention"><h2>Dein nächster Schritt</h2>'+
    (reviews.length?'<div class="attention-item"><span class="mini-icon amber">'+icon('file')+'</span><div><strong>'+reviews.length+' Kunden mit neuen Unterlagen</strong><p>Prüfe eingereichte Anforderungen.</p>'+button('Unterlagen prüfen','open-client','text','data-id="'+reviews[0].id+'"')+'</div></div>':due.length?'<div class="attention-item"><span class="mini-icon amber">'+icon('clock')+'</span><div><strong>'+due.length+' Onboardings sind überfällig</strong><p>Bereite eine freundliche Erinnerung vor.</p></div></div>':'<div class="attention-item"><span class="mini-icon green">'+icon('check')+'</span><div><strong>Alles im Blick</strong><p>Hier erscheinen die nächsten Aufgaben, sobald es etwas zu tun gibt.</p></div></div>')+'</section></aside></div>';
}
function emptyClients(){return '<div class="empty-state"><span class="empty-symbol">'+icon('users')+'</span><h3>Dein nächster Kunde kann kommen.</h3><p>Lege einen Kunden an. Onboard bereitet einen Plan, eine Checkliste und die Willkommensnachricht vor.</p>'+button(icon('plus')+' Ersten Kunden anlegen','new-client','primary')+(!state.data.clients.length?button('Mit Beispieldaten erkunden','demo','text'):'')+'</div>';}
function clientTable(clients){
  if(!clients.length) return '<div class="empty-state compact"><h3>Keine passenden Kunden</h3><p>Passe die Suche oder den Filter an.</p></div>';
  return '<div class="table-scroll"><table><thead><tr><th>Kunde / Projekt</th><th>Status</th><th>Fortschritt</th><th>Frist</th><th><span class="sr-only">Öffnen</span></th></tr></thead><tbody>'+clients.map((c,i)=>{
    const late=c.dueDate<new Date().toISOString().slice(0,10)&&c.status==='active'&&c.progress<100;
    return '<tr><td><button class="client-cell" data-action="open-client" data-id="'+c.id+'"><span class="company-avatar color-'+i%4+'">'+e(initials(c.company))+'</span><span><strong>'+e(c.company)+(c.isDemo?' <span class="demo-label">DEMO</span>':'')+'</strong><small>'+e(c.project)+'</small></span></button></td><td>'+badge(c.phase,c.phase==='Unterlagen prüfen'?'amber':c.progress===100?'green':'neutral')+'</td><td><div class="table-progress">'+progressBar(c.progress)+'<span>'+c.progress+'%</span></div><small>'+c.doneCount+' / '+c.taskCount+' freigegeben</small></td><td><span class="'+(late?'overdue':'')+'">'+e(date(c.dueDate))+'</span></td><td>'+button(icon('arrow'),'open-client','icon-button','data-id="'+c.id+'" aria-label="Kunde öffnen"')+'</td></tr>';
  }).join('')+'</tbody></table></div>';
}
function clientsView(){
  const all=state.data.clients;
  const list=all.filter(c=>(state.filter==='all'||c.status===state.filter)&&(c.company+' '+c.name+' '+c.project).toLowerCase().includes(state.search.toLowerCase()));
  return pageHeading('KUNDEN','Gute Zusammenarbeit beginnt hier.','Alle Onboardings und ihr aktueller Stand.',button(icon('plus')+' Neuer Kunde','new-client','primary'))+
    '<section class="card"><div class="list-toolbar"><div class="tabs">'+[['active','Aktiv'],['completed','Abgeschlossen'],['all','Alle']].map(([id,label])=>'<button class="'+(state.filter===id?'selected':'')+'" data-action="filter" data-filter="'+id+'">'+label+'</button>').join('')+'</div><label class="search-input">'+icon('search')+'<input id="client-search" aria-label="Kunden suchen" placeholder="Kunden suchen …" value="'+e(state.search)+'"></label></div><div id="client-list">'+(!all.length?emptyClients():clientTable(list))+'</div></section>';
}
function activityList(items){
  return items.length?'<ol class="activity-list">'+items.map(a=>'<li><span class="activity-dot"></span><div><p>'+e(a.title)+'</p>'+(a.company?'<small>'+e(a.company)+' · ':'<small>')+e(time(a.createdAt))+'</small></div></li>').join('')+'</ol>':'<div class="empty-inline">Hier entsteht die Geschichte deiner Onboardings.</div>';
}
function taskCards(client,isPortal=false){
  const base=isPortal?'/api/portal/'+state.portalToken:'/api/clients/'+client.id;
  return '<div class="task-list">'+client.tasks.map((t,i)=>{
    const docs=client.documents.filter(d=>d.taskId===t.id),done=t.status==='approved';
    return '<section class="task"><div class="task-index '+(done?'done':t.status==='uploaded'?'submitted':'')+'">'+(done?icon('check'):i+1)+'</div><div class="task-content"><div class="task-heading"><h3>'+e(t.title)+'</h3>'+badge(done?'Freigegeben':t.status==='uploaded'?'Zur Prüfung':'Offen',done?'green':t.status==='uploaded'?'amber':'neutral')+'</div><p>'+e(t.description)+'</p>'+
      (docs.length?'<div class="document-list">'+docs.map(d=>'<a href="'+base+'/documents/'+d.id+'" class="document-link">'+icon('file')+'<span>'+e(d.name)+'</span><small>'+Math.ceil(d.size/1024)+' KB</small>'+icon('arrow')+'</a>').join('')+'</div>':'')+
      (client.status==='completed'?'':'<div class="task-actions">'+(t.type==='file'&&!done?'<label class="btn secondary small upload-label">'+icon('upload')+(docs.length?'Weitere Datei':'Datei hochladen')+'<input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" data-upload-task="'+t.id+'"></label>':'')+
      (isPortal&&t.type==='confirmation'&&t.status==='missing'?button(icon('check')+' Bestätigen','confirm-task','secondary small','data-id="'+t.id+'"'):'')+
      (!isPortal&&t.status==='uploaded'?button(icon('check')+' Freigeben','review-task','primary small','data-id="'+t.id+'" data-status="approved"'):'')+
      (!isPortal&&t.status!=='missing'?button('Erneut anfordern','review-task','text small','data-id="'+t.id+'" data-status="missing"'):'')+'</div>')+'</div></section>';
  }).join('')+'</div>';
}
function detailView(){
  const c=state.client;
  return '<button class="back-link" data-action="navigate" data-view="clients">'+icon('back')+' Zur Kundenübersicht</button>'+
    pageHeading('ONBOARDING · '+e(c.sector==='agency'?'AGENTUR & BERATUNG':'BAU & HANDWERK'),e(c.company),e(c.project),'<div class="heading-actions">'+button(icon('link')+' Portal-Link','portal-link','secondary')+button(c.status==='completed'?'Wieder öffnen':icon('check')+' Abschließen','complete','primary','data-status="'+(c.status==='completed'?'active':'completed')+'" '+(c.status!=='completed'&&(c.progress!==100||!c.kickoffAt)?'disabled title="Zuerst Anforderungen freigeben und Kickoff bestätigen"':''))+'</div>')+
    '<div class="client-summary"><span class="company-avatar">'+e(initials(c.company))+'</span><div><strong>'+e(c.name)+'</strong><p>'+e(c.email)+'</p></div><div class="summary-meta"><small>Unterlagen bis</small><strong>'+e(date(c.dueDate))+'</strong></div><div class="summary-meta"><small>Fortschritt · '+c.progress+'%</small>'+progressBar(c.progress)+'</div>'+badge(c.phase,c.progress===100?'green':'neutral')+'</div>'+
    '<div class="detail-grid"><div><section class="card plan-card"><div class="card-heading"><h2>'+icon('spark')+' Dein Onboarding-Plan</h2>'+badge(c.planSource==='ai'?'KI-Plan':'Vorlage','green')+'</div><p>'+e(c.summary)+'</p></section><section class="card"><div class="card-heading"><div><h2>Unterlagen & Anforderungen</h2><p>Erst eingereicht, dann von dir freigegeben.</p></div>'+(c.status==='active'?button(icon('plus'),'new-task','icon-button','aria-label="Anforderung hinzufügen"'):'')+'</div>'+taskCards(c)+'</section>'+
    '<section class="card"><div class="card-heading"><h2>Aktivitätsverlauf</h2>'+icon('clock')+'</div>'+activityList(c.activities)+'</section></div><aside class="right-column">'+
    '<section class="card padded"><div class="section-label">'+icon('calendar')+' KICKOFF</div><h2>'+(c.kickoffAt?'Gemeinsamer Start':c.kickoffRequested?'Terminwunsch eingegangen':'Den Start vorbereiten')+'</h2><p>'+(c.kickoffAt?e(time(c.kickoffAt))+' · 30 Minuten':c.kickoffRequested?'Gewünscht: '+e(time(c.kickoffRequested)):'Sobald die Unterlagen freigegeben sind, bestätigst du den Termin.')+'</p>'+
    (c.kickoffAt?'<a class="btn secondary full" href="/api/clients/'+c.id+'/calendar">'+icon('calendar')+' Kalenderdatei laden</a>':button('Termin bestätigen','kickoff','primary full',c.progress!==100?'disabled title="Zuerst alle Anforderungen freigeben"':''))+'<small class="help">Zeiten werden in deiner lokalen Zeitzone angezeigt. Kein Kalender wird automatisch verändert.</small></section>'+
    '<section class="card padded"><div class="section-label">'+icon('mail')+' NACHRICHTEN</div>'+c.messages.map(m=>'<button class="message-link" data-action="edit-message" data-id="'+m.id+'"><div><strong>'+e(m.subject)+'</strong><small>'+e(messageState(m.state))+'</small></div>'+icon('arrow')+'</button>').join('')+'</section>'+
    '<section class="card padded"><div class="section-label">'+icon('file')+' PROJEKTHINWEISE</div><h3>Intern</h3><p class="pre-wrap">'+e(c.notes||'Noch keine internen Hinweise.')+'</p><h3>Vom Kunden</h3><p class="pre-wrap">'+e(c.portalNote||'Noch kein Kundenhinweis.')+'</p></section></aside></div>';
}
function messageState(value){return {draft:'Entwurf · Freigabe ausstehend',sending:'Versand läuft',sent:'Vom E-Mail-Dienst bestätigt',uncertain:'Versandstatus beim Anbieter prüfen',obsolete:'Nicht mehr erforderlich'}[value]||value;}
function agentView(){
  return pageHeading('AGENT & ENTWÜRFE','Vorbereitet. Von dir freigegeben.','Der Agent sammelt offene Punkte. Du behältst die Kontrolle über jede Nachricht.',button(icon('spark')+' Agentenlauf starten','run-agent','primary'))+
    '<div class="info-banner">'+icon('shield')+'<p>Willkommensnachrichten entstehen beim Anlegen eines Kunden. Erinnerungsentwürfe entstehen bei fälligen, offenen Anforderungen. Es gibt keinen automatischen Versand.</p></div>'+
    '<section class="card"><div class="card-heading"><h2>Nachrichtenübersicht</h2>'+badge(state.data.messages.length+' Nachrichten')+'</div>'+
    (state.data.messages.length?'<div class="message-list">'+state.data.messages.map(m=>'<button class="message-row" data-action="edit-message" data-id="'+m.id+'"><span class="mini-icon '+(m.state==='sent'?'green':'cream')+'">'+icon(m.state==='sent'?'check':'mail')+'</span><div><strong>'+e(m.subject)+'</strong><p>'+e(m.company)+' · '+e(m.email)+'</p></div><span class="message-status">'+badge(m.state==='draft'?'Entwurf':m.state==='sent'?'Bestätigt':m.state==='uncertain'?'Bitte prüfen':m.state==='obsolete'?'Erledigt':'Versand läuft',m.state==='sent'?'green':m.state==='uncertain'?'amber':'neutral')+'</span>'+icon('arrow')+'</button>').join('')+'</div>':'<div class="empty-state compact">'+icon('mail')+'<h3>Noch keine Entwürfe</h3><p>Lege deinen ersten Kunden an, um die Willkommensnachricht vorzubereiten.</p></div>')+'</section>';
}
function settingsView(){
  const data=state.data.integrations;
  return pageHeading('VERBINDUNGEN','Dein Setup. Klar erkennbar.','Der aktuelle Status deiner Dienste und was bereits nutzbar ist.')+
    '<div class="connection-grid"><section class="card padded"><span class="connection-icon">'+icon('spark')+'</span><h2>KI-Planung</h2>'+badge(data.ai?'Verbunden':'Vorlagenmodus',data.ai?'green':'amber')+'<p>'+(data.ai?'Neue Kunden erhalten einen individuellen Plan über '+e(data.model)+'.':'Ohne KI-Schlüssel nutzt Onboard nachvollziehbare Branchenvorlagen. Es finden keine KI-Aufrufe statt.')+'</p><div class="config-note"><code>OPENAI_API_KEY</code><code>OPENAI_MODEL</code><small>Im Server-Setup konfigurieren, danach neu starten.</small></div></section>'+
    '<section class="card padded"><span class="connection-icon">'+icon('mail')+'</span><h2>E-Mail-Versand</h2>'+badge(data.email?'Eingerichtet':'Noch nicht verbunden',data.email?'green':'neutral')+'<p>Entwürfe funktionieren bereits. Zum Versand per Resend brauchst du einen API-Schlüssel und eine verifizierte Absenderadresse.</p><div class="config-note"><code>RESEND_API_KEY</code><code>MAIL_FROM</code><small>Jede Nachricht wird vor dem Versand von dir freigegeben.</small></div></section>'+
    '<section class="card padded"><span class="connection-icon">'+icon('calendar')+'</span><h2>Kickoff & Kalender</h2>'+badge('Kalenderexport verfügbar','green')+'<p>Kunden geben einen Wunschtermin an. Du bestätigst ihn nach der Prüfung und exportierst den Termin als ICS-Datei für Apple, Google oder Outlook.</p><small>Live-Verfügbarkeiten und direkte Kalender-Synchronisation sind noch nicht angebunden.</small></section>'+
    '<section class="card padded"><span class="connection-icon">'+icon('shield')+'</span><h2>Daten & Zugang</h2>'+badge('Auf deinem Server','green')+'<p>Kunden, Aufgaben und Nachrichten werden in SQLite gespeichert. Dateien liegen im geschützten Datenverzeichnis. Ein Portal-Link gilt jeweils nur für einen Kunden.</p><small>Portal-Links lassen sich in der Kundenansicht erneuern. Dadurch verlieren alte Links ihre Gültigkeit.</small></section></div>';
}
function newClient(){
  const due=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  dialog('Einen guten Start vorbereiten','<p class="modal-intro">Ein paar Angaben genügen. Plan, Checkliste und Willkommensentwurf werden zusammen angelegt.</p><form data-form="client"><div class="form-grid"><label>Unternehmen<input name="company" required maxlength="160" placeholder="z. B. Berger & Partner"></label><label>Kontaktperson<input name="name" required maxlength="120" placeholder="Vor- und Nachname"></label><label>E-Mail-Adresse<input name="email" type="email" required maxlength="254" placeholder="kontakt@unternehmen.de"></label><label>Projekt<input name="project" required maxlength="160" placeholder="z. B. Umbau Stadtvilla"></label><label>Branche<select name="sector"><option value="construction">Bau & Handwerk</option><option value="agency">Agentur & Beratung</option></select></label><label>Unterlagen bis<input name="dueDate" type="date" required value="'+due+'"></label></div><label>Projektkontext <span class="optional">optional · intern</span><textarea name="notes" maxlength="4000" rows="3" placeholder="Ziele, Besonderheiten oder gewünschte Leistungen …"></textarea></label><div class="info-banner compact">'+icon('spark')+'<p>'+(state.data.integrations.ai?'Die Angaben werden zur KI-Planung an den eingerichteten Dienst übermittelt.':'Vorlagenmodus: Ein passender Branchenplan wird ohne KI-Aufruf erstellt.')+'</p></div><div class="form-footer">'+button('Abbrechen','close-modal')+'<button class="btn primary" type="submit">Kunden & Plan anlegen '+icon('arrow')+'</button></div></form>',true);
}
function editMessage(id){
  const m=state.data.messages.find(m=>m.id===id)||state.client?.messages.find(m=>m.id===id);
  if(!m)return;
  const c=state.data.clients.find(c=>c.id===m.clientId),editable=m.state==='draft';
  dialog('Nachricht prüfen','<p class="modal-intro">An '+e(c?.name||c?.company)+' · '+e(c?.email)+'</p><form data-form="message" data-id="'+m.id+'"><label>Betreff<input name="subject" value="'+e(m.subject)+'" maxlength="200" required '+(!editable?'readonly':'')+'></label><label>Nachricht<textarea name="body" rows="11" maxlength="6000" required '+(!editable?'readonly':'')+'>'+e(m.body)+'</textarea></label><p class="help">Der persönliche Portal-Link wird beim Versand automatisch angehängt.</p>'+(!state.data.integrations.email?'<div class="info-banner compact">'+icon('mail')+'<p>Der E-Mail-Dienst ist noch nicht eingerichtet. Du kannst den Entwurf speichern oder mit Portal-Link kopieren.</p></div>':'')+
    (m.error?'<p class="form-error">'+e(m.error)+'</p>':'')+'<div class="form-footer wrap">'+button('Text kopieren','copy-message','secondary','data-client="'+e(c?.id)+'"')+(editable?'<button class="btn secondary" type="submit" value="save">Entwurf speichern</button><button class="btn primary" type="submit" value="send" '+(!state.data.integrations.email||c?.isDemo?'disabled':'')+'>'+icon('mail')+' Freigeben & senden</button>':badge(messageState(m.state),m.state==='sent'?'green':'amber'))+'</div></form>',true);
}
function portalLinkDialog(){
  const c=state.client,url=portalUrl(c);
  dialog('Persönliches Kundenportal','<p class="modal-intro">Dieser Link öffnet ausschließlich das Portal für '+e(c.company)+'. Teile ihn direkt mit deiner Kontaktperson.</p><label>Portal-Link<input id="portal-link" readonly value="'+e(url)+'"></label><div class="form-footer wrap">'+button(icon('link')+' Link kopieren','copy-portal','primary')+'<a class="btn secondary" href="'+e(url)+'" target="_blank" rel="noopener">'+icon('external')+' Portal öffnen</a></div><div class="divider"></div><p class="help">Wurde der Link versehentlich weitergegeben? Ein neuer Link macht den bisherigen sofort ungültig.</p>'+button('Link erneuern','rotate-portal','text'));
}
function kickoffDialog(){
  const value=state.client.kickoffRequested||new Date(Date.now()+7*86400000).toISOString();
  const local=new Date(Date.parse(value)-new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16);
  dialog('Kickoff bestätigen','<form data-form="kickoff"><label>Datum & Uhrzeit<input type="datetime-local" name="when" required value="'+local+'"></label><p class="help">30 Minuten, in deiner lokalen Zeitzone. Es wird eine Kalenderdatei bereitgestellt; der Termin wird nicht automatisch an einen Kalenderdienst übertragen.</p><div class="form-footer">'+button('Abbrechen','close-modal')+'<button class="btn primary" type="submit">Termin bestätigen</button></div></form>');
}
async function copy(value){
  try {await navigator.clipboard.writeText(value);toast('In die Zwischenablage kopiert.');}
  catch {dialog('Zum Kopieren auswählen','<label>Text<textarea id="copy-text" readonly rows="8">'+e(value)+'</textarea></label>');$('#copy-text').select();toast('Bitte den markierten Text kopieren.');}
}
function renderPortal(){
  const c=state.portal;
  $('#app').innerHTML='<div class="portal-page"><header class="portal-header">'+brand()+'<span>'+e(c.agency)+'</span></header><main class="portal-main"><div class="portal-welcome"><span class="eyebrow">WILLKOMMEN AN BORD</span><h1>Hallo '+e(c.name.split(' ')[0])+'.<br>Hier beginnt '+e(c.project)+'.</h1><p>'+e(c.summary)+'</p></div><div class="portal-progress"><div><strong>'+c.progress+'% vorbereitet</strong><span>'+c.tasks.filter(t=>t.status==='approved').length+' von '+c.tasks.length+' Anforderungen freigegeben</span></div>'+progressBar(c.progress)+'</div>'+
    (c.status==='completed'?'<div class="success-banner">'+icon('check')+' Dein Onboarding ist abgeschlossen. Wir freuen uns auf die Zusammenarbeit.</div>':'')+
    '<div class="portal-grid"><section class="card"><div class="card-heading"><div><h2>Deine nächsten Schritte</h2><p>Bitte bis zum '+e(date(c.dueDate))+' ergänzen.</p></div>'+icon('file')+'</div>'+taskCards(c,true)+'<p class="upload-help">PDF, PNG oder JPEG · maximal 5 MB je Datei</p></section><aside class="right-column"><section class="card padded"><div class="section-label">'+icon('calendar')+' UNSER KICKOFF</div><h2>'+(c.kickoffAt?'Der Termin steht.':'Wann passt es dir?')+'</h2>'+
    (c.kickoffAt?'<p>'+e(time(c.kickoffAt))+' · 30 Minuten</p><a class="btn secondary full" href="/api/portal/'+state.portalToken+'/calendar">Kalenderdatei herunterladen</a>':c.status==='completed'?'<p>Bitte kontaktiere dein Projektteam.</p>':'<p>Wähle deinen Wunschtermin. Das Team bestätigt ihn nach der Prüfung deiner Unterlagen.</p>'+(c.kickoffRequested?'<div class="requested-date">'+icon('clock')+' Angefragt: '+e(time(c.kickoffRequested))+'</div>':'')+'<form data-form="portal-kickoff"><label>Wunschtermin<input name="when" type="datetime-local" required></label><button type="submit" class="btn primary full">Termin anfragen</button></form>')+'<small class="help">Anzeige in deiner lokalen Zeitzone.</small></section>'+
    '<section class="card padded"><h2>Noch etwas Wichtiges?</h2><p>Ergänze einen Hinweis für dein Projektteam.</p><form data-form="portal-note"><label><span class="sr-only">Dein Hinweis</span><textarea name="note" maxlength="2000" rows="4" placeholder="Das sollten wir noch wissen …" '+(c.status==='completed'?'disabled':'')+'>'+e(c.portalNote)+'</textarea></label><button class="btn secondary full" type="submit" '+(c.status==='completed'?'disabled':'')+'>Hinweis speichern</button></form></section></aside></div></main><footer class="portal-footer">'+icon('shield')+' Dein persönlicher Projektbereich · Powered by Onboard</footer></div>';
}
async function refreshPortal(){state.portal=await api('/api/portal/'+state.portalToken);renderPortal();}
async function handleAction(buttonElement){
  const action=buttonElement.dataset.action,id=buttonElement.dataset.id;
  if(action==='navigate'){state.view=buttonElement.dataset.view;state.client=null;render();window.scrollTo(0,0);}
  if(action==='filter'){state.filter=buttonElement.dataset.filter;render();}
  if(action==='new-client')newClient();
  if(action==='close-modal')$('#modal').close();
  if(action==='open-client')await openClient(id);
  if(action==='logout'){await api('/api/logout','POST',{});state.data=null;state.client=null;renderLogin();}
  if(action==='demo'){await api('/api/demo','POST',{});await refresh();toast('Drei Beispielkunden angelegt. E-Mail-Versand ist für sie gesperrt.');}
  if(action==='run-agent'){const result=await api('/api/agent/run','POST',{});await refresh();toast(result.created?result.created+' Erinnerungsentwurf vorbereitet.':'Keine neuen Erinnerungen fällig. Bestehende Entwürfe bleiben erhalten.');}
  if(action==='edit-message')editMessage(id);
  if(action==='portal-link')portalLinkDialog();
  if(action==='copy-portal')await copy($('#portal-link').value);
  if(action==='rotate-portal'){if(!confirm('Der bisherige Kundenlink wird ungültig. Neuen Link erstellen?'))return;state.client=await api('/api/clients/'+state.client.id+'/rotate-portal','POST',{});await refresh();portalLinkDialog();toast('Neuer Portal-Link erstellt.');}
  if(action==='copy-message'){const form=buttonElement.closest('form'),c=state.data.clients.find(c=>c.id===buttonElement.dataset.client);await copy(form.elements.subject.value+'\n\n'+form.elements.body.value+'\n\nIhr persönliches Kundenportal:\n'+portalUrl(c));}
  if(action==='review-task'){state.client=await api('/api/clients/'+state.client.id+'/review','POST',{taskId:id,status:buttonElement.dataset.status});await refresh();toast(buttonElement.dataset.status==='approved'?'Anforderung freigegeben.':'Anforderung erneut geöffnet.');}
  if(action==='new-task')dialog('Anforderung ergänzen','<form data-form="task"><label>Titel<input name="title" required maxlength="120" placeholder="Was wird benötigt?"></label><label>Beschreibung<textarea name="description" maxlength="500" rows="3"></textarea></label><label>Art<select name="type"><option value="file">Dokument oder Bild</option><option value="confirmation">Bestätigung</option></select></label><div class="form-footer"><button class="btn primary" type="submit">Anforderung hinzufügen</button></div></form>');
  if(action==='kickoff')kickoffDialog();
  if(action==='complete'){await api('/api/clients/'+state.client.id+'/status','POST',{status:buttonElement.dataset.status});await refresh();toast(buttonElement.dataset.status==='completed'?'Onboarding abgeschlossen.':'Onboarding wieder geöffnet.');}
  if(action==='confirm-task'){state.portal=await api('/api/portal/'+state.portalToken+'/confirm','POST',{taskId:id});renderPortal();toast('Bestätigung eingereicht. Das Team prüft sie.');}
  if(action==='retry')await initialize();
}
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action]');if(!target||target.disabled)return;
  target.disabled=true;
  try {await handleAction(target);} catch(error){toast(error.message,true);} finally{target.disabled=false;}
});
document.addEventListener('input',event=>{
  if(event.target.id!=='client-search')return;
  state.search=event.target.value;
  const list=state.data.clients.filter(c=>(state.filter==='all'||c.status===state.filter)&&(c.company+' '+c.name+' '+c.project).toLowerCase().includes(state.search.toLowerCase()));
  $('#client-list').innerHTML=clientTable(list);
});
document.addEventListener('change',async event=>{
  const input=event.target;if(!input.dataset.uploadTask||!input.files?.[0])return;
  const file=input.files[0],label=input.closest('label');
  if(file.size>5*1024*1024){toast('Dateien dürfen maximal 5 MB groß sein.',true);input.value='';return;}
  input.disabled=true;label.classList.add('busy');toast('Datei wird hochgeladen …');
  try {
    const content=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Datei konnte nicht gelesen werden.'));reader.readAsDataURL(file);});
    const base=state.portalToken?'/api/portal/'+state.portalToken:'/api/clients/'+state.client.id;
    await api(base+'/upload','POST',{taskId:input.dataset.uploadTask,name:file.name,content});
    if(state.portalToken)await refreshPortal();else await refresh();
    toast('Datei gespeichert und zur Prüfung eingereicht.');
  } catch(error){toast(error.message,true);} finally{input.disabled=false;input.value='';label.classList.remove('busy');}
});
document.addEventListener('submit',async event=>{
  const form=event.target;if(!form.dataset.form)return;event.preventDefault();
  const data=Object.fromEntries(new FormData(form)),submitter=event.submitter,send=submitter?.value==='send',kind=form.dataset.form;
  const buttons=[...form.querySelectorAll('button')],previous=buttons.map(b=>b.disabled);
  buttons.forEach(b=>b.disabled=true);const oldText=submitter?.innerHTML;if(submitter)submitter.textContent=kind==='client'?'Plan wird erstellt …':'Wird gespeichert …';
  try {
    if(kind==='login'){await api('/api/login','POST',data);await refresh();}
    if(kind==='client'){const client=await api('/api/clients','POST',data);$('#modal').close();state.data=await api('/api/overview');await openClient(client.id);toast('Kunde, Checkliste und Willkommensentwurf angelegt.');}
    if(kind==='message'){await api('/api/messages/'+form.dataset.id,'PATCH',data);if(send)await api('/api/messages/'+form.dataset.id+'/send','POST',{});$('#modal').close();await refresh();toast(send?'Versand vom E-Mail-Dienst bestätigt.':'Entwurf gespeichert.');}
    if(kind==='task'){await api('/api/clients/'+state.client.id+'/tasks','POST',data);$('#modal').close();await refresh();toast('Anforderung ergänzt.');}
    if(kind==='kickoff'){await api('/api/clients/'+state.client.id+'/kickoff','POST',{when:new Date(data.when).toISOString()});$('#modal').close();await refresh();toast('Kickoff bestätigt. Kalenderdatei steht bereit.');}
    if(kind==='portal-kickoff'){await api('/api/portal/'+state.portalToken+'/kickoff','POST',{when:new Date(data.when).toISOString()});await refreshPortal();toast('Wunschtermin an das Team übermittelt.');}
    if(kind==='portal-note'){await api('/api/portal/'+state.portalToken+'/note','POST',data);await refreshPortal();toast('Hinweis gespeichert.');}
  } catch(error){formError(form,error.message);}
  finally {buttons.forEach((b,i)=>b.disabled=previous[i]);if(submitter)submitter.innerHTML=oldText;}
});
async function initialize(){
  try {
    if(state.portalToken){if(!/^[a-f0-9]{64}$/.test(state.portalToken))throw new Error('Dieser Portal-Link ist ungültig. Bitte frage dein Projektteam nach einem neuen Link.');await refreshPortal();return;}
    const session=await api('/api/session');if(session.authenticated)await refresh();else renderLogin();
  } catch(error){$('#app').innerHTML='<main class="error-page">'+brand()+'<h1>Hier geht es gerade nicht weiter.</h1><p>'+e(error.message)+'</p>'+button('Erneut versuchen','retry','primary')+'</main>';}
}
initialize();
