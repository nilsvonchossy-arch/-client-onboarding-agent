import http from 'node:http';
import { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { database, transaction } from './lib/database.mjs';
import { HttpError, clientInput, optional, required, progress, phase, reminderBody, calendarEvent, inspectUpload, templatePlan } from './lib/domain.mjs';
import { createPlan, deliver } from './lib/providers.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const now=()=>new Date().toISOString();
const hash=s=>createHash('sha256').update(s).digest('hex');
const token=()=>randomBytes(32).toString('hex');
const dateTime=value=>{
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\dT/.test(value) || !Number.isFinite(Date.parse(value)))
    throw new HttpError(400,'Bitte Datum und Uhrzeit angeben.');
  if(Date.parse(value)<Date.now()) throw new HttpError(400,'Der Termin muss in der Zukunft liegen.');
  return new Date(value).toISOString();
};

export function createApplication(options={}) {
  const config={
    password:process.env.ADMIN_PASSWORD||'', directory:resolve(process.env.DATA_DIR||join(here,'data')),
    agency:process.env.AGENCY_NAME||'Onboard Studio', publicUrl:process.env.PUBLIC_URL||'',
    aiKey:process.env.OPENAI_API_KEY||'', aiModel:process.env.OPENAI_MODEL||'gpt-4.1-mini',
    mailKey:process.env.RESEND_API_KEY||'', mailFrom:process.env.MAIL_FROM||'',
    cookieSecure:process.env.COOKIE_SECURE==='true', ...options
  };
  if(config.password.length<12) throw new Error('ADMIN_PASSWORD muss mindestens 12 Zeichen lang sein. Bitte .env konfigurieren.');
  if(config.publicUrl) {
    const parsed=new URL(config.publicUrl);
    if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password)
      throw new Error('PUBLIC_URL muss eine HTTP(S)-Adresse ohne Zugangsdaten sein.');
    config.publicUrl=parsed.origin;
    if(parsed.protocol==='https:') config.cookieSecure=true;
  }
  const db=database(config.directory);
  const passwordSalt=randomBytes(16);
  const passwordHash=scryptSync(config.password,passwordSalt,32);
  const attempts=new Map();
  const sql=(query,...args)=>db.prepare(query).all(...args);
  const one=(query,...args)=>db.prepare(query).get(...args);
  const exec=(query,...args)=>db.prepare(query).run(...args);
  const activity=(clientId,title)=>exec('INSERT INTO activities VALUES (?,?,?,?)',randomUUID(),clientId,title,now());
  const tasksFor=id=>sql('SELECT * FROM tasks WHERE clientId=? ORDER BY position',id);
  const documentsFor=id=>sql('SELECT id,taskId,name,mime,size,createdAt FROM documents WHERE clientId=? ORDER BY createdAt DESC',id);
  const clientFor=id=>{
    const value=one('SELECT * FROM clients WHERE id=?',id);
    if(!value) throw new HttpError(404,'Kunde nicht gefunden.');
    return value;
  };
  const detail=id=>{
    const client=clientFor(id), tasks=tasksFor(id);
    return {...client,tasks,documents:documentsFor(id),progress:progress(tasks),phase:phase(client,tasks),
      messages:sql('SELECT * FROM messages WHERE clientId=? ORDER BY createdAt DESC',id),
      activities:sql('SELECT * FROM activities WHERE clientId=? ORDER BY createdAt DESC LIMIT 40',id)};
  };
  function draft(client,kind,subject,body,key,snapshot='') {
    const id=randomUUID();
    const result=exec('INSERT OR IGNORE INTO messages (id,clientId,kind,subject,body,createdAt,dedupeKey,taskSnapshot) VALUES (?,?,?,?,?,?,?,?)',
      id,client.id,kind,subject,body,now(),key,snapshot);
    return Number(result.changes);
  }
  function insertClient(input,plan,isDemo=false) {
    const id=randomUUID(), client={...input,id};
    transaction(db,()=>{
      exec('INSERT INTO clients (id,name,company,email,project,sector,notes,dueDate,createdAt,summary,planSource,portalToken,isDemo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,input.name,input.company,input.email,input.project,input.sector,input.notes,input.dueDate,now(),plan.summary,plan.source,token(),isDemo?1:0);
      for(const [index,task] of plan.tasks.entries())
        exec('INSERT INTO tasks (id,clientId,title,description,type,position) VALUES (?,?,?,?,?,?)',randomUUID(),id,task.title,task.description,task.type,index);
      draft(client,'welcome',plan.subject,plan.body,id+':welcome');
      activity(id,(isDemo?'Beispielkunde angelegt. ':'Kunde angelegt. ')+(plan.source==='ai'?'KI-Plan erstellt.':'Vorlagenplan erstellt.'));
    });
    return detail(id);
  }
  function runAgent() {
    let created=0;
    transaction(db,()=>{
      for(const client of sql("SELECT * FROM clients WHERE status='active'")) {
        const tasks=tasksFor(client.id),missing=tasks.filter(t=>t.status==='missing');
        const pending=one("SELECT * FROM messages WHERE clientId=? AND kind='reminder' AND state IN ('draft','sending','uncertain')",client.id);
        if(!missing.length) {
          if(pending?.state==='draft') exec("UPDATE messages SET state='obsolete',error='Keine offenen Anforderungen mehr.' WHERE id=?",pending.id);
          continue;
        }
        if(client.dueDate>now().slice(0,10)) continue;
        const snapshot=missing.map(t=>t.id).sort().join(',');
        if(pending) {
          if(pending.state==='draft' && pending.taskSnapshot!==snapshot) {
            exec("UPDATE messages SET body=?,taskSnapshot=? WHERE id=?",reminderBody(client,tasks,config.agency),snapshot,pending.id);
            activity(client.id,'Agent hat den Erinnerungsentwurf an die offenen Anforderungen angepasst.');
            created++;
          }
          continue;
        }
        const last=one("SELECT sentAt FROM messages WHERE clientId=? AND kind='reminder' AND state='sent' ORDER BY sentAt DESC LIMIT 1",client.id);
        if(last && Date.now()-Date.parse(last.sentAt)<3*86400000) continue;
        const count=draft(client,'reminder','Noch offene Unterlagen · '+client.project,reminderBody(client,tasks,config.agency),client.id+':reminder:'+now().slice(0,10),snapshot);
        created+=count;
        if(count) activity(client.id,'Agent hat eine Erinnerung zur Prüfung vorbereitet.');
      }
    });
    return created;
  }
  async function upload(client,taskId,data) {
    if(client.status==='completed') throw new HttpError(409,'Dieses Onboarding ist abgeschlossen.');
    const task=one('SELECT * FROM tasks WHERE id=? AND clientId=?',taskId,client.id);
    if(!task || task.type!=='file') throw new HttpError(400,'Keine passende Dokumentenanforderung.');
    const existing=one('SELECT COUNT(*) AS total FROM documents WHERE clientId=?',client.id).total;
    if(existing>=50) throw new HttpError(400,'Das Limit von 50 Dateien pro Kunde ist erreicht.');
    const file=inspectUpload(data), path=join(config.directory,'uploads',file.id);
    await mkdir(dirname(path),{recursive:true,mode:0o700});
    await writeFile(path,file.buffer,{mode:0o600,flag:'wx'});
    try {
      transaction(db,()=>{
        if(clientFor(client.id).status==='completed') throw new HttpError(409,'Dieses Onboarding wurde inzwischen abgeschlossen.');
        exec('INSERT INTO documents VALUES (?,?,?,?,?,?,?)',file.id,client.id,task.id,file.name,file.mime,file.size,now());
        exec("UPDATE tasks SET status='uploaded' WHERE id=?",task.id);
        activity(client.id,'Datei hochgeladen: '+file.name);
      });
    } catch(error) { await unlink(path).catch(()=>{}); throw error; }
    return {id:file.id,name:file.name};
  }
  function cookie(res,value,maxAge=43200) {
    res.setHeader('Set-Cookie','onboard_session='+value+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(config.cookieSecure?'; Secure':''));
  }
  function isAuthenticated(req) {
    const match=req.headers.cookie?.match(/(?:^|;\s*)onboard_session=([a-f0-9]{64})(?:;|$)/);
    return match && !!one('SELECT tokenHash FROM sessions WHERE tokenHash=? AND expiresAt>?',hash(match[1]),Date.now());
  }
  function base(req) { return config.publicUrl || 'http://'+req.headers.host; }
  function json(res,status,value) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  }
  async function body(req) {
    if(!String(req.headers['content-type']||'').startsWith('application/json')) throw new HttpError(415,'JSON erwartet.');
    let size=0; const chunks=[];
    for await(const chunk of req) {
      size+=chunk.length;
      if(size>7_200_000) throw new HttpError(413,'Die Anfrage ist zu groß.');
      chunks.push(chunk);
    }
    try { const data=JSON.parse(Buffer.concat(chunks).toString()); if(!data || Array.isArray(data) || typeof data!=='object') throw new Error(); return data; }
    catch { throw new HttpError(400,'Ungültige Anfrage.'); }
  }
  async function download(res,id,clientId) {
    const document=one('SELECT * FROM documents WHERE id=? AND clientId=?',id,clientId);
    if(!document) throw new HttpError(404,'Datei nicht gefunden.');
    const buffer=await readFile(join(config.directory,'uploads',document.id));
    res.writeHead(200,{'Content-Type':document.mime,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(document.name).replace(/'/g,'%27'),'Cache-Control':'no-store'});
    res.end(buffer);
  }
  function portalData(client) {
    const tasks=tasksFor(client.id);
    return {agency:config.agency,id:client.id,name:client.name,company:client.company,project:client.project,
      dueDate:client.dueDate,summary:client.summary,status:client.status,planSource:client.planSource,
      kickoffAt:client.kickoffAt,kickoffRequested:client.kickoffRequested,portalNote:client.portalNote,
      tasks,documents:documentsFor(client.id),progress:progress(tasks),phase:phase(client,tasks)};
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url=new URL(req.url,'http://localhost'), path=url.pathname, method=req.method;
      if(!['GET','HEAD','POST','PATCH'].includes(method)) throw new HttpError(405,'Methode nicht erlaubt.');
      if(method!=='GET' && method!=='HEAD' && req.headers.origin && req.headers.origin!==new URL(base(req)).origin)
        throw new HttpError(403,'Anfrage von einer fremden Website abgelehnt.');
      if(path==='/api/health' && method==='GET') return json(res,200,{ok:true});
      if(path==='/api/session' && method==='GET')
        return json(res,200,{authenticated:!!isAuthenticated(req),agency:config.agency});
      if(path==='/api/login' && method==='POST') {
        const address=req.socket.remoteAddress||'local', limit=attempts.get(address);
        if(limit && limit.until>Date.now() && limit.count>=10) throw new HttpError(429,'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.');
        const data=await body(req), value=required(data.password,'Passwort',1024);
        if(attempts.size>10000) attempts.clear();
        attempts.set(address,{count:limit?.until>Date.now()?limit.count+1:1,until:limit?.until>Date.now()?limit.until:Date.now()+900000});
        if(!timingSafeEqual(scryptSync(value,passwordSalt,32),passwordHash)) throw new HttpError(401,'Das Passwort ist nicht korrekt.');
        attempts.delete(address);
        exec('DELETE FROM sessions WHERE expiresAt<=?',Date.now());
        const session=token(); exec('INSERT INTO sessions VALUES (?,?)',hash(session),Date.now()+43200000);
        cookie(res,session); return json(res,200,{ok:true});
      }
      if(path==='/api/logout' && method==='POST') {
        const match=req.headers.cookie?.match(/(?:^|;\s*)onboard_session=([a-f0-9]{64})(?:;|$)/);
        if(match) exec('DELETE FROM sessions WHERE tokenHash=?',hash(match[1]));
        cookie(res,'',0); return json(res,200,{ok:true});
      }
      const portal=path.match(/^\/api\/portal\/([a-f0-9]{64})(?:\/(.*))?$/);
      if(portal) {
        const client=one('SELECT * FROM clients WHERE portalToken=?',portal[1]);
        if(!client) throw new HttpError(404,'Dieser Portal-Link ist ungültig.');
        const action=portal[2]||'';
        if(!action && method==='GET') return json(res,200,portalData(client));
        if(action.startsWith('documents/') && method==='GET') return await download(res,action.split('/')[1],client.id);
        if(action==='calendar' && method==='GET') {
          const calendar=calendarEvent(client,config.agency);
          res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename=kickoff.ics','Cache-Control':'no-store'});
          return res.end(calendar);
        }
        if(client.status==='completed') throw new HttpError(409,'Dieses Onboarding ist abgeschlossen.');
        if(action==='upload' && method==='POST') {
          const data=await body(req); await upload(client,data.taskId,data); return json(res,201,portalData(clientFor(client.id)));
        }
        if(action==='confirm' && method==='POST') {
          const data=await body(req),task=one("SELECT * FROM tasks WHERE id=? AND clientId=? AND type='confirmation'",data.taskId||'',client.id);
          if(!task) throw new HttpError(404,'Aufgabe nicht gefunden.');
          if(task.status==='missing') transaction(db,()=>{
            exec("UPDATE tasks SET status='uploaded' WHERE id=?",task.id);
            activity(client.id,'Kunde hat bestätigt: '+task.title);
          });
          return json(res,200,portalData(clientFor(client.id)));
        }
        if(action==='note' && method==='POST') {
          const data=await body(req),note=optional(data.note,2000);
          exec('UPDATE clients SET portalNote=? WHERE id=?',note,client.id);
          activity(client.id,'Kundenhinweis aktualisiert.');
          return json(res,200,portalData(clientFor(client.id)));
        }
        if(action==='kickoff' && method==='POST') {
          const data=await body(req);
          if(client.kickoffAt) throw new HttpError(409,'Ein Termin wurde bereits bestätigt. Bitte kontaktieren Sie das Team.');
          const when=dateTime(data.when);
          exec('UPDATE clients SET kickoffRequested=? WHERE id=?',when,client.id);
          activity(client.id,'Kunde hat einen Kickoff-Wunschtermin angegeben.');
          return json(res,200,portalData(clientFor(client.id)));
        }
        throw new HttpError(404,'Nicht gefunden.');
      }
      if(path.startsWith('/api/')) {
        if(!isAuthenticated(req)) throw new HttpError(401,'Bitte anmelden.');
        if(path==='/api/overview' && method==='GET') {
          const clients=sql('SELECT * FROM clients ORDER BY createdAt DESC').map(c=>{
            const tasks=tasksFor(c.id);
            return {...c,progress:progress(tasks),phase:phase(c,tasks),taskCount:tasks.length,
              doneCount:tasks.filter(t=>t.status==='approved').length,reviewCount:tasks.filter(t=>t.status==='uploaded').length};
          });
          return json(res,200,{clients,agency:config.agency,
            messages:sql('SELECT m.*, c.company,c.email,c.isDemo FROM messages m JOIN clients c ON c.id=m.clientId ORDER BY m.createdAt DESC'),
            activities:sql('SELECT a.*,c.company FROM activities a LEFT JOIN clients c ON c.id=a.clientId ORDER BY a.createdAt DESC LIMIT 30'),
            integrations:{ai:!!config.aiKey,model:config.aiKey?config.aiModel:null,email:!!(config.mailKey&&config.mailFrom)},
            publicUrl:base(req)});
        }
        if(path==='/api/clients' && method==='POST') {
          const input=clientInput(await body(req));
          const plan=await createPlan(input,config);
          return json(res,201,insertClient(input,plan));
        }
        if(path==='/api/demo' && method==='POST') {
          if(one('SELECT id FROM clients LIMIT 1')) throw new HttpError(409,'Beispiele können nur in einem leeren Arbeitsbereich angelegt werden.');
          const date=new Date(); date.setDate(date.getDate()-2);
          const seeds=[
            {name:'Anna Berger',company:'Berger & Partner',email:'anna@berger.example',project:'Umbau Stadtvilla',sector:'construction',notes:'Beispieldaten – keine echten Kunden.',dueDate:date.toISOString().slice(0,10)},
            {name:'David Weber',company:'Studio Nord',email:'david@studionord.example',project:'Neuer Markenauftritt',sector:'agency',notes:'Beispieldaten – keine echten Kunden.',dueDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10)},
            {name:'Mia Hoffmann',company:'Hoffmann Immobilien',email:'mia@hoffmann.example',project:'Sanierung Büroetage',sector:'construction',notes:'Beispieldaten – keine echten Kunden.',dueDate:new Date(Date.now()+5*86400000).toISOString().slice(0,10)}
          ];
          for(const seed of seeds) insertClient(seed,templatePlan(seed,config.agency),true);
          return json(res,201,{ok:true});
        }
        if(path==='/api/agent/run' && method==='POST') return json(res,200,{created:runAgent()});
        const clientMatch=path.match(/^\/api\/clients\/([^/]+)(?:\/(.*))?$/);
        if(clientMatch) {
          const client=clientFor(clientMatch[1]),action=clientMatch[2]||'';
          if(!action && method==='GET') return json(res,200,detail(client.id));
          if(action.startsWith('documents/') && method==='GET') return await download(res,action.split('/')[1],client.id);
          if(action==='calendar' && method==='GET') {
            const data=calendarEvent(client,config.agency);
            res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename=kickoff.ics','Cache-Control':'no-store'});
            return res.end(data);
          }
          if(action==='status' && method==='POST') {
            const data=await body(req);
            if(!['active','completed'].includes(data.status)) throw new HttpError(400,'Ungültiger Status.');
            if(data.status==='completed' && (progress(tasksFor(client.id))!==100 || !client.kickoffAt))
              throw new HttpError(409,'Bitte zuerst alle Anforderungen prüfen und einen Kickoff bestätigen.');
            transaction(db,()=>{
              exec('UPDATE clients SET status=? WHERE id=?',data.status,client.id);
              activity(client.id,data.status==='completed'?'Onboarding abgeschlossen.':'Onboarding wieder geöffnet.');
            });
            return json(res,200,detail(client.id));
          }
          if(action==='rotate-portal' && method==='POST') {
            exec('UPDATE clients SET portalToken=? WHERE id=?',token(),client.id);
            activity(client.id,'Portal-Link erneuert. Vorheriger Link ist ungültig.');
            return json(res,200,detail(client.id));
          }
          if(client.status==='completed' && method!=='GET') throw new HttpError(409,'Bitte das Onboarding zuerst wieder öffnen.');
          if(action==='tasks' && method==='POST') {
            const data=await body(req),title=required(data.title,'Anforderung',120),description=optional(data.description,500);
            if(tasksFor(client.id).length>=30) throw new HttpError(400,'Maximal 30 Anforderungen pro Kunde.');
            if(!['file','confirmation'].includes(data.type)) throw new HttpError(400,'Ungültiger Aufgabentyp.');
            exec('INSERT INTO tasks (id,clientId,title,description,type,position) VALUES (?,?,?,?,?,?)',
              randomUUID(),client.id,title,description,data.type,tasksFor(client.id).length);
            activity(client.id,'Anforderung ergänzt: '+title);
            return json(res,201,detail(client.id));
          }
          if(action==='review' && method==='POST') {
            const data=await body(req),task=one('SELECT * FROM tasks WHERE id=? AND clientId=?',data.taskId||'',client.id);
            if(!task) throw new HttpError(404,'Aufgabe nicht gefunden.');
            if(!['approved','missing'].includes(data.status)) throw new HttpError(400,'Ungültiger Status.');
            if(data.status==='approved' && task.status!=='uploaded') throw new HttpError(409,'Die Anforderung muss zuerst eingereicht werden.');
            transaction(db,()=>{
              exec('UPDATE tasks SET status=? WHERE id=?',data.status,task.id);
              activity(client.id,(data.status==='approved'?'Geprüft und freigegeben: ':'Erneut angefordert: ')+task.title);
            });
            return json(res,200,detail(client.id));
          }
          if(action==='upload' && method==='POST') {
            const data=await body(req); await upload(client,data.taskId,data); return json(res,201,detail(client.id));
          }
          if(action==='kickoff' && method==='POST') {
            const data=await body(req),when=dateTime(data.when);
            if(progress(tasksFor(client.id))!==100) throw new HttpError(409,'Bitte vor der Bestätigung alle Anforderungen freigeben.');
            transaction(db,()=>{
              exec('UPDATE clients SET kickoffAt=?,kickoffRequested=NULL WHERE id=?',when,client.id);
              activity(client.id,'Kickoff bestätigt. Kalenderdatei steht bereit.');
            });
            return json(res,200,detail(client.id));
          }
        }
        const messageMatch=path.match(/^\/api\/messages\/([^/]+)(?:\/(send))?$/);
        if(messageMatch) {
          const message=one('SELECT * FROM messages WHERE id=?',messageMatch[1]);
          if(!message) throw new HttpError(404,'Nachricht nicht gefunden.');
          if(method==='PATCH' && !messageMatch[2]) {
            const data=await body(req),subject=required(data.subject,'Betreff',200),text=required(data.body,'Nachricht',6000);
            const result=exec("UPDATE messages SET subject=?,body=? WHERE id=? AND state='draft'",subject,text,message.id);
            if(!result.changes) throw new HttpError(409,'Nur Entwürfe können bearbeitet werden.');
            return json(res,200,{ok:true});
          }
          if(method==='POST' && messageMatch[2]==='send') {
            const client=clientFor(message.clientId);
            if(message.state==='sent') return json(res,200,{ok:true,alreadySent:true});
            if(client.status==='completed') throw new HttpError(409,'Dieses Onboarding ist abgeschlossen. Es werden keine weiteren Nachrichten versandt.');
            if(message.kind==='reminder') {
              const missing=tasksFor(client.id).filter(t=>t.status==='missing');
              if(!missing.length || missing.map(t=>t.id).sort().join(',')!==message.taskSnapshot)
                throw new HttpError(409,'Die Anforderungen haben sich geändert. Bitte den Agentenlauf erneut starten und den aktualisierten Entwurf prüfen.');
            }
            if(!config.mailKey||!config.mailFrom) throw new HttpError(409,'E-Mail-Versand ist noch nicht eingerichtet.');
            if(client.isDemo) throw new HttpError(400,'Beispielnachrichten werden nicht versendet.');
            const claimed=exec("UPDATE messages SET state='sending' WHERE id=? AND state='draft'",message.id);
            if(!claimed.changes) throw new HttpError(409,'Dieser Versand wurde bereits gestartet. Bitte den Versandstatus prüfen.');
            try {
              const providerId=await deliver(message,client,config,base(req)+'/?portal='+client.portalToken);
              transaction(db,()=>{
                exec("UPDATE messages SET state='sent',sentAt=?,providerId=?,error=NULL WHERE id=?",now(),providerId,message.id);
                activity(client.id,'E-Mail-Versand vom Anbieter bestätigt: '+message.subject);
              });
              return json(res,200,{ok:true});
            } catch(error) {
              exec("UPDATE messages SET state='uncertain',error=? WHERE id=?",error instanceof HttpError?error.message:'Versandstatus unklar.',message.id);
              throw error;
            }
          }
        }
        throw new HttpError(404,'Nicht gefunden.');
      }
      const publicFiles={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/favicon.svg':'favicon.svg'};
      if(!publicFiles[path] || !['GET','HEAD'].includes(method)) throw new HttpError(404,'Nicht gefunden.');
      const contents=await readFile(join(here,'public',publicFiles[path]));
      const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml'};
      res.writeHead(200,{'Content-Type':types[publicFiles[path].split('.').pop()],'Cache-Control':'no-cache'});
      res.end(method==='HEAD'?undefined:contents);
    } catch(error) {
      if(!res.headersSent) json(res,error instanceof HttpError?error.status:500,{error:error instanceof HttpError?error.message:'Die Anfrage konnte nicht verarbeitet werden. Bitte erneut versuchen.'});
      else res.end();
    }
  });
  // Interrupted sends stay uncertain: never automatically retry and risk double delivery.
  exec("UPDATE messages SET state='uncertain',error='Serverneustart während des Versands. Bitte Status beim Anbieter prüfen.' WHERE state='sending'");
  let timer;
  const startScheduler=()=>{
    timer=setInterval(()=>{try {runAgent();exec('DELETE FROM sessions WHERE expiresAt<=?',Date.now());} catch {console.error('Reminder draft generation failed.');}},15*60*1000);
    timer.unref();
  };
  return {server,db,runAgent,startScheduler,close:()=>new Promise((resolveClose,reject)=>{
    clearInterval(timer); server.close(error=>{db.close();error?reject(error):resolveClose();});server.closeIdleConnections();
  })};
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  try {
    const app=createApplication(),port=Number(process.env.PORT||3000),host=process.env.HOST||'127.0.0.1';
    app.server.listen(port,host,()=>{console.log('Onboarding workspace listening on '+host+':'+port);app.startScheduler();});
    const stop=()=>app.close().then(()=>process.exit(0)).catch(()=>process.exit(1));
    process.once('SIGTERM',stop);process.once('SIGINT',stop);
  } catch(error) { console.error(error.message);process.exitCode=1; }
}
