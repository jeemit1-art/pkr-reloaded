'use strict';
// D02-D07 consolidated browser evidence with isolated account/club fixtures.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const APP='http://127.0.0.1:3000',API='http://127.0.0.1:8787',out='artifacts/home-attention';fs.mkdirSync(out,{recursive:true});
(async()=>{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});try{
 for(const role of ['host','cohost','member'])for(const width of [390,1440]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const now=Date.parse('2026-12-31T13:59:00Z')/1000,user={id:'fixture-user',name:'Fixture Player',avatar_url:null};
 const room={id:'club-a',name:'Fixture Alpha',role,status:'active',member_count:4},second={id:'club-b',name:'Fixture Beta',role:'member',status:'active',member_count:1};
 const game={id:'game-a',event_id:room.id,scheduled_at:now+120,location:'Alpha session',seats:9,status:'scheduled',player_count:0},gameB={...game,id:'game-b',event_id:second.id,location:'Beta session',scheduled_at:now+3600};
 const choices=[{value:'19:00',label:'7 pm',status:'yes'},{value:'maybe',label:'Maybe',status:'maybe'},{value:'not-coming',label:'Not coming',status:'no'}],reply=(status,choice)=>({id:'r-a',status,choice,seat_number:null});
 let answer=reply('yes','19:00'),waitlist=null,available=4,approvals=0,received=0,fillRace=false,deadline=now+86400,clock=now,writeCount=0,joins=0,boardRevision=0,layout='command',extraHistory=false,net=10000,missingDetail=false;
 const reviewRows=[{id:'receipt-60',game_id:'saved-a',from:'other',from_name:'Other',to:user.id,to_name:user.name,amount:6000,status:'owed',created_at:now-3500,paid_at:null,payment_revision:'r60-0'},{id:'receipt-40',game_id:'saved-a',from:'other',from_name:'Other',to:user.id,to_name:user.name,amount:4000,status:'owed',created_at:now-3400,paid_at:null,payment_revision:'r40-0'}];let review=false,paymentWrites=0;
 const historicB={id:'saved-b',event_id:second.id,scheduled_at:now-7200,location:'Saved Beta',seats:9,status:'settled',player_count:2};
 const betaTransfer={id:'beta-40',game_id:historicB.id,from:user.id,from_name:user.name,to:'other',to_name:'Other',amount:4000,status:'owed',created_at:now-3000,paid_at:null};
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
 if(review&&method==='POST'&&/^\/games\/saved-a\/transfers\/(receipt-60|receipt-40)\/respond$/.test(path)){const row=reviewRows.find(x=>path.includes('/'+x.id+'/')),body=req.postDataJSON();assert(row);assert.equal(body.action,'received');assert.equal(row.status,'payer_claimed');assert.equal(row.to,user.id);assert.equal(body.review?.revision,row.payment_revision);row.status='paid';row.paid_at=clock;row.payment_revision='paid-'+(++paymentWrites);return send({ok:true,status:'paid'})}
 if(method!=='GET')return send({error:'Unexpected fixture write '+path},403);
 const qa={event_id:room.id,viewer_id:user.id,checked_at:clock,sources:{legacy_phone:true,unified:true},requests:approvals?[{id:'legacy-phone:req-a',source:'legacy-phone',event_id:room.id,request_id:'req-a',invitation_id:'inv-a',account_id:null,contact_id:'contact-a',name:'Pending player',expected_member:'Pending player',phone:null,scope:'club',game_id:null,role:'member',requested_at:now-100,expires_at:now+86400,recovery:false,rejoin:false,state:'pending'}]:[],count:approvals};
 const plan={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false,deadline_at:null,deadline_closed:false};
 const guest=answer?{...answer,display_name:user.name,arrival_option:answer.choice,updated_at:clock}:null;
 const board=(g,r,mine)=>({game:g,event:r,guests:mine?[mine]:[],players:[],options:['19:00'],responses:choices.slice(1),planning:plan,version:boardRevision});
 const ag=(g,r,isA)=>({event_id:r.id,viewer_id:user.id,role:r.role,checked_at:clock,complete:true,games:g.status==='scheduled'?[{id:g.id,event_id:r.id,scheduled_at:g.scheduled_at,status:g.status,seats:g.seats,available:isA?available:8,choices,answer:isA?answer:reply('no','not-coming'),registered:false,assigned_seat:null,waitlist:isA?waitlist:null,deadline_at:null,deadline_closed:false,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}}]:[]});
 const items=received?[{id:'direct',event_id:second.id,game_id:gameB.id,club:second.name,scope:'game',scheduled_at:gameB.scheduled_at,status:'not_requested',expires_at:now+86400,revoked_at:null,link_state:'active'}]:[];
 const historic={id:'saved-a',event_id:room.id,scheduled_at:now-7200,created_at:now-10000,location:'Saved Alpha',seats:9,status:'settled',player_count:2};
 const players=[{game_id:historic.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:10000,cashout:10000+net,net},{game_id:historic.id,user_id:'other',display_name:'Other',buy_ins:1,buy_in_total:10000,cashout:10000-net,net:-net}];
 const leaders=players.map(x=>({user_id:x.user_id,name:x.display_name,display_name:x.display_name,games_played:1,games_won:x.net>0?1:0,total_net:x.net,source_game_players:[{game_id:x.game_id,user_id:x.user_id}]}));
 const tr={id:'saved-transfer',game_id:historic.id,from:user.id,to:'other',amount:9000,status:'owed',created_at:now-3600};const transfers=review?reviewRows:[tr];
 const data={'/auth/me':user,'/events':[room,second],'/events/club-a':{...room,members:[{id:user.id,name:user.name,role},{id:'other',name:'Other',role:'member'}]},'/events/club-b':{...second,members:[{id:user.id,name:user.name,role:'member'}]},'/events/club-a/games':extraHistory?[game,historic]:[game],'/events/club-b/games':review?[gameB,historicB]:[gameB],'/events/club-a/history':extraHistory?[historic]:[],'/events/club-b/history':review?[historicB]:[],'/events/club-a/leaderboard':extraHistory?leaders:[],'/events/club-b/leaderboard':[],'/events/club-a/approval-queue':qa,'/events/club-a/dashboard-layout':{event_id:room.id,layout},'/events/club-b/dashboard-layout':{event_id:second.id,layout:'command'},'/events/club-a/settlement-ledger':extraHistory?{games:[historic],transfers}:{games:[],transfers:[]},'/events/club-b/settlement-ledger':review?{games:[historicB],transfers:[betaTransfer]}:{games:[],transfers:[]},'/games/game-a':{...game,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-b':{...gameB,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-a/rsvp-board':board(game,room,guest),'/games/game-b/rsvp-board':board(gameB,second,null),'/invitations/v1/capabilities':{enabled:true},'/invitations/v1/my-invitations':{viewer_id:user.id,complete:true,items},'/invitations/v1/my-games':{viewer_id:user.id,games:[]},'/invitations/v1/clubs/club-a/home-attendance':ag(game,room,true),'/invitations/v1/clubs/club-b/home-attendance':ag(gameB,second,false),'/invitations/v1/games/game-a':{game,club_access:true,choices,mine:guest,available,occupied:[],waitlist,planning:plan,result:null,transfers:[]}};
 if(path==='/games/saved-a')return missingDetail?send({error:'Missing fixture result'},404):send({...historic,game:historic,players,rsvps:[],transfers,format:'cash'});
 if(path==='/games/saved-a/settlement-control')return send({game_id:'saved-a',enabled:true,can_manage:role!=='member'});
 if(path==='/events/club-a/approval-queue'&&role!=='host')throw Error('Unpermitted approval queue read');
 return send(data[path]??{error:'Fixture read unavailable'},path in data?200:404)
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));try{
 await page.clock.install({time:new Date(now*1000)});await page.goto(APP+'/?room=club-a');
 const attention=page.getByTestId('home-attention'),personal=page.getByTestId('home-personal-rsvp'),summary=page.getByTestId('home-access-summary'),nav=page.locator(width<=820?'.bottom':'.sidebar');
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
 await attention.getByTestId('home-task-inbox').click();await page.getByText(/Invitation received — open the original private link/).waitFor();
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
 await page.screenshot({path:out+'/D04-D05-'+engine.name()+'-'+role+'-'+width+'-waitlist.png',fullPage:true});
 const breakdown=personal.getByTestId('home-attendance-breakdown');await breakdown.getByText('Confirmed 1 · Unanswered 1 · Declined 1 · Tentative 1 · Waitlisted 1',{exact:true}).waitFor();await breakdown.getByText('Reserved seats 2 / 9',{exact:true}).waitFor();
 await breakdown.scrollIntoViewIfNeeded();await page.screenshot({path:out+'/D07-'+engine.name()+'-'+role+'-'+width+'-breakdown.png'});
 clock=now+120;await page.clock.fastForward(120000);await page.getByTestId('home-game-countdown').filter({hasText:'Scheduled start reached'}).waitFor();
 await page.screenshot({path:out+'/D06-'+engine.name()+'-'+role+'-'+width+'-start.png',fullPage:true});
 game.status='cancelled';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await page.getByRole('heading',{name:'No upcoming game'}).waitFor();assert.equal(await page.getByTestId('home-game-countdown').count(),0);
 extraHistory=true;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));
 const perf=page.getByTestId('home-performance-open');await perf.filter({hasText:/\$100(?:\.00)?\s*·\s*1 session/}).waitFor();
 const refreshRecords=()=>page.getByRole('button',{name:'Refresh dashboard records',exact:true}).click();
 for(const n of [-5000,0]){net=n;await refreshRecords();await perf.filter({hasText:n===0?/\$0/:/-\$50/}).waitFor()}
 missingDetail=true;await refreshRecords();await page.getByText('Complete personal results unavailable. No estimated total is shown.',{exact:true}).waitFor();missingDetail=false;net=10000;await refreshRecords();await perf.filter({hasText:/1 session/}).waitFor();
 const feed=page.getByTestId('home-recent-activity');await feed.getByTestId('home-activity-payment').filter({hasText:'Payment record created'}).waitFor();assert.equal(await feed.getByTestId('home-activity-payment').count(),1);
 const clubs=page.getByTestId('home-all-clubs');await clubs.getByRole('button',{name:'Show all my clubs',exact:true}).click();const a=clubs.getByTestId('home-club-club-a'),b=clubs.getByTestId('home-club-club-b');await a.getByText(/To pay \$90/).waitFor();await b.getByText(/To pay \$0/).waitFor();await b.getByRole('button',{name:'Open club',exact:true}).click();await page.getByRole('heading',{name:'Beta session'}).waitFor();await choose(room.name);await perf.filter({hasText:/1 session/}).waitFor();
 layout='live';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await page.locator('[data-dashboard-layout="live"]').waitFor();
 await page.screenshot({path:out+'/D08-D15-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true});
 // Gate 2: compare the same two clubs across Home, My Clubs, Players, Results and Payments.
 review=true;net=10000;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));
 const hm=page.getByTestId('home-payment-summary'),pm=page.getByTestId('payments-page-summary'),profileBalances=page.getByTestId('player-settlement-balances');
 const homeMetric=async (target,value)=>{const field=hm.getByTestId('home-payment-'+target).locator('.value');await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value)};
 const metric=async (root,label,value)=>{const field=root.locator('.metric').filter({has:page.getByText(label,{exact:true})}).locator('.value');await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value)};
 const goto=async name=>{await nav.getByRole('button',{name,exact:true}).click()};
 await homeMetric('receive','$100');await homeMetric('pay','$0');await homeMetric('confirmations','$0');
 const openClubs=async()=>{const toggle=clubs.getByRole('button',{name:'Show all my clubs',exact:true});if(await toggle.count())await toggle.click()};await openClubs();await a.getByText(/To pay \$0 · To receive \$100 · Awaiting confirmation \$0/).waitFor();await b.getByText(/To pay \$40 · To receive \$0 · Awaiting confirmation \$0/).waitFor();
 await page.screenshot({path:out+'/Gate2-'+engine.name()+'-'+role+'-'+width+'-before.png',fullPage:true});
 // A second device reports a transfer and a disputed claim. Re-read the ledger.
 reviewRows[0].status='payer_claimed';reviewRows[1].status='not_received';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await homeMetric('receive','$40');await homeMetric('confirmations','$60');
 await perf.click();await page.getByRole('heading',{name:user.name,exact:true}).waitFor();await metric(page,'Net result','+$100');
 await page.getByRole('tab',{name:'Payments',exact:true}).click();await metric(profileBalances,'To receive','$40');await metric(profileBalances,'Awaiting confirmation','$60');await metric(profileBalances,'Reported not received','$40');
 await page.getByText('Game saved-a · Transfer receipt-60',{exact:true}).waitFor();await page.getByText('Game saved-a · Transfer receipt-40',{exact:true}).waitFor();
 await page.screenshot({path:out+'/PL04-'+engine.name()+'-'+role+'-'+width+'-own.png',fullPage:true});
 await page.getByRole('button',{name:'‹ Back to Players',exact:true}).click();await page.locator('button.row').filter({has:page.getByText('Other',{exact:true})}).first().click();await page.getByRole('tab',{name:'Payments',exact:true}).click();
 if(role==='member'){await page.getByText('Individual payment details are restricted to the player and authorised club managers.',{exact:true}).waitFor();assert.equal(await profileBalances.count(),0)}else{await metric(profileBalances,'To pay','$40');await metric(profileBalances,'Awaiting confirmation','$60');await metric(profileBalances,'Reported not received','$40')}
 await page.screenshot({path:out+'/PL04-'+engine.name()+'-'+role+'-'+width+'-other.png',fullPage:true});
 await goto('Results');await metric(page,'Your net result','+$100');await page.getByRole('tab',{name:'Game records',exact:true}).click();await page.getByRole('button',{name:/Saved Alpha/}).click();const results=page.getByTestId('saved-game-results');await results.locator('.row').filter({hasText:user.name}).getByText('+$100',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Review game payments',exact:true}).click();await page.getByRole('button',{name:'Payment ledger',exact:true}).click();await page.getByRole('region',{name:'Game payment filter'}).waitFor();await metric(pm,'To receive','$40');await metric(pm,'Awaiting confirmation','$60');
 const confirm=async amount=>{await page.getByRole('tab',{name:'Confirmations',exact:true}).click();await page.getByTestId('clean-payment-rows').getByRole('button',{name:new RegExp('Other → Fixture Player.*\\
 console.log('PASS D08-D13 D15 '+engine.name()+' '+role+' '+width+': signed and incomplete results, private activity, club-specific balances and shared layout');
 console.log('PASS D02-D07 '+engine.name()+' '+role+' '+width+': empty tasks, separate access counters, saved RSVP states and club switch, verified save and full race/waitlist, clock crossing start, distinct breakdown');
 }catch(e){await page.screenshot({path:out+'/gate2-failed-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{});throw e}finally{await context.close()}
 }
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
+amount)}).click();const dlg=page.getByRole('dialog',{name:'Payment details'});await dlg.getByRole('button',{name:'Confirm received',exact:true}).click();await dlg.getByRole('button',{name:'Confirm status update',exact:true}).click();await dlg.waitFor({state:'hidden'});await page.getByText('Verified in the saved ledger as paid.',{exact:true}).waitFor()};
 await confirm(60);assert.equal(reviewRows[0].status,'paid');await metric(pm,'To receive','$40');await metric(pm,'Recorded paid','$60');await metric(pm,'Awaiting confirmation','$0');
 await page.getByRole('button',{name:'View saved game results',exact:true}).click();await results.locator('.row').filter({hasText:user.name}).getByText('+$100',{exact:true}).waitFor();
 reviewRows[1].status='payer_claimed';await goto('Home');await homeMetric('confirmations','$40');await hm.getByTestId('home-payment-confirmations').click();await metric(pm,'Awaiting confirmation','$40');await confirm(40);assert.equal(paymentWrites,2);await metric(pm,'To receive','$0');await metric(pm,'Recorded paid','$100');
 await goto('Results');await metric(page,'Your net result','+$100');await goto('Home');await homeMetric('receive','$0');await homeMetric('confirmations','$0');await perf.filter({hasText:/\$100(?:\.00)?\s*·\s*1 session/}).waitFor();await openClubs();await b.getByText(/To pay \$40 · To receive \$0 · Awaiting confirmation \$0/).waitFor();
 await page.screenshot({path:out+'/Gate2-'+engine.name()+'-'+role+'-'+width+'-after.png',fullPage:true});
 console.log('PASS PL04 PL07 R08 Gate2 '+engine.name()+' '+role+' '+width+': club A net +10000; receivable 10000 -> 4000 plus confirmation 6000 -> 4000 after partial confirmation -> 0 after two verified confirmations; club B payable 4000 unchanged; exact-account authorisation and original game links');
 assert.equal(writeCount,2);assert.deepEqual(errors,[]);
 console.log('PASS D08-D13 D15 '+engine.name()+' '+role+' '+width+': signed and incomplete results, private activity, club-specific balances and shared layout');
 console.log('PASS D02-D07 '+engine.name()+' '+role+' '+width+': empty tasks, separate access counters, saved RSVP states and club switch, verified save and full race/waitlist, clock crossing start, distinct breakdown');
 }finally{await context.close()}
 }
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
