// Deliberate synthetic mutation testing. Every request except the local app
// and explicit in-memory API routes is blocked. Never contact staging.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {paymentHistoryFixture,assertRecordedTimeline,assertReversedTimeline}=require('../../frontend/tests/payment-history-browser-fixture.cjs');
const origin='http://127.0.0.1:3000',apiOrigin='http://127.0.0.1:8787',out='artifacts';fs.mkdirSync(out,{recursive:true});
async function accountSection(page,name){const target=page.getByRole('navigation',{name:'Account sections'}).getByRole('button',{name,exact:true});if(!await target.isVisible())await page.getByRole('button',{name:'All account settings',exact:true}).click();await target.click();}
(async()=>{const browser=await chromium.launch();try{
for(const [role,width] of [['host',390],['member',1440],['cohost',768]]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const now=Math.floor(Date.now()/1000),room={id:'fixture-room',name:'Fixture Poker Club',role,status:'active',member_count:2},user={id:'fixture-user',name:'Fixture Player',email:'fixture@example.invalid',avatar_url:null},game={id:'settled-game',event_id:room.id,scheduled_at:now-86400,location:'Saved session',status:'settled',seats:9,results_token:'fixture-results'},rows=[{id:'sent',game_id:game.id,from:user.id,from_name:user.name,to:'other',to_name:'Player B',amount:12500,status:'owed',paid_at:null},{id:'received',game_id:game.id,from:'other',from_name:'Player B',to:user.id,to_name:user.name,amount:7500,status:'payer_claimed',paid_at:null},{id:'disputed',game_id:game.id,from:'other',from_name:'Player B',to:user.id,to_name:user.name,amount:5000,status:'payer_claimed',paid_at:null},{id:'third-party',game_id:game.id,from:'other',from_name:'Player B',to:'third',to_name:'Player C',amount:9000,status:'owed',paid_at:null}];
 for(const row of rows)row.payment_revision='initial-'+row.id;
 const timeline=paymentHistoryFixture({roomId:room.id,gameId:game.id,transferId:'received',viewerId:user.id,viewerName:user.name,viewerRole:role,at:game.scheduled_at+60});
 const upcoming={...game,id:'upcoming-game',scheduled_at:now+86400*3,location:'Upcoming fixture',status:'scheduled',results_token:null};let planning={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false};
 let gate=true,layout='command',quiet=null;const preferences=[{category:'game',enabled:true},{category:'payment',enabled:true},{category:'host',enabled:true}],writes=[],unexpected=[];
 await context.addInitScript(()=>localStorage.setItem('pkr_token','fixture-only'));
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method(),path=u.pathname;
  if(u.origin===origin)return route.continue();
  if(u.origin!==apiOrigin)return route.abort();
  const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,PUT,POST','access-control-allow-headers':'authorization,content-type'};
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  const data={'/auth/me':user,'/events':[room],'/events/fixture-room':{...room,members:[{id:user.id,name:user.name,role},{id:'other',name:'Player B',role:'member'}]},'/events/fixture-room/games':[upcoming,game],'/events/fixture-room/history':[game],'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout},'/events/fixture-room/settlement-ledger':{games:[game],transfers:rows},'/games/settled-game/settlement-control':{game_id:game.id,enabled:gate,can_manage:role!=='member'},'/notifications/preferences':{available:true,preferences},'/notifications/quiet-hours':{available:true,quiet},'/games/upcoming-game':{...upcoming,format:'cash',players:[],rsvps:[],transfers:[]},'/games/upcoming-game/rsvp-board':{game:upcoming,event:room,guests:[],players:[],planning}};
  if(method==='GET'&&path===timeline.path){if(rows[1].status!==timeline.status())return reply({error:'Fixture timeline does not match saved transfer'},409);const h=timeline.resolve(u);return reply(h.body,h.status);}
  if(method==='GET')return reply(data[path]||{error:'Unknown read route'},path in data?200:404);
  const body=req.postDataJSON();
  const payment=path.match(/^\/games\/settled-game\/transfers\/([^/]+)\/(respond|status)$/);
  if(payment){
   const row=rows.find(r=>r.id===payment[1]);if(!row)return reply({error:'Unknown record'},404);
   let status;
   if(payment[2]==='respond'&&method==='POST'){
    if(!gate)return reply({error:'Disabled'},403);
    const allowed=body.action==='sent'?row.from===user.id&&['owed','not_received'].includes(row.status):['received','not_received'].includes(body.action)&&row.to===user.id&&row.status==='payer_claimed';
    if(!allowed)return reply({error:'Forbidden'},403);
    status=body.action==='sent'?'payer_claimed':body.action==='received'?'paid':'not_received';
   }else if(payment[2]==='status'&&method==='PUT'&&role!=='member'&&['paid','owed','not_received'].includes(body.status)){assert.equal(body.reason,body.status==='owed'?'Reversed mistaken fixture receipt':'Checked fixture receipt');status=body.status;if(row.id==='received'&&status==='owed'){assert.equal(row.status,'paid');assert.equal(body.review?.transfer_id,'received');assert.equal(body.review?.status,'paid');assert.equal(body.review?.amount,7500);timeline.recordReversal({actorId:user.id,actorName:user.name,actorRole:role,reason:body.reason,at:now+1});}}
   else return reply({error:'Forbidden'},403);
   assert.equal(body.review?.revision,row.payment_revision,'Use the original reviewed revision');writes.push({path,method,body});row.status=status;row.paid_at=status==='paid'?now:null;row.payment_revision='revision-'+row.id+'-'+writes.length;return reply({ok:true,status});
  }
  if(path==='/events/fixture-room/dashboard-layout'&&method==='PUT'&&role==='host'&&['command','live'].includes(body.layout)){writes.push({path,method,body});layout=body.layout;return reply({event_id:room.id,layout})}
  if(path==='/notifications/preferences'&&method==='PUT'&&body.event_id===room.id&&typeof body.enabled==='boolean'&&(body.category!=='host'||role!=='member')){
   const pref=preferences.find(p=>p.category===body.category);if(pref){writes.push({path,method,body});pref.enabled=body.enabled;return reply({ok:true})}
  }
  if(path==='/notifications/quiet-hours'&&method==='PUT'&&body.event_id===room.id&&body.start_hour!==body.end_hour){writes.push({path,method,body});quiet=body.enabled?{start_hour:body.start_hour,end_hour:body.end_hour,timezone:body.timezone}:null;return reply({ok:true})}
  if(path==='/games/upcoming-game/rsvp-policy'&&method==='PUT'&&role!=='member'&&Number.isInteger(body.rsvp_deadline_hours)){writes.push({path,method,body});planning={...body,deadline_at:body.rsvp_deadline_hours?upcoming.scheduled_at-body.rsvp_deadline_hours*3600:null,deadline_closed:false};return reply({ok:true,planning})}
  unexpected.push({path,method});return reply({error:'Unexpected write blocked'},403);
 });
 const page=await context.newPage();try{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
 const nav=page.locator(width<=680?'.bottom':'.sidebar');
 const goto=async name=>{await nav.getByRole('button',{name,exact:true}).click()};
 await goto('Payments');const ledger=page.getByTestId('clean-payment-rows');const dlg=page.getByRole('dialog',{name:'Payment details'});
 const open=async text=>{await ledger.getByRole('button',{name:text}).click();await dlg.waitFor()};
 const choose=async name=>{await dlg.getByRole('button',{name,exact:true}).click();await dlg.getByRole('region',{name:'Confirm payment status'}).waitFor()};
 const commit=async()=>{await dlg.getByRole('button',{name:'Confirm status update',exact:true}).click();await dlg.waitFor({state:'hidden'})};
 // Cancel is non-mutating; then send and read the verified saved status.
 await open(/Fixture Player → Player B.*\$125/);await choose('Mark as sent');await dlg.getByRole('button',{name:'Cancel update'}).click();assert.equal(writes.length,0);
 await choose('Mark as sent');await commit();await page.getByText('Marked as sent. The recipient still needs to confirm.',{exact:true}).waitFor();assert.equal(rows[0].status,'payer_claimed');assert.equal(writes.length,1);
 await page.getByRole('tab',{name:'Confirmations',exact:true}).click();await open(/Player B → Fixture Player.*\$75/);await choose('Confirm received');await commit();await page.getByText('Verified in the saved ledger as paid.',{exact:true}).waitFor();assert.equal(rows[1].status,'paid');assert.equal(rows[1].paid_at,now);
 await page.getByRole('tab',{name:'History',exact:true}).click();await open(/Player B → Fixture Player.*\$75/);await assertRecordedTimeline(dlg,timeline,out+'/payment-history-'+role+'-'+width+'.png');assert.equal(writes.length,2);await dlg.getByRole('button',{name:'Close',exact:true}).click();await dlg.waitFor({state:'hidden'});await page.getByRole('tab',{name:'Confirmations',exact:true}).click();
 await open(/Player B → Fixture Player.*\$50/);await choose('Report not received');await commit();await page.getByText('Verified as not received.',{exact:true}).waitFor();assert.equal(rows[2].status,'not_received');assert.equal(writes.length,3);
 // Stale record must be rejected without writing.
 await page.getByRole('tab',{name:'Confirmations',exact:true}).click();await open(/Fixture Player → Player B.*\$125/);await dlg.getByRole('button',{name:'Close',exact:true}).click();
 // Re-open a recipient record with an available action; disable gate after review.
 await page.getByRole('tab',{name:'Outstanding',exact:true}).click();
 if(role!=='member'){
  await page.getByRole('button',{name:'Club payments',exact:true}).click();await open(/Player B → Player C.*\$90/);await choose('Record paid');assert(await dlg.getByRole('button',{name:'Confirm status update',exact:true}).isDisabled());await dlg.getByLabel('Correction reason',{exact:true}).fill('Checked fixture receipt');rows[3].amount=9100;await dlg.getByRole('button',{name:'Confirm status update',exact:true}).click();await dlg.getByRole('alert').getByText(/A saved payment changed/).waitFor();assert.equal(writes.length,3);await dlg.getByRole('button',{name:'Refresh records'}).click();await dlg.waitFor({state:'hidden'});
  await open(/Player B → Player C.*\$91/);await choose('Record paid');assert(await dlg.getByRole('button',{name:'Confirm status update',exact:true}).isDisabled());await dlg.getByLabel('Correction reason',{exact:true}).fill('Checked fixture receipt');await commit();await page.getByText('Verified in the saved ledger as paid.',{exact:true}).waitFor();assert.equal(rows[3].status,'paid');
  // PAY08: cancel a reviewed reversal, then record it and reload the application.
  await page.getByRole('tab',{name:'History',exact:true}).click();await open(/Player B → Fixture Player.*\$75/);
  await choose('Record unpaid');const reversal=dlg.getByRole('region',{name:'Confirm payment status'});await reversal.getByText('Current status: Recorded paid → Proposed status: Outstanding',{exact:true}).waitFor();
  const priorWrites=writes.length,priorEvents=timeline.events.length,priorPaidAt=rows[1].paid_at;
  assert(await dlg.getByRole('button',{name:'Confirm status update',exact:true}).isDisabled());await dlg.getByLabel('Correction reason',{exact:true}).fill('Reversed mistaken fixture receipt');await dlg.getByRole('button',{name:'Cancel update'}).click();assert.equal(writes.length,priorWrites);assert.equal(rows[1].status,'paid');assert.equal(rows[1].paid_at,priorPaidAt);assert.equal(timeline.events.length,priorEvents);
  await choose('Record unpaid');await dlg.getByLabel('Correction reason',{exact:true}).fill('Reversed mistaken fixture receipt');await commit();await page.getByText('Verified as outstanding.',{exact:false}).waitFor();assert.equal(writes.length,priorWrites+1);assert.equal(rows[1].amount,7500);assert.equal(rows[1].status,'owed');assert.equal(rows[1].paid_at,null);
  await page.reload({waitUntil:'domcontentloaded'});await goto('Payments');await ledger.waitFor();await page.getByRole('button',{name:'Club payments',exact:true}).click();await page.getByRole('tab',{name:'Outstanding',exact:true}).click();await open(/Player B → Fixture Player.*\$75/);await assertReversedTimeline(dlg,timeline,user.name,role,'Reversed mistaken fixture receipt',out+'/reversal-after-reload-'+role+'-'+width+'.png');await dlg.getByRole('button',{name:'Close',exact:true}).click();assert.equal(writes.length,priorWrites+1);console.log('PASS PAY08 explicit reversal and original receipt after full reload',role,width);
 }else assert.equal(await page.getByRole('button',{name:'Club payments',exact:true}).count(),0);
 await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
 await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
 if(role!=='member'){
  await accountSection(page,'Club settings');
  const live=page.getByRole('button',{name:/Live Poker/});
  if(role==='host'){
   const before=writes.length;await live.click();await page.getByRole('heading',{name:'Unsaved preview: Live Poker',exact:true}).waitFor();
   assert.equal(layout,'command');assert.equal(writes.length,before);
   assert.equal(await page.getByTestId('v5-saved-layout').innerText(),'Saved layout: Command Centre');
   await page.getByRole('button',{name:'Cancel preview',exact:true}).click();assert.equal(await page.getByRole('region',{name:'Unsaved layout preview'}).count(),0);assert.equal(writes.length,before);
   await live.click();await page.getByRole('button',{name:'Save shared layout',exact:true}).click();
   await page.getByText('Live Poker saved for this club.',{exact:true}).waitFor();assert.equal(layout,'live');assert.equal(writes.length,before+1);
  }
  else {await page.getByText('Only the club host can change this setting.',{exact:true}).waitFor();assert(await live.isDisabled());assert.equal(layout,'command')}
 }
 await accountSection(page,'Notifications');const toggle=page.getByRole('checkbox',{name:'Payments and settlement reminders'});await toggle.waitFor();assert.equal(await toggle.isChecked(),true);await toggle.click();await page.getByText('Alert preference saved.',{exact:true}).waitFor();assert.equal(preferences[1].enabled,false);assert.equal(await toggle.isChecked(),false);
 assert.equal(await page.getByRole('checkbox',{name:'Membership approvals and host actions'}).count(),role==='member'?0:1);
 await page.getByRole('checkbox',{name:'Enable quiet hours'}).check();await page.getByRole('combobox',{name:'Quiet hours start'}).selectOption('23');await page.getByRole('combobox',{name:'Quiet hours end'}).selectOption('7');await page.getByRole('button',{name:'Save quiet hours',exact:true}).click();await page.getByText('Quiet hours saved.',{exact:true}).waitFor();assert.deepEqual(quiet,{start_hour:23,end_hour:7,timezone:'Australia/Brisbane'});
 await goto('Games');await page.getByRole('button',{name:'Game details',exact:true}).click();await page.getByRole('heading',{name:'Session information',exact:true}).waitFor();await page.getByRole('tab',{name:'RSVPs & sharing',exact:true}).click();await page.getByRole('heading',{name:'RSVP and invitations',exact:true}).waitFor();
 if(role!=='member'){await page.getByRole('spinbutton',{name:'Hours before game'}).fill('12');await page.getByRole('button',{name:'Save deadline and reminders',exact:true}).click();await page.getByText('RSVP planning policy saved.',{exact:true}).waitFor();assert.equal(planning.rsvp_deadline_hours,12);assert.equal(planning.deadline_at,upcoming.scheduled_at-43200)}else assert.equal(await page.getByRole('heading',{name:'RSVP policies',exact:true}).count(),0);
 await page.screenshot({path:out+'/verified-actions-'+role+'-'+width+'.png'});
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.equal(writes.length,role==='host'?9:role==='cohost'?8:5);console.log('PASS verified payment and account actions',role,width);
 }catch(e){await page.screenshot({path:out+'/actions-failure-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{});console.error('FAILED verified actions',role,width);throw e}finally{await context.close()}
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
