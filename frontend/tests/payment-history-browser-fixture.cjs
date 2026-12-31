'use strict';
// Synthetic browser evidence for PAY07. This is not production history.
const assert=require('node:assert/strict');
function paymentHistoryFixture({roomId,gameId,transferId,viewerId,viewerName,viewerRole,at}){
 const event=(id,offset,action,previous_status,new_status,actor_id,actor_name,actor_role,actor_capacity,reason=null)=>({id,action,previous_status,new_status,created_at:at+offset,actor_id,actor_name,actor_role,actor_capacity,reason});
 const events=[
  event('legacy',0,'legacy_review',null,'owed',null,null,null,null),
  event('claim',1,'sent','owed','payer_claimed','fixture-payer','Fixture payer','member','payer'),
  event('dispute',2,'not_received','payer_claimed','not_received',viewerId,viewerName,viewerRole,'recipient'),
  event('correction',3,'host_override','not_received','owed','fixture-manager','Fixture manager','host','administrator','Checked original fixture record'),
  event('second-claim',4,'sent','owed','payer_claimed','fixture-payer','Fixture payer','member','payer'),
  event('receipt',5,'received','payer_claimed','paid',viewerId,viewerName,viewerRole,'recipient')
 ];
 const path='/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/history';
 const cursor=events[2].created_at+':3',revision='a'.repeat(64);
 let mode='normal',reads=0,currentStatus='paid',savedRevision=revision;
 function recordReversal({actorId,actorName,actorRole,reason,at}){
  assert.equal(currentStatus,'paid');assert(['host','cohost'].includes(actorRole));assert(reason.trim());
  events.push({id:'reversal',action:'host_override',previous_status:'paid',new_status:'owed',created_at:at,actor_id:actorId,actor_name:actorName,actor_role:actorRole,actor_capacity:'administrator',reason});currentStatus='owed';savedRevision='c'.repeat(64);
 }
 function resolve(url){
  if(url.pathname!==path)return null;
  const requested=url.searchParams.get('cursor');
  if(requested!==null&&requested!==cursor)return {status:400,body:{error:'Invalid fixture cursor'}};
  reads++;
  const append=requested!==null;
  return {status:200,body:{event_id:roomId,game_id:gameId,transfer_id:transferId,viewer_id:mode==='wrong-viewer'?'different-fixture-user':viewerId,current_status:currentStatus,history_revision:mode==='changed'&&append?'b'.repeat(64):savedRevision,metadata_enabled:true,history_may_be_incomplete:true,missing_details:!append,events:append?events.slice(3):events.slice(0,3),next_cursor:append?null:cursor}};
 }
 return {path,events,resolve,recordReversal,status:()=>currentStatus,setMode:v=>{mode=v},reads:()=>reads};
}
async function assertRecordedTimeline(root,fixture,screenshotPath){
 const before=fixture.reads();
 await root.getByRole('button',{name:'View payment timeline',exact:true}).click();
 const panel=root.getByRole('region',{name:'Payment timeline',exact:true});
 const items=panel.getByRole('listitem');
 await panel.getByText('Current saved status: Recorded paid',{exact:true}).waitFor();
 await panel.getByText('Some historical actor roles or reasons were not recorded. Missing information is not inferred.',{exact:true}).waitFor();
 assert.equal(await items.count(),3);
 await panel.getByRole('button',{name:'Load more history',exact:true}).click();
 await panel.getByText('Reason: Checked original fixture record',{exact:true}).waitFor();
 assert.equal(await items.count(),6);
 const titles=['Recorded historical action (legacy_review)','Marked as sent','Reported not received','Administrative correction','Marked as sent','Confirmed received'];
 const transitions=['Previous status not recorded → Outstanding','Outstanding → Awaiting confirmation','Awaiting confirmation → Reported not received','Reported not received → Outstanding','Outstanding → Awaiting confirmation','Awaiting confirmation → Recorded paid'];
 const roles={host:'Host',cohost:'Co-host',member:'Member'};
 const capacities={payer:'Payer claim',recipient:'Recipient response',administrator:'Administrative correction'};
 const dates=await root.page().evaluate(times=>times.map(t=>new Date(t*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})),fixture.events.map(e=>e.created_at));
 for(let i=0;i<fixture.events.length;i++){
  const e=fixture.events[i],text=(await items.nth(i).innerText()).replace(/\s+/g,' '),normal=v=>v.replace(/\s+/g,' ');
  assert(text.includes(titles[i]),'Event title '+i+': '+text);
  assert(text.includes(transitions[i]),'Previous/new status '+i+': '+text);
  assert(text.includes(normal(dates[i])+' (Brisbane)'), 'Saved event timestamp '+i+': '+text);
  const actor=e.actor_id?e.actor_name+' · '+roles[e.actor_role]+' · '+capacities[e.actor_capacity]:'Unidentified historical actor · Role not recorded · Action capacity not recorded';
  assert(text.includes(actor),'Actor attribution '+i+': '+text);
  assert(text.includes('Reason: '+(e.reason||'Not recorded')),'Recorded reason '+i+': '+text);
 }
 if(screenshotPath)await root.page().screenshot({path:screenshotPath});
 await panel.getByRole('button',{name:'Refresh history',exact:true}).click();
 await panel.getByRole('button',{name:'Load more history',exact:true}).waitFor();
 fixture.setMode('changed');
 await panel.getByRole('button',{name:'Load more history',exact:true}).click();
 await panel.getByRole('alert').getByText('Payment history changed or cannot be verified. Refresh the history.',{exact:true}).waitFor();
 assert.equal(await items.count(),0,'Mixed-revision history must be discarded');
 fixture.setMode('wrong-viewer');
 await panel.getByRole('button',{name:'Refresh history',exact:true}).click();
 await panel.getByRole('alert').getByText('The saved payment history could not be verified.',{exact:true}).waitFor();
 assert.equal(await items.count(),0,'Another account must not be displayed');
 fixture.setMode('normal');
 await panel.getByRole('button',{name:'Refresh history',exact:true}).click();
 await panel.getByRole('button',{name:'Load more history',exact:true}).waitFor();
 await panel.getByRole('button',{name:'Load more history',exact:true}).click();
 await panel.getByText('Reason: Checked original fixture record',{exact:true}).waitFor();
 assert.equal(await items.count(),6);
 assert.equal(fixture.reads()-before,7,'Exact scoped history requests');
 await panel.getByRole('button',{name:'Close history',exact:true}).click();
 await panel.waitFor({state:'hidden'});
}
async function assertReversedTimeline(root,fixture,actorName,actorRole,reason,screenshotPath){
 const original=fixture.events.slice(0,-1);
 assert.equal(fixture.status(),'owed');assert.equal(original.length,6);
 await root.getByRole('button',{name:'View payment timeline',exact:true}).click();
 const panel=root.getByRole('region',{name:'Payment timeline',exact:true}),items=panel.getByRole('listitem');
 await panel.getByText('Current saved status: Outstanding',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Load more history',exact:true}).click();
 await panel.getByText('Reason: '+reason,{exact:true}).waitFor();
 assert.equal(await items.count(),7);
 // The original receipt, earlier correction and original unknown actor must survive.
 const receipt=await items.nth(5).innerText();
 assert(receipt.includes('Confirmed received')&&receipt.includes('Awaiting confirmation → Recorded paid'),receipt);
 assert((await items.nth(0).innerText()).includes('Unidentified historical actor'));
 assert((await items.nth(3).innerText()).includes('Reason: Checked original fixture record'));
 const correction=(await items.nth(6).innerText()).replace(/\s+/g,' ');
 assert(correction.includes('Administrative correction')&&correction.includes('Recorded paid → Outstanding'),correction);
 assert(correction.includes(actorName+' · '+(actorRole==='host'?'Host':'Co-host')+' · Administrative correction'),correction);
 assert(correction.includes('Reason: '+reason),correction);
 if(screenshotPath)await root.page().screenshot({path:screenshotPath});
 await panel.getByRole('button',{name:'Close history',exact:true}).click();
 await panel.waitFor({state:'hidden'});
}
module.exports={paymentHistoryFixture,assertRecordedTimeline,assertReversedTimeline};
