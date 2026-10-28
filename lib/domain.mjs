import { randomUUID } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function required(value, label, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new HttpError(400, label + ' fehlt oder ist zu lang.');
  return value.trim();
}
export function optional(value, max = 2000) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.length > max) throw new HttpError(400, 'Ungültiger oder zu langer Text.');
  return value.trim();
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)
    throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  return value;
}
export function clientInput(data) {
  const email = required(data.email, 'E-Mail-Adresse', 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Die E-Mail-Adresse ist ungültig.');
  return {
    name: required(data.name, 'Kontaktperson', 120), company: required(data.company, 'Unternehmen', 160),
    email, project: required(data.project, 'Projekt', 160),
    sector: data.sector === 'agency' ? 'agency' : 'construction',
    notes: optional(data.notes, 4000), dueDate: validDate(data.dueDate)
  };
}
export function templatePlan(client, agency) {
  const tasks = client.sector === 'agency'
    ? [
      {title:'Projektbriefing', description:'Ziele, Zielgruppe und gewünschte Leistungen als PDF hochladen.', type:'file'},
      {title:'Markenunterlagen', description:'Logo oder vorhandene Gestaltungsrichtlinien als PDF oder Bild bereitstellen.', type:'file'},
      {title:'Ansprechpartner bestätigen', description:'Bestätigen Sie, dass Sie für Rückfragen und Freigaben zuständig sind.', type:'confirmation'},
    ]
    : [
      {title:'Projektunterlagen & Pläne', description:'Vorhandene Grundrisse oder Projektpläne als PDF oder Bild hochladen.', type:'file'},
      {title:'Fotos vom Projektort', description:'Aktuelle Fotos zur Vorbereitung des Projekts bereitstellen.', type:'file'},
      {title:'Rahmenbedingungen bestätigen', description:'Bestätigen Sie, dass Ihre Projektangaben aktuell sind. Rückfragen können Sie im Kommentarfeld ergänzen.', type:'confirmation'},
    ];
  return {
    source:'template', summary:'Wir sammeln die wichtigsten Informationen für ' + client.project + ' und bereiten anschließend den gemeinsamen Kickoff vor.',
    subject:'Willkommen – ' + client.project,
    body:'Hallo ' + client.name + ',\n\nherzlich willkommen! Wir freuen uns auf die Zusammenarbeit mit ' + client.company +
      '. Für „' + client.project + '“ haben wir Ihre nächsten Schritte im Kundenportal vorbereitet.\n\nBitte stellen Sie die angefragten Unterlagen bis zum ' +
      client.dueDate + ' bereit. Im Portal können Sie auch einen Wunschtermin für den Kickoff angeben.\n\nBei Fragen antworten Sie einfach auf diese Nachricht.\n\nViele Grüße\n' + agency,
    tasks
  };
}
export function validatePlan(plan) {
  if (!plan || !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > 10)
    throw new HttpError(502, 'Der KI-Dienst hat keinen gültigen Plan geliefert.');
  try {
    return {
      source:'ai', summary:required(plan.summary,'Zusammenfassung',1500),
      subject:required(plan.subject,'Betreff',200), body:required(plan.body,'Nachricht',6000),
      tasks:plan.tasks.map(t=>({title:required(t.title,'Aufgabe',120), description:required(t.description,'Beschreibung',500),
        type:t.type === 'file' ? 'file' : t.type === 'confirmation' ? 'confirmation' : (()=>{throw new Error('type');})()}))
    };
  } catch { throw new HttpError(502, 'Der KI-Dienst hat einen unvollständigen Plan geliefert. Bitte erneut versuchen.'); }
}
export function progress(tasks) { return tasks.length ? Math.round(tasks.filter(t=>t.status==='approved').length / tasks.length * 100) : 0; }
export function phase(client, tasks) {
  if (client.status==='completed') return 'Abgeschlossen';
  if (tasks.length && tasks.every(t=>t.status==='approved')) return client.kickoffAt ? 'Startklar' : 'Kickoff planen';
  if (tasks.some(t=>t.status==='uploaded')) return 'Unterlagen prüfen';
  return 'Unterlagen offen';
}
export function reminderBody(client, tasks, agency) {
  return 'Hallo ' + client.name + ',\n\nfür „' + client.project + '“ fehlen uns noch folgende Angaben:\n\n' +
    tasks.filter(t=>t.status==='missing').map(t=>'• '+t.title).join('\n') +
    '\n\nBitte ergänzen Sie diese in Ihrem Kundenportal. Wenn Sie mehr Zeit benötigen, geben Sie uns kurz Bescheid.\n\nVielen Dank!\n' + agency;
}
export function calendarEvent(client, agency) {
  if (!client.kickoffAt) throw new HttpError(400,'Noch kein Kickoff bestätigt.');
  const escape = s=>String(s).replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;').replace(/\r/g,'');
  const date = s=>new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Onboard Studio//DE','CALSCALE:GREGORIAN','BEGIN:VEVENT',
    'UID:'+client.id+'@onboard.local','DTSTAMP:'+date(Date.now()),'DTSTART:'+date(client.kickoffAt),
    'DTEND:'+date(Date.parse(client.kickoffAt)+30*60000),'SUMMARY:'+escape('Kickoff · '+client.project),
    'DESCRIPTION:'+escape('Kickoff mit '+client.company+' und '+agency+'. Dauer: 30 Minuten.'),
    'END:VEVENT','END:VCALENDAR',''];
  return lines.map(line=>{let folded='',length=0;for(const ch of line){const bytes=Buffer.byteLength(ch);if(length+bytes>75){folded+='\r\n ';length=1;}folded+=ch;length+=bytes;}return folded;}).join('\r\n');
}
export function inspectUpload(data) {
  const name=required(data.name,'Dateiname',180).replace(/[\/\\\r\n\0]/g,'_');
  const raw=required(data.content,'Datei',7_000_000);
  if(!/^[A-Za-z0-9+/]*={0,2}$/.test(raw) || raw.length%4!==0) throw new HttpError(400,'Ungültige Datei.');
  const buffer=Buffer.from(raw,'base64');
  if(!buffer.length || buffer.length>5*1024*1024) throw new HttpError(400,'Dateien dürfen maximal 5 MB groß sein.');
  const pdf=buffer.subarray(0,5).toString()==='%PDF-';
  const png=buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpg=buffer[0]===255 && buffer[1]===216 && buffer[2]===255;
  const mime=pdf?'application/pdf':png?'image/png':jpg?'image/jpeg':null;
  if(!mime) throw new HttpError(400,'Bitte eine PDF-, PNG- oder JPEG-Datei auswählen.');
  return {id:randomUUID(),name,mime,buffer,size:buffer.length};
}
