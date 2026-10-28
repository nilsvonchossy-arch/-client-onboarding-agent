import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createApplication} from '../server.mjs';

const password='integration-password-123';
const sample=(extra={})=>({name:'Anna Berger',company:'Acme',email:'anna@example.com',project:'Stadtvilla',sector:'construction',
  notes:'Interne Kalkulation – NICHT im Portal',dueDate:new Date().toISOString().slice(0,10),...extra});

async function fixture(t,options={}) {
  const directory=await mkdtemp(join(tmpdir(),'onboard-test-'));
  let app,cookie='',base;
  const open=async()=>{
    app=createApplication({directory,password,publicUrl:'',cookieSecure:false,aiKey:'',mailKey:'',mailFrom:'',...options});
    app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    base='http://127.0.0.1:'+app.server.address().port;
  };
  await open();
  t.after(async()=>{await app.close();await rm(directory,{recursive:true,force:true});});
  const request=async(path,{method='GET',data,auth=true,origin}={})=>{
    const response=await fetch(base+path,{method,headers:{
      ...(data!==undefined?{'Content-Type':'application/json'}:{}),...(auth&&cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})
    },body:data===undefined?undefined:JSON.stringify(data)});
    const value=(response.headers.get('content-type')||'').includes('application/json')?await response.json():await response.text();
    return {status:response.status,data:value,response};
  };
  const login=async()=>{
    const result=await request('/api/login',{method:'POST',data:{password}});
    assert.equal(result.status,200);
    cookie=result.response.headers.get('set-cookie').split(';')[0];
  };
  return {request,login,restart:async()=>{await app.close();await open();}};
}

test('admin auth, origin checks and invalid portal links',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/overview')).status,401);
  assert.equal((await f.request('/api/login',{method:'POST',data:{password:'incorrect'}})).status,401);
  await f.login();
  assert.equal((await f.request('/api/overview')).status,200);
  assert.equal((await f.request('/api/clients',{method:'POST',data:sample(),origin:'https://evil.example'})).status,403);
  assert.equal((await f.request('/api/portal/'+'f'.repeat(64),{auth:false})).status,404);
  await f.request('/api/logout',{method:'POST',data:{}});
  assert.equal((await f.request('/api/overview')).status,401);
});

test('complete onboarding: portal uploads, owner review, kickoff and restart persistence',async t=>{
  const f=await fixture(t);await f.login();
  const created=await f.request('/api/clients',{method:'POST',data:sample()});
  assert.equal(created.status,201);
  let client=created.data;
  const portal='/api/portal/'+client.portalToken;
  const visible=await f.request(portal,{auth:false});
  assert.equal(visible.status,200);
  assert.ok(!JSON.stringify(visible.data).includes('Interne Kalkulation'));
  assert.equal(visible.data.notes,undefined);
  assert.equal(visible.data.messages,undefined);
  assert.equal(visible.data.portalToken,undefined);
  assert.equal((await f.request('/api/clients/'+client.id+'/status',{method:'POST',data:{status:'completed'}})).status,409);
  let docId;
  for(const task of client.tasks) {
    assert.equal((await f.request('/api/clients/'+client.id+'/review',{method:'POST',data:{taskId:task.id,status:'approved'}})).status,409);
    if(task.type==='file') {
      const result=await f.request(portal+'/upload',{method:'POST',auth:false,data:{
        taskId:task.id,name:'plan.pdf',content:Buffer.from('%PDF-1.7\nexample').toString('base64')
      }});
      assert.equal(result.status,201);
      docId=result.data.documents[0].id;
    } else {
      assert.equal((await f.request(portal+'/confirm',{method:'POST',auth:false,data:{taskId:task.id}})).status,200);
    }
    const result=await f.request('/api/clients/'+client.id+'/review',{method:'POST',data:{taskId:task.id,status:'approved'}});
    assert.equal(result.status,200);client=result.data;
  }
  assert.equal(client.progress,100);
  const when=new Date(Date.now()+7*86400000).toISOString();
  assert.equal((await f.request(portal+'/kickoff',{method:'POST',auth:false,data:{when}})).status,200);
  client=(await f.request('/api/clients/'+client.id+'/kickoff',{method:'POST',data:{when}})).data;
  assert.equal(client.phase,'Startklar');
  const calendar=await f.request(portal+'/calendar',{auth:false});
  assert.equal(calendar.status,200);assert.ok(calendar.data.includes('BEGIN:VCALENDAR'));
  const completed=await f.request('/api/clients/'+client.id+'/status',{method:'POST',data:{status:'completed'}});
  assert.equal(completed.data.phase,'Abgeschlossen');
  assert.equal((await f.request('/api/agent/run',{method:'POST',data:{}})).data.created,0);
  assert.equal((await f.request(portal+'/note',{method:'POST',auth:false,data:{note:'late'}})).status,409);
  await f.restart();
  assert.equal((await f.request('/api/clients/'+client.id)).data.progress,100);
  assert.ok((await f.request(portal+'/documents/'+docId,{auth:false})).data.startsWith('%PDF-'));
  const rotated=await f.request('/api/clients/'+client.id+'/rotate-portal',{method:'POST',data:{}});
  assert.equal(rotated.status,200);
  assert.equal((await f.request(portal,{auth:false})).status,404);
});

