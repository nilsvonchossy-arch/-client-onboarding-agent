import test from 'node:test';
import assert from 'node:assert/strict';
import {clientInput,validDate,templatePlan,progress,phase,inspectUpload,calendarEvent,validatePlan} from '../lib/domain.mjs';
import {createPlan} from '../lib/providers.mjs';

const input={name:'Anna',company:'Acme',email:'anna@example.com',project:'Umbau',sector:'construction',dueDate:'2030-01-31',notes:''};
test('validates input instead of accepting invalid dates and email',()=>{
  assert.equal(clientInput(input).sector,'construction');
  assert.throws(()=>clientInput({...input,email:'bad'}),/E-Mail/);
  assert.throws(()=>validDate('2030-02-30'),/Datum/);
  assert.throws(()=>validDate('tomorrow'),/Datum/);
});
test('template mode is explicitly labelled and does not pretend to use AI',async()=>{
  const plan=await createPlan(input,{agency:'Test',aiKey:''});
  assert.equal(plan.source,'template');
  assert.ok(plan.body.includes(input.name));
  assert.equal(plan.tasks.length,3);
  assert.ok(templatePlan({...input,sector:'agency'},'Test').tasks[1].title.includes('Marken'));
});
test('progress counts approved tasks, not merely uploaded ones',()=>{
  const tasks=[{status:'approved'},{status:'uploaded'},{status:'missing'}];
  assert.equal(progress(tasks),33);
  assert.equal(phase({status:'active'},tasks),'Unterlagen prüfen');
  assert.equal(progress([]),0);
});
test('rejects executable disguised as a PDF and oversize documents',()=>{
  assert.throws(()=>inspectUpload({name:'evil.pdf',content:Buffer.from('<script>alert(1)</script>').toString('base64')}),/PDF/);
  assert.throws(()=>inspectUpload({name:'big.pdf',content:Buffer.alloc(5*1024*1024+1,65).toString('base64')}),/5 MB/);
  const file=inspectUpload({name:'plan.pdf',content:Buffer.from('%PDF-1.7\nexample').toString('base64')});
  assert.equal(file.mime,'application/pdf');
});
test('calendar uses confirmed UTC time and escapes line injection',()=>{
  assert.throws(()=>calendarEvent({id:'1'},'Test'),/Kickoff/);
  const event=calendarEvent({id:'1',kickoffAt:'2030-01-31T12:00:00.000Z',project:'Demo\nATTENDEE:evil',company:'Acme'},'Test');
  assert.ok(event.includes('DTSTART:20300131T120000Z'));
  assert.ok(!event.includes('\r\nATTENDEE:'));
});
test('AI failures and invalid output are visible, never silently replaced',async()=>{
  await assert.rejects(createPlan(input,{agency:'Test',aiKey:'not-real',fetch:async()=>({ok:false})}),/KI-Planung/);
  assert.throws(()=>validatePlan({tasks:[]}),/gültigen Plan/);
  const plan=await createPlan(input,{agency:'Test',aiKey:'not-real',fetch:async()=>({ok:true,json:async()=>({
    choices:[{message:{content:JSON.stringify({...templatePlan(input,'Test'),tasks:[{title:'Briefing',description:'Bitte PDF hochladen.',type:'file'}]})}}]
  })})});
  assert.equal(plan.source,'ai');
});
