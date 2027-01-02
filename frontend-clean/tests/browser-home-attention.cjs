'use strict';
// D02-D07 consolidated browser evidence with isolated account/club fixtures.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const APP='http://127.0.0.1:3000',API='http://127.0.0.1:8787',out='artifacts/home-attention';fs.mkdirSync(out,{recursive:true});
(async()=>{const failures=[];for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});try{
 for(const role of ['host','cohost','member'])for(const width of [390,1440]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const now=Date.parse('2026-12-31T13:59:00Z')/1000,user={id:'fixture-user',name:'Fixture Player',avatar_url:null};
 const room={id:'club-a',name:'Fixture Alpha',role,status:'active',member_count:4},second={id:'club-b',name:'Fixture Beta',role:'member',status:'active',member_count:1};
 const game={id:'game-a',event_id:room.id,scheduled_at:now+120,location:'Alpha session',seats:9,status:'scheduled',player_count:0},gameB={...game,id:'game-b',event_id:second.id,location:'Beta session',scheduled_at:now+3600};
 const choices=[{value:'19:00',label:'7 pm',status:'yes'},{value:'maybe',label:'Maybe',status:'maybe'},{value:'not-coming',label:'Not coming',status:'no'}],reply=(status,choice)=>({id:'r-a',status,choice,seat_number:null});
 let answer=reply('yes','19:00'),waitlist=null,available=4,approvals=0,received=0,inboxAccepted=false,fillRace=false,deadline=now+86400,clock=now,writeCount=0,joins=0,boardRevision=0,layout='command',extraHistory=false,net=10000,missingDetail=false,reportReads=0,individualReads=0,reportPause=null;
 const cors={'access-control-allow-origin':APP,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
 await context.addInitScript(()=>localStorage.setItem('pkr_token','isolated-test-only'));
 await context.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url()),method=req.method(),path=u.pathname;
 if(u.origin===APP)return route.continue();if(u.origin!==API)return route.abort();if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
 const send=(data,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
 if(method==='POST'&&path==='/invitations/v1/games/game-a/rsvp'){
  const b=req.postDataJSON();assert.equal(b.seat_number,null);writeCount++;
  if(fillRace&&b.arrival_option==='19:00'){available=0;fillRace=false;return send({error:'This game is full. Join the waitlist.',code:'GAME_FULL'},409)}
  const choice=choices.find(c=>c.value===b.arrival_option);assert(choice);answer=reply(choice.status,choice.value);boardRevision++;return send({ok:true})
 }
 if(method==='POST'&&path==='/invitations/v1/games/game-a/waitlist'){assert.deepEqual(req.postDataJSON(),{action:'join'});assert.equal(available,0);assert.notEqual(answer?.status,'yes');joins++;waitlist={status:'waiting',expires_at:null};return send({ok:true})}
 if(path==='/invitations/v1/my-invitations/direct'){const invitation={id:'direct',event_id:second.id,game_id:gameB.id,club:second.name,scope:'game',role:'member',audience:'account',recipient_id:user.id,state:'active',expires_at:now+86400};const access={event_id:second.id,game_id:gameB.id,club_access:true,game_access:true,role:'member',destination:'game'};if(method==='GET')return send({viewer_id:user.id,status:inboxAccepted?'accepted':'not_requested',invitation,access:inboxAccepted?access:null});if(method==='POST'){assert.deepEqual(req.postDataJSON(),{review:{viewer_id:user.id,invitation_id:'direct'}});inboxAccepted=true;received=0;return send({viewer_id:user.id,status:'accepted',access})}}
 if(method!=='GET')return send({error:'Unexpected fixture write '+path},403);
 const qa={event_id:room.id,viewer_id:user.id,checked_at:clock,sources:{legacy_phone:true,unified:true},requests:approvals?[{id:'legacy-phone:req-a',source:'legacy-phone',event_id:room.id,request_id:'req-a',invitation_id:'inv-a',account_id:null,contact_id:'contact-a',name:'Pending player',expected_member:'Pending player',phone:null,scope:'club',game_id:null,role:'member',requested_at:now-100,expires_at:now+86400,recovery:false,rejoin:false,state:'pending'}]:[],count:approvals};
 const plan={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false,deadline_at:null,deadline_closed:false};
 const guest=answer?{...answer,display_name:user.name,arrival_option:answer.choice,updated_at:clock}:null;
 const board=(g,r,mine)=>({game:g,event:r,guests:mine?[mine]:[],players:[],options:['19:00'],responses:choices.slice(1),planning:plan,version:boardRevision});
 const ag=(g,r,isA)=>({event_id:r.id,viewer_id:user.id,role:r.role,checked_at:clock,complete:true,games:g.status==='scheduled'?[{id:g.id,event_id:r.id,scheduled_at:g.scheduled_at,status:g.status,seats:g.seats,available:isA?available:8,choices,answer:isA?answer:reply('no','not-coming'),registered:false,assigned_seat:null,waitlist:isA?waitlist:null,deadline_at:null,deadline_closed:false,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}}]:[]});
 const items=received||inboxAccepted?[{id:'direct',event_id:second.id,game_id:gameB.id,club:second.name,scope:'game',role:'member',scheduled_at:gameB.scheduled_at,status:inboxAccepted?'accepted':'not_requested',expires_at:now+86400,revoked_at:null,link_state:'active',actionable:!inboxAccepted}]:[];
 const historic={id:'saved-a',event_id:room.id,scheduled_at:now-7200,created_at:now-10000,location:'Saved Alpha',seats:9,status:'settled',player_count:2};
 const players=[{game_id:historic.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:10000,cashout:10000+net,net},{game_id:historic.id,user_id:'other',display_name:'Other',buy_ins:1,buy_in_total:10000,cashout:10000-net,net:-net}];
 const leaders=players.map(x=>({user_id:x.user_id,name:x.display_name,games_played:1,games_won:x.net>0?1:0,total_net:x.net,source_game_players:[{game_id:x.game_id,user_id:x.user_id}]}));
 const tr={id:'saved-transfer',game_id:historic.id,from:user.id,to:'other',amount:9000,status:'owed',created_at:now-3600};
 const data={'/auth/me':user,'/events':[room,second],'/events/club-a':{...room,members:[{id:user.id,name:user.name,role}]},'/events/club-b':{...second,members:[{id:user.id,name:user.name,role:'member'}]},'/events/club-a/games':extraHistory?[game,historic]:[game],'/events/club-b/games':[gameB],'/events/club-a/history':extraHistory?[historic]:[],'/events/club-b/history':[],'/events/club-a/leaderboard':extraHistory?leaders:[],'/events/club-b/leaderboard':[],'/events/club-a/approval-queue':qa,'/events/club-a/dashboard-layout':{event_id:room.id,layout},'/events/club-b/dashboard-layout':{event_id:second.id,layout:'command'},'/events/club-a/settlement-ledger':extraHistory?{games:[historic],transfers:[tr]}:{games:[],transfers:[]},'/events/club-b/settlement-ledger':{games:[],transfers:[]},'/games/game-a':{...game,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-b':{...gameB,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-a/rsvp-board':board(game,room,guest),'/games/game-b/rsvp-board':board(gameB,second,null),'/invitations/v1/capabilities':{enabled:true},'/invitations/v1/my-invitations':{viewer_id:user.id,complete:true,items},'/invitations/v1/my-games':{viewer_id:user.id,games:[]},'/invitations/v1/clubs/club-a/home-attendance':ag(game,room,true),'/invitations/v1/clubs/club-b/home-attendance':ag(gameB,second,false),'/invitations/v1/games/game-a':{game,club_access:true,choices,mine:guest,available,occupied:[],waitlist,planning:plan,result:null,transfers:[]}};
 if(path==='/events/club-a/reporting-page'){reportReads++;if(reportPause){reportPause.entered();await reportPause.promise}if(missingDetail)return send({error:'Saved fixture changed'},409);assert.equal(u.searchParams.get('offset'),'0');const games=extraHistory?[{...historic,players}]:[];return send({event_id:room.id,version:'a'.repeat(64),total_games:games.length,offset:0,next_offset:null,games})}
 if(path==='/games/saved-a'){individualReads++;return missingDetail?send({error:'Missing fixture result'},404):send({...historic,game:historic,players,rsvps:[],transfers:[tr],format:'cash'})}
 if(path==='/events/club-a/approval-queue'&&role!=='host')throw Error('Unpermitted approval queue read');
 return send(data[path]??{error:'Fixture read unavailable'},path in data?200:404)
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));try{
 await page.clock.install({time:new Date(now*1000)});await page.goto(APP+'/?room=club-a');
 const attention=page.getByTestId('home-attention'),personal=page.getByTestId('home-personal-rsvp'),summary=page.getByTestId('home-access-summary'),nav=page.locator(width<=680?'.bottom':'.sidebar');
 const ready=()=>page.locator('[data-testid="home-attention"][aria-busy="false"]').waitFor();
 const refresh=async()=>{await attention.getByRole('button',{name:'Refresh actions',exact:true}).click();await ready()};
 const saved=label=>personal.getByTestId('home-saved-response').filter({hasText:label}).waitFor();
 await attention.getByText('You’re up to date. No actions needed.',{exact:true}).waitFor();assert.equal(await attention.locator('[data-testid^="home-task-"]').count(),0);
 await page.getByTestId('home-game-countdown').filter({hasText:'2m until scheduled start'}).waitFor();
 await page.screenshot({path:out+'/D02-'+engine.name()+'-'+role+'-'+width+'-empty.png',fullPage:true});
 approvals=1;received=1;await refresh();
 if(role==='host'){await attention.getByTestId('home-task-approval').getByText('1 membership request',{exact:true}).waitFor();assert.equal(await attention.getByTestId('home-task-approval').count(),1)}else assert.equal(await attention.getByTestId('home-task-approval').count(),0);
 await attention.getByTestId('home-task-inbox').getByText('1 invitation received',{exact:true}).waitFor();await summary.getByText('My invitations: 1 received · 0 awaiting approval',{exact:true}).waitFor();
 approvals=0;await refresh();assert.equal(await attention.getByTestId('home-task-approval').count(),0);await attention.getByTestId('home-task-inbox').waitFor();
 await attention.getByTestId('home-task-inbox').click();const inbox=page.getByTestId('account-invitation-inbox');await inbox.getByRole('button',{name:'Review invitation',exact:true}).click();await inbox.getByRole('button',{name:'Confirm acceptance',exact:true}).click();await inbox.getByRole('link',{name:'Open game & RSVP'}).waitFor();assert.equal(inboxAccepted,true);
 received=0;await refresh();await summary.getByText('My invitations: 0 received · 0 awaiting approval',{exact:true}).waitFor();assert.equal(await attention.getByTestId('home-task-inbox').count(),0);
 await page.screenshot({path:out+'/D03-'+engine.name()+'-'+role+'-'+width+'-independent.png',fullPage:true});
 for(const [status,choice,label] of [['yes','19:00','Confirmed'],['no','not-coming','Declined'],['maybe','maybe','Tentative']]){answer=reply(status,choice);waitlist=null;await refresh();await saved(label)}
 answer=null;waitlist={status:'waiting',expires_at:null};await refresh();await saved('On waitlist');assert.equal(await attention.getByTestId('home-task-rsvp').count(),0);
 waitlist=null;await refresh();await saved('Unanswered');await attention.getByTestId('home-task-rsvp').waitFor();
 const choose=async name=>{const btn=page.getByRole('button',{name:'Switch club',exact:true}).filter({visible:true});await btn.click();await page.getByRole('button',{name:'Select club '+name,exact:true}).click()};
 await choose(second.name);await page.getByRole('heading',{name:'Beta session'}).waitFor();await saved('Declined');assert.equal(await personal.getByText('Unanswered',{exact:true}).count(),0);
 await choose(room.name);await page.getByRole('heading',{name:'Alpha session'}).waitFor();await saved('Unanswered');
 await personal.getByRole('button',{name:'Maybe',exact:true}).click();await saved('Tentative');await personal.getByText('RSVP saved and verified on your account.',{exact:true}).waitFor();assert.equal(answer.status,'maybe');assert.equal(writeCount,1);
 await attention.getByRole('button',{name:'Refresh actions',exact:true}).click();await ready();
 fillRace=true;await personal.getByRole('button',{name:'7 pm',exact:true}).click();await personal.getByText('This game is full. You can join the waitlist. No confirmation was recorded.',{exact:true}).waitFor();assert.equal(answer.status,'maybe');assert.equal(joins,0);
 await personal.getByRole('button',{name:'Join waitlist',exact:true}).click();await saved('On waitlist');assert.equal(joins,1);assert.notEqual(answer.status,'yes');
 // A verified write triggers an asynchronous account/club refresh, which can
 // replace the attendance node before the screenshot. Wait for the actual
 // refreshed, idle snapshot and assert all values in the same DOM evaluation.
 const expectedCounts='Confirmed 1 · Unanswered 1 · Declined 1 · Tentative 1 · Waitlisted 1',expectedSeats='Reserved seats 2 / 9';
 const evidenceReady=()=>page.waitForFunction(({expectedCounts,expectedSeats})=>{
  const panel=document.querySelector('[data-testid="home-attention"]');
  const breakdown=panel?.querySelector('[data-testid="home-attendance-breakdown"]');
  const response=panel?.querySelector('[data-testid="home-saved-response"]');
  return panel?.getAttribute('aria-busy')==='false'&&!!breakdown&&!!response?.textContent?.includes('On waitlist')&&Array.from(breakdown.querySelectorAll('p')).some(p=>p.textContent===expectedCounts)&&Array.from(breakdown.querySelectorAll('p')).some(p=>p.textContent===expectedSeats);
 },{expectedCounts,expectedSeats},{timeout:10000});
 await evidenceReady();
 await page.screenshot({path:out+'/D04-D05-'+engine.name()+'-'+role+'-'+width+'-waitlist.png',fullPage:true});
 const breakdown=personal.getByTestId('home-attendance-breakdown');
 // Only retry a screenshot interrupted by DOM replacement, never retry a
 // failed attendance assertion, wrong saved response or an actual app error.
 let captured=false;
 for(let attempt=0;attempt<3;attempt++){
  await evidenceReady();
  try{
   await breakdown.getByText(expectedCounts,{exact:true}).waitFor();
   await breakdown.getByText(expectedSeats,{exact:true}).waitFor();
   const bytes=await breakdown.screenshot({timeout:5000,animations:'disabled'});
   await evidenceReady();
   assert.equal(joins,1);assert.notEqual(answer.status,'yes');
   fs.writeFileSync(out+'/D07-'+engine.name()+'-'+role+'-'+width+'-breakdown.png',bytes);
   captured=true;break;
  }catch(e){if(!/not attached to the DOM|detached from the DOM|Element is not attached/i.test(String(e))||attempt===2)throw e}
 }
 assert(captured,'Attendance evidence must be captured from a refreshed verified snapshot');
 clock=now+120;await page.clock.fastForward(120000);await page.getByTestId('home-game-countdown').filter({hasText:'Scheduled start reached'}).waitFor();
 await page.screenshot({path:out+'/D06-'+engine.name()+'-'+role+'-'+width+'-start.png',fullPage:true});
 game.status='cancelled';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await page.getByRole('heading',{name:'No upcoming game'}).waitFor();assert.equal(await page.getByTestId('home-game-countdown').count(),0);
 extraHistory=true;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));
 const performance=page.getByTestId('home-performance'),perf=page.getByTestId('home-performance-summary'),action=page.getByTestId('home-performance-open');
 const readyPerformance=page.locator('[data-testid="home-performance"][data-performance-state="ready"][aria-busy="false"]');
 const amount=(text)=>readyPerformance.getByTestId('home-performance-net').filter({hasText:text}).waitFor();
 await amount(/^\+\$100(?:\.00)?$/);assert.equal(await perf.getByTestId('home-performance-sessions').innerText(),'1');assert(reportReads>0,'Use versioned saved reporting on Home');
 assert.equal(await action.getByText('View my results',{exact:false}).count(),1);
 assert.equal(await action.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(213, 249, 106)','Use existing V2 dark lime action');
 const geometry=await performance.evaluate(e=>{const b=e.getBoundingClientRect();return {width:b.width,scroll:e.scrollWidth,client:e.clientWidth,button:e.querySelector('[data-testid="home-performance-open"]').getBoundingClientRect().height}});assert(geometry.scroll<=geometry.client+1&&geometry.button>=44,'Performance layout fits its card and preserves touch target');
 const priorIndividualReads=individualReads;
 const refreshRecords=()=>page.getByRole('button',{name:'Refresh dashboard records',exact:true}).click();
 // Simulate the real foreground/poll invalidation and deliberately hold the
 // reporting response. The previously verified amounts remain on screen.
 let releaseReport,enteredReport;const entered=new Promise(ok=>{enteredReport=ok});
 reportPause={promise:new Promise(ok=>{releaseReport=ok}),entered:enteredReport};
 let waitTimer;
 try{
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await Promise.race([entered,new Promise((_,reject)=>{waitTimer=setTimeout(()=>reject(Error('Background reporting read did not begin')),10000)})]);
  await page.locator('[data-testid="home-performance"][data-performance-state="refreshing"]').waitFor();
  assert.equal(await perf.getByTestId('home-performance-net').innerText(),'+$100');assert.equal(await perf.getByTestId('home-performance-sessions').innerText(),'1');
  assert.equal(await performance.getByText('All time · last verified · updating…',{exact:true}).count(),1);
  assert.equal(await performance.getByText('Checking your saved results…',{exact:true}).count(),0);
 }finally{clearTimeout(waitTimer);reportPause=null;releaseReport()}
 await amount(/^\+\$100(?:\.00)?$/);
 for(const n of [-5000,0]){net=n;await refreshRecords();await amount(n===0?/^\$0(?:\.00)?$/:/^-\$50(?:\.00)?$/)}
 missingDetail=true;await refreshRecords();await page.getByText('Complete personal results unavailable. No estimated total is shown.',{exact:true}).waitFor();assert.equal(await performance.getAttribute('data-performance-state'),'review');assert.equal(await perf.count(),0);assert.equal(individualReads,priorIndividualReads,'Invalid versioned pages must not fall back to individual reads');missingDetail=false;net=10000;await performance.getByRole('button',{name:'Retry saved results',exact:true}).click();await amount(/^\+\$100(?:\.00)?$/);
 const feed=page.getByTestId('home-recent-activity');await feed.getByTestId('home-activity-payment').filter({hasText:'Payment record created'}).waitFor();assert.equal(await feed.getByTestId('home-activity-payment').count(),1);
 const clubs=page.getByTestId('home-all-clubs');await clubs.getByRole('button',{name:'Show all my clubs',exact:true}).click();const a=clubs.getByTestId('home-club-club-a'),b=clubs.getByTestId('home-club-club-b');await a.getByTestId('club-balance-pay').filter({hasText:'$90.00'}).waitFor();assert.equal(await a.getByTestId('club-balance-pay').innerText(),'$90.00');await b.getByTestId('club-balance-pay').filter({hasText:'$0.00'}).waitFor();assert.equal(await b.getByTestId('club-balance-pay').innerText(),'$0.00');
 const cardGeometry=await clubs.locator('.pkr-club-card').evaluateAll(cards=>cards.map(card=>{const box=card.getBoundingClientRect(),actions=[...card.querySelectorAll('.pkr-club-card-actions>.btn')].map(button=>({height:button.getBoundingClientRect().height,inside:button.getBoundingClientRect().left>=box.left-1&&button.getBoundingClientRect().right<=box.right+1,background:getComputedStyle(button).backgroundColor}));return {fits:card.scrollWidth<=card.clientWidth+1,actions,metrics:card.querySelectorAll('.pkr-club-balance').length}}));assert(cardGeometry.length===2&&cardGeometry.every(c=>c.fits&&c.metrics===3&&c.actions.length===2&&c.actions.every(b=>b.height>=43&&b.inside)&&c.actions[0].background==='rgb(213, 249, 106)'),'Club cards must fit and use the approved primary action: '+JSON.stringify(cardGeometry));await page.screenshot({path:out+'/club-cards-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true});await b.getByRole('button',{name:'Open club',exact:true}).click();await page.getByRole('heading',{name:'Beta session'}).waitFor();await page.locator('[data-testid="home-performance"][data-performance-state="empty"]').waitFor();assert.equal(await perf.getByTestId('home-performance-sessions').innerText(),'0');await choose(room.name);await amount(/^\+\$100(?:\.00)?$/);
 layout='live';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await page.locator('[data-dashboard-layout="live"]').waitFor();
 await page.screenshot({path:out+'/D08-D15-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true});
 assert.equal(writeCount,2);assert.deepEqual(errors,[]);
 console.log('PASS D08-D13 D15 '+engine.name()+' '+role+' '+width+': signed and incomplete results, private activity, club-specific balances and shared layout');
 console.log('PASS D02-D07 '+engine.name()+' '+role+' '+width+': empty tasks, separate access counters, saved RSVP states and club switch, verified save and full race/waitlist, clock crossing start, distinct breakdown');
 }catch(e){const label=engine.name()+' '+role+' '+width;failures.push(label+': '+String(e));console.error('FAIL dashboard case '+label,e);await page.screenshot({path:out+'/dashboard-failed-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{})}finally{await context.close()}
 }
 }finally{await browser.close()}
}assert.deepEqual(failures,[],'All dashboard role/viewport cases must pass')})().catch(e=>{console.error(e);process.exitCode=1});