test('portal cannot mutate another client or fetch their documents',async t=>{
  const f=await fixture(t);await f.login();
  const a=(await f.request('/api/clients',{method:'POST',data:sample()})).data;
  const b=(await f.request('/api/clients',{method:'POST',data:sample({company:'Other'})})).data;
  const upload=await f.request('/api/portal/'+a.portalToken+'/upload',{method:'POST',auth:false,data:{
    taskId:a.tasks[0].id,name:'plan.pdf',content:Buffer.from('%PDF-1.7\n').toString('base64')}});
  assert.equal(upload.status,201);
  const id=upload.data.documents[0].id;
  assert.equal((await f.request('/api/portal/'+b.portalToken+'/documents/'+id,{auth:false})).status,404);
  assert.equal((await f.request('/api/portal/'+b.portalToken+'/confirm',{method:'POST',auth:false,data:{taskId:a.tasks[2].id}})).status,404);
  assert.equal((await f.request('/api/clients/'+a.id,{auth:false})).status,401);
});

test('agent drafts once, no mail without configuration, completed requirements stop reminders',async t=>{
  const f=await fixture(t);await f.login();
  const client=(await f.request('/api/clients',{method:'POST',data:sample()})).data;
  assert.equal(client.planSource,'template');
  assert.equal((await f.request('/api/agent/run',{method:'POST',data:{}})).data.created,1);
  assert.equal((await f.request('/api/agent/run',{method:'POST',data:{}})).data.created,0);
  const result=await f.request('/api/messages/'+client.messages[0].id+'/send',{method:'POST',data:{}});
  assert.equal(result.status,409);
  assert.equal((await f.request('/api/clients/'+client.id)).data.messages.every(m=>m.state==='draft'),true);
});

test('mail provider success is required and repeated send requests do not duplicate mail',async t=>{
  let calls=0;
  const f=await fixture(t,{mailKey:'mock-only',mailFrom:'test@example.com',fetch:async()=>{calls++;return {ok:true,json:async()=>({id:'provider-test'})};}});
  await f.login();
  const client=(await f.request('/api/clients',{method:'POST',data:sample()})).data;
  const endpoint='/api/messages/'+client.messages[0].id+'/send';
  assert.equal((await f.request(endpoint,{method:'POST',data:{}})).status,200);
  assert.equal((await f.request(endpoint,{method:'POST',data:{}})).data.alreadySent,true);
  assert.equal(calls,1);
  const message=(await f.request('/api/clients/'+client.id)).data.messages[0];
  assert.equal(message.state,'sent');assert.ok(message.sentAt);
});

test('uncertain provider result blocks automatic or duplicate delivery',async t=>{
  let calls=0;
  const f=await fixture(t,{mailKey:'mock-only',mailFrom:'test@example.com',fetch:async()=>{calls++;throw new Error('timeout');}});
  await f.login();
  const client=(await f.request('/api/clients',{method:'POST',data:sample()})).data;
  const endpoint='/api/messages/'+client.messages[0].id+'/send';
  assert.equal((await f.request(endpoint,{method:'POST',data:{}})).status,502);
  assert.equal((await f.request(endpoint,{method:'POST',data:{}})).status,409);
  assert.equal(calls,1);
  assert.equal((await f.request('/api/clients/'+client.id)).data.messages[0].state,'uncertain');
});

test('invalid JSON and oversized payloads produce useful failures',async t=>{
  const f=await fixture(t);await f.login();
  assert.equal((await f.request('/api/clients',{method:'POST',data:sample({email:'bad'})})).status,400);
  assert.equal((await f.request('/api/clients',{method:'POST',data:sample({notes:'x'.repeat(4001)})})).status,400);
});

test('stale reminder cannot be sent and an agent run refreshes its requirements',async t=>{
  let calls=0;
  const f=await fixture(t,{mailKey:'mock-only',mailFrom:'test@example.com',fetch:async()=>{calls++;return {ok:true,json:async()=>({id:'mock'})};}});
  await f.login();
  const client=(await f.request('/api/clients',{method:'POST',data:sample()})).data;
  await f.request('/api/agent/run',{method:'POST',data:{}});
  const before=(await f.request('/api/clients/'+client.id)).data.messages.find(m=>m.kind==='reminder');
  await f.request('/api/portal/'+client.portalToken+'/confirm',{method:'POST',auth:false,data:{taskId:client.tasks[2].id}});
  assert.equal((await f.request('/api/messages/'+before.id+'/send',{method:'POST',data:{}})).status,409);
  assert.equal(calls,0);
  assert.equal((await f.request('/api/agent/run',{method:'POST',data:{}})).data.created,1);
  const after=(await f.request('/api/clients/'+client.id)).data.messages.find(m=>m.id===before.id);
  assert.ok(!after.body.includes(client.tasks[2].title));
  assert.equal((await f.request('/api/messages/'+after.id+'/send',{method:'POST',data:{}})).status,200);
  assert.equal(calls,1);
});
