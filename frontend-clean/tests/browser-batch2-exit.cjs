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
 const historicB={id:'saved-b',event_id:second.id,scheduled_at:now-7200,location:'Saved Beta',seats:9,status:'settled',player_count:2,results_token:null};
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
 if(review&&method==='POST'&&/^\/games\/saved-a\/transfers\/(receipt-60|receipt-40)\/respond$/.test(path)){const row=reviewRows.find(x=>path.includes('/'+x.id+'/')),body=req.postDataJSON();assert(row);assert.equal(body.action,'received');assert.equal(row.status,'payer_claimed');assert.equal(row.to,user.id);assert.deepEqual(body.review,{game_id:'saved-a',event_id:room.id,results_token:null,transfer_id:row.id,from:row.from,to:row.to,amount:row.amount,status:row.status,paid_at:row.paid_at,revision:row.payment_revision});row.status='paid';row.paid_at=clock;row.payment_revision='paid-'+(++paymentWrites);return send({ok:true,status:'paid'})}
 if(method!=='GET')return send({error:'Unexpected fixture write '+path},403);
 const qa={event_id:room.id,viewer_id:user.id,checked_at:clock,sources:{legacy_phone:true,unified:true},requests:approvals?[{id:'legacy-phone:req-a',source:'legacy-phone',event_id:room.id,request_id:'req-a',invitation_id:'inv-a',account_id:null,contact_id:'contact-a',name:'Pending player',expected_member:'Pending player',phone:null,scope:'club',game_id:null,role:'member',requested_at:now-100,expires_at:now+86400,recovery:false,rejoin:false,state:'pending'}]:[],count:approvals};
 const plan={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false,deadline_at:null,deadline_closed:false};
 const guest=answer?{...answer,display_name:user.name,arrival_option:answer.choice,updated_at:clock}:null;
 const board=(g,r,mine)=>({game:g,event:r,guests:mine?[mine]:[],players:[],options:['19:00'],responses:choices.slice(1),planning:plan,version:boardRevision});
 const ag=(g,r,isA)=>({event_id:r.id,viewer_id:user.id,role:r.role,checked_at:clock,complete:true,games:g.status==='scheduled'?[{id:g.id,event_id:r.id,scheduled_at:g.scheduled_at,status:g.status,seats:g.seats,available:isA?available:8,choices,answer:isA?answer:reply('no','not-coming'),registered:false,assigned_seat:null,waitlist:isA?waitlist:null,deadline_at:null,deadline_closed:false,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}}]:[]});
 const items=received?[{id:'direct',event_id:second.id,game_id:gameB.id,club:second.name,scope:'game',scheduled_at:gameB.scheduled_at,status:'not_requested',expires_at:now+86400,revoked_at:null,link_state:'active'}]:[];
 const historic={id:'saved-a',event_id:room.id,scheduled_at:now-7200,created_at:now-10000,location:'Saved Alpha',seats:9,status:'settled',player_count:2,results_token:null};
 const players=[{game_id:historic.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:10000,cashout:10000+net,net},{game_id:historic.id,user_id:'other',display_name:'Other',buy_ins:1,buy_in_total:10000,cashout:10000-net,net:-net}];
 const leaders=players.map(x=>({user_id:x.user_id,name:x.display_name,display_name:x.display_name,games_played:1,games_won:x.net>0?1:0,total_net:x.net,source_game_players:[{game_id:x.game_id,user_id:x.user_id}]}));
 const tr={id:'saved-transfer',game_id:historic.id,from:user.id,to:'other',amount:9000,status:'owed',created_at:now-3600};const transfers=review?reviewRows:[tr];
 const data={'/auth/me':user,'/events':[room,second],'/events/club-a':{...room,members:[{id:user.id,name:user.name,role},{id:'other',name:'Other',role:'member'}]},'/events/club-b':{...second,members:[{id:user.id,name:user.name,role:'member'}]},'/events/club-a/games':extraHistory?[game,historic]:[game],'/events/club-b/games':review?[gameB,historicB]:[gameB],'/events/club-a/history':extraHistory?[historic]:[],'/events/club-b/history':review?[historicB]:[],'/events/club-a/leaderboard':extraHistory?leaders:[],'/events/club-b/leaderboard':[],'/events/club-a/approval-queue':qa,'/events/club-a/dashboard-layout':{event_id:room.id,layout},'/events/club-b/dashboard-layout':{event_id:second.id,layout:'command'},'/events/club-a/settlement-ledger':extraHistory?{games:[historic],transfers}:{games:[],transfers:[]},'/events/club-b/settlement-ledger':review?{games:[historicB],transfers:[betaTransfer]}:{games:[],transfers:[]},'/games/game-a':{...game,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-b':{...gameB,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-a/rsvp-board':board(game,room,guest),'/games/game-b/rsvp-board':board(gameB,second,null),'/invitations/v1/capabilities':{enabled:true},'/invitations/v1/my-invitations':{viewer_id:user.id,complete:true,items},'/invitations/v1/my-games':{viewer_id:user.id,games:[]},'/invitations/v1/clubs/club-a/home-attendance':ag(game,room,true),'/invitations/v1/clubs/club-b/home-attendance':ag(gameB,second,false),'/invitations/v1/games/game-a':{game,club_access:true,choices,mine:guest,available,occupied:[],waitlist,planning:plan,result:null,transfers:[]}};
 if(path==='/games/saved-a')return missingDetail?send({error:'Missing fixture result'},404):send({...historic,game:historic,players,rsvps:[],transfers,format:'cash'});
 if(path==='/games/saved-a/settlement-control')return send({game_id:'saved-a',enabled:true,can_manage:role!=='member'});
 if(path==='/events/club-a/approval-queue'&&role!=='host')throw Error('Unpermitted approval queue read');
 return send(data[path]??{error:'Fixture read unavailable'},path in data?200:404)
 });
 review=true;extraHistory=true;game.status='cancelled';layout='live';
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));try{
 await page.clock.install({time:new Date(now*1000)});await page.goto(APP+'/?room=club-a');
 const nav=page.locator(width<=680?'.bottom':'.sidebar'),perf=page.getByTestId('home-performance-summary'),clubs=page.getByTestId('home-all-clubs'),a=clubs.getByTestId('home-club-club-a'),b=clubs.getByTestId('home-club-club-b');
 await page.locator('[data-dashboard-layout="live"]').waitFor();
 await perf.getByTestId('home-performance-net').filter({hasText:/^\+\$100(?:\.00)?$/}).waitFor();assert.equal(await perf.getByTestId('home-performance-sessions').innerText(),'1');
 // Gate 2: compare the same two clubs across Home, My Clubs, Players, Results and Payments.
 review=true;net=10000;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));
 const hm=page.getByTestId('home-payment-summary'),pm=page.getByTestId('payments-page-summary'),profileBalances=page.getByTestId('player-settlement-balances');
 const homeMetric=async (target,value)=>{const expected=value+'.00',field=hm.getByTestId('home-payment-'+target).locator('.value');await field.filter({hasText:expected}).waitFor();assert.equal(await field.innerText(),expected)};
 const metric=async (root,label,value)=>{const field=root.locator('.metric').filter({has:page.getByText(label,{exact:true})}).locator('.value');await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value)};
 // V2 shows one ledger view at a time. Visit the actual visible tab for each
 // amount and assert exact cents; do not weaken the underlying Gate 2 checks.
 const paymentMetric=async(label,value)=>{const tab=label==='To receive'?'Outstanding':label==='Awaiting confirmation'?'Confirmations':'History',title=label==='To receive'?"You're owed":label;const target=page.getByRole('tab',{name:tab,exact:true});if(await target.getAttribute('aria-selected')!=='true')await target.click();await metric(pm,title,value+'.00')};
 const goto=async name=>{await nav.getByRole('button',{name,exact:true}).click()};
 await homeMetric('receive','$100');await homeMetric('pay','$0');await homeMetric('confirmations','$0');
 const clubAmounts=async(card,pay,receive,confirmation)=>{for(const [key,value] of [['pay',pay],['receive',receive],['confirmation',confirmation]]){const field=card.getByTestId('club-balance-'+key);await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value)}};
 const openClubs=async()=>{const toggle=clubs.getByRole('button',{name:'Show all my clubs',exact:true});if(await toggle.count())await toggle.click()};await openClubs();await clubAmounts(a,'$0.00','$100.00','$0.00');await clubAmounts(b,'$40.00','$0.00','$0.00');
 await page.screenshot({path:out+'/Gate2-'+engine.name()+'-'+role+'-'+width+'-before.png',fullPage:true});
 // A second device reports a transfer and a disputed claim. Re-read the ledger.
 reviewRows[0].status='payer_claimed';reviewRows[1].status='not_received';await page.evaluate(()=>window.dispatchEvent(new Event('pkr:club-summary-changed')));await homeMetric('receive','$40');await homeMetric('confirmations','$60');
 await page.getByTestId('home-performance-open').click();await page.getByRole('heading',{name:user.name,exact:true}).waitFor();await metric(page,'Net result','+$100');
 await page.getByRole('tab',{name:'Payments',exact:true}).click();await metric(profileBalances,'To receive','$40');await metric(profileBalances,'Awaiting confirmation','$60');await metric(profileBalances,'Reported not received','$40');
 await page.getByText('Game saved-a · Transfer receipt-60',{exact:true}).waitFor();await page.getByText('Game saved-a · Transfer receipt-40',{exact:true}).waitFor();
 await page.screenshot({path:out+'/PL04-'+engine.name()+'-'+role+'-'+width+'-own.png',fullPage:true});
 await page.getByRole('button',{name:'‹ Back to Players',exact:true}).click();await page.locator('button.row').filter({has:page.getByText('Other',{exact:true})}).first().click();await page.getByRole('tab',{name:'Payments',exact:true}).click();
 if(role==='member'){await page.getByText('Individual payment details are restricted to the player and authorised club managers.',{exact:true}).waitFor();assert.equal(await profileBalances.count(),0)}else{await metric(profileBalances,'To pay','$40');await metric(profileBalances,'Awaiting confirmation','$60');await metric(profileBalances,'Reported not received','$40')}
 await page.screenshot({path:out+'/PL04-'+engine.name()+'-'+role+'-'+width+'-other.png',fullPage:true});
 await goto('Results');await metric(page,'Your net result','+$100');await page.getByRole('tab',{name:'Game records',exact:true}).click();await page.getByRole('button',{name:/Saved Alpha/}).first().click();const results=page.getByTestId('saved-game-results');await results.locator('.row').filter({hasText:user.name}).getByText('+$100',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Review game payments',exact:true}).click();await page.getByRole('button',{name:'Payment ledger',exact:true}).click();await page.getByRole('region',{name:'Game payment filter'}).waitFor();await paymentMetric('To receive','$40');await paymentMetric('Awaiting confirmation','$60');
 const confirm=async amount=>{
  await page.getByRole('tab',{name:'Confirmations',exact:true}).click();
  const row=page.getByTestId('clean-payment-rows').locator('button.payment-row').filter({has:page.getByText('Other → Fixture Player',{exact:true})}).filter({has:page.locator('.amount').filter({hasText:new RegExp('^'+String.fromCharCode(92)+'$'+amount+'(?:'+String.fromCharCode(92)+'.00)?$')})});
  await row.waitFor();assert.equal(await row.count(),1);await row.click();
  const dlg=page.getByRole('dialog',{name:'Payment details'});
  await dlg.getByRole('button',{name:'Confirm received',exact:true}).click();
  await dlg.getByRole('button',{name:'Confirm status update',exact:true}).click();
  await dlg.waitFor({state:'hidden'});
  await page.getByText('Verified in the saved ledger as paid.',{exact:true}).waitFor();
 };
 await confirm(60);assert.equal(reviewRows[0].status,'paid');await paymentMetric('To receive','$40');await paymentMetric('Recorded paid','$60');await paymentMetric('Awaiting confirmation','$0');
 await page.getByRole('button',{name:'View saved game results',exact:true}).click();await results.locator('.row').filter({hasText:user.name}).getByText('+$100',{exact:true}).waitFor();
 reviewRows[1].status='payer_claimed';await goto('Home');await homeMetric('confirmations','$40');await hm.getByTestId('home-payment-confirmations').click();await paymentMetric('Awaiting confirmation','$40');await confirm(40);assert.equal(paymentWrites,2);await paymentMetric('To receive','$0');await paymentMetric('Recorded paid','$100');
 await goto('Results');
 // The redesigned Results intentionally retains its last selected report.
 // Confirm the saved Game records selection, then use its visible Overview.
 const reports=page.getByRole('tablist',{name:'Results views'});
 const savedReport=reports.getByRole('tab',{name:'Game records',exact:true});
 await savedReport.and(page.locator('[aria-selected="true"]')).waitFor({state:'visible'});
 await reports.getByRole('tab',{name:'Overview',exact:true}).click();
 await metric(page,'Your net result','+$100');await goto('Home');await homeMetric('receive','$0');await homeMetric('confirmations','$0');await perf.getByTestId('home-performance-net').filter({hasText:/^\+\$100(?:\.00)?$/}).waitFor();assert.equal(await perf.getByTestId('home-performance-sessions').innerText(),'1');await openClubs();await clubAmounts(b,'$40.00','$0.00','$0.00');
 await page.screenshot({path:out+'/Gate2-'+engine.name()+'-'+role+'-'+width+'-after.png',fullPage:true});
 console.log('PASS PL04 PL07 R08 Gate2 '+engine.name()+' '+role+' '+width+': club A net +10000; receivable 10000 -> 4000 plus confirmation 6000 -> 4000 after partial confirmation -> 0 after two verified confirmations; club B payable 4000 unchanged; exact-account authorisation and original game links');
 assert.equal(writeCount,0,'Gate 2 performs no RSVP writes');assert.deepEqual(errors,[]);
 }catch(e){await page.screenshot({path:out+'/gate2-failed-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{});throw e}finally{await context.close()}
 }
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
