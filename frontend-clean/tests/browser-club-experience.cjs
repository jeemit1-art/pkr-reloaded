const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',api='http://127.0.0.1:8787',out='artifacts/club-experience';
fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch();try{
for(const [role,width] of [['host',390],['member',1440]]){
 const now=Math.floor(Date.now()/1000),room={id:'club-a',name:'QA Club A',role,status:'active'},second={id:'club-b',name:'QA Club B',role:'member',status:'active'};
 const me={id:'qa-a',name:'QA Player A',avatar_url:null,plan:'trial',is_active:true,trial_active:true},members=[{id:me.id,name:me.name,role},{id:'qa-b',name:'QA Player B',role:'member'}],game={id:'upcoming-a',event_id:room.id,scheduled_at:now+86400*5,location:'QA Venue',seats:9,status:'scheduled',player_count:0},saved={...game,id:'saved-a',scheduled_at:now-86400*5,status:'settled',location:'QA Saved Venue',player_count:2};
 const date=ts=>new Date(ts*1000+36000000).toISOString().slice(0,16);
 const options=[Math.floor((now+86400*6)/60)*60,Math.floor((now+86400*7)/60)*60],closes=Math.floor((now+86400)/60)*60;
 const makePoll=()=>({id:'poll-a',event_id:room.id,title:'QA next session',options,status:'open',closes_at:closes,selected_index:null,created_at:now,counts:[0,0],my_vote:null});
 const makeSeason=()=>({id:'season-a',event_id:room.id,name:'QA season',starts_at:Math.floor((now-86400*30)/60)*60,ends_at:Math.floor((now+86400*30)/60)*60,points_first:10,points_second:6,points_third:3,points_other:1});
 let polls=role==='member'?[makePoll()]:[],seasons=role==='member'?[makeSeason()]:[],expenses=[],writes=[],badLedger=false,crossClub=false,removeSecond=false;
 let announcements=role==='member'?[{id:'announcement-a',event_id:room.id,title:'QA club update',message:'Friday dinner',created_at:now}]:[],mealChoice=null;
 const roster=members.map((m,i)=>({game_id:saved.id,user_id:m.id,display_name:m.name,seat_number:i+1,buy_ins:1,buy_in_total:10000,cashout:i?8000:12000,net:i?-2000:2000}));
 const leaders=members.map((m,i)=>({user_id:m.id,display_name:m.name,games_played:1,games_won:i?0:1,total_net:i?-2000:2000,biggest_win:i?0:2000,biggest_loss:i?-2000:0,last_played:saved.scheduled_at,source_game_players:[{game_id:saved.id,user_id:m.id}]}));
 const transfer={id:'record-a',game_id:saved.id,from:'qa-a',from_name:me.name,to:'qa-b',to_name:members[1].name,amount:2000,status:'owed',paid_at:null};
 const savedB={...saved,id:'saved-b',event_id:second.id,location:'QA Saved Venue B'},transferB={...transfer,id:'record-b',game_id:savedB.id,from:'qa-b',from_name:members[1].name,to:me.id,to_name:me.name,amount:4000};
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',acceptDownloads:true,reducedMotion:'reduce'});
 await context.addInitScript(()=>localStorage.setItem('pkr_token','fixture-only'));
 const errors=[];await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url()),method=request.method();
  if(u.origin===origin)return route.continue();if(u.origin!==api)return route.abort();
  const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,POST,PUT','access-control-allow-headers':'authorization,content-type'};
  const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(data)});
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  const p=u.pathname;
  if(method!=='GET'){
   const body=request.postDataJSON()||{};writes.push({p,method,body});
   if(p==='/events/club-a/date-polls'&&method==='POST'&&role==='host'){assert.equal(body.title,'QA next session');assert.deepEqual(body.options,options);polls=[makePoll()];return reply({ok:true,id:'poll-a'})}
   if(p==='/events/club-a/date-polls/poll-a/vote'&&method==='PUT'){assert.equal(body.option_index,1);polls=[{...polls[0],my_vote:1,counts:[0,1]}];return reply({ok:true,option_index:1})}
   if(p==='/events/club-a/date-polls/poll-a/close'&&method==='POST'&&role==='host'){assert.equal(body.selected_index,1);polls=[{...polls[0],status:'closed',selected_index:1}];return reply({ok:true,winning_date:options[1]})}
   if(p==='/events/club-a/seasons'&&method==='POST'&&role==='host'){assert.equal(body.name,'QA season');seasons=[makeSeason()];return reply({ok:true,id:'season-a'})}
   if(p==='/events/club-a/shared-expenses'&&method==='POST'&&role==='host'){assert.equal(body.amount_cents,1001);assert.equal(body.category,'food');assert.deepEqual([...body.member_ids].sort(),['qa-a','qa-b']);expenses=[{id:'expense-a',event_id:room.id,game_id:null,category:'food',title:body.title,notes:null,amount_cents:1001,paid_by_user_id:me.id,created_by:me.id,status:'proposed',created_at:now,shares:[{user_id:'qa-a',share_cents:501,status:'proposed',responded_at:null},{user_id:'qa-b',share_cents:500,status:'proposed',responded_at:null}]}];return reply({ok:true,id:'expense-a'})}
   if(p==='/events/club-a/shared-expenses/expense-a/respond'&&method==='PUT'){assert.equal(body.status,'accepted');expenses[0].shares[0]={...expenses[0].shares[0],status:'accepted',responded_at:now};return reply({ok:true,status:'accepted'})}
   if(p==='/events/club-a/coordination/announcements'&&method==='POST'&&role==='host'){assert.deepEqual(body,{title:'QA club update',message:'Friday dinner'});announcements=[{id:'announcement-a',event_id:room.id,...body,created_at:now}];return reply({ok:true,id:'announcement-a'},201)}
   if(p==='/events/club-a/coordination/announcements/announcement-a/withdraw'&&method==='POST'&&role==='host'){announcements=[];return reply({ok:true,id:'announcement-a'})}
   if(p==='/events/club-a/coordination/meals/upcoming-a'&&method==='PUT'){assert.equal(body.expected,mealChoice);assert(['vegetarian',null].includes(body.choice));mealChoice=body.choice;return reply({ok:true,game_id:'upcoming-a',choice:mealChoice})}
   throw Error('Unexpected write '+method+' '+p);
  }
  if(p==='/events/club-a/coordination')return reply({event_id:room.id,member_id:me.id,manager:role==='host',announcements,meals:[{id:game.id,event_id:room.id,scheduled_at:game.scheduled_at,location:game.location,my_choice:mealChoice,...(role==='host'?{counts:{standard:1,vegetarian:mealChoice==='vegetarian'?1:0,none:0}}:{})}]});
  const data={'/auth/me':me,'/events':removeSecond?[room]:[room,second],'/events/club-a':{...room,members},'/events/club-b':{...second,members},'/events/club-a/games':[game,saved],'/events/club-a/history':[saved],'/events/club-a/leaderboard':leaders,'/events/club-a/join-requests':{requests:[]},'/events/club-a/dashboard-layout':{event_id:room.id,layout:'command'},'/events/club-a/settlement-ledger':{games:[saved],transfers:[transfer]},'/events/club-b/games':crossClub?[savedB]:[],'/events/club-b/history':crossClub?[savedB]:[],'/events/club-b/settlement-ledger':badLedger?{games:[saved],transfers:[]}:crossClub?{games:[savedB],transfers:[transferB]}:{games:[],transfers:[]},'/games/upcoming-a':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/upcoming-a/rsvp-board':{game,event:room,guests:[],players:[]},'/games/saved-a':{...saved,players:roster,rsvps:[],transfers:[transfer]},'/events/club-a/date-polls':{polls},'/events/club-a/seasons':{seasons},'/events/club-a/seasons/season-a/standings':{season:makeSeason(),settled_games:1,basis:'Saved results',standings:[{user_id:me.id,display_name:me.name,points:10,games_played:1,first_places:1,podiums:1,identity_review_required:false}]},'/events/club-a/shared-expenses':{expenses,members:members.map(m=>({user_id:m.id,display_name:m.name})),note:'Separate proposals'}};
  return reply(data[p]??{error:'Unavailable in fixture'},p in data?200:404);
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
 const nav=page.locator(width<=820?'.bottom':'.sidebar');
 async function open(name){await page.getByRole('button',{name:new RegExp('^'+name)}).click();const d=page.getByRole('dialog',{name,exact:true});await d.waitFor();return d}
 async function close(d){await d.getByRole('button',{name:'Close club tools',exact:true}).click();await d.waitFor({state:'hidden'})}
 async function confirm(d){await d.getByRole('button',{name:'Confirm change',exact:true}).click();await d.getByText('Saved record verified.',{exact:true}).waitFor()}
 let d=await open('Game-night availability');
 if(role==='host'){
  await d.getByLabel('Poll title').fill('QA next session');for(let i=0;i<2;i++)await d.getByLabel('Proposed date '+(i+1)+' (Brisbane)').fill(date(options[i]));await d.getByLabel('Voting deadline (Brisbane)').fill(date(closes));
  await d.getByRole('button',{name:'Review date poll'}).click();assert.equal(writes.length,0);await confirm(d);
 }else{await d.getByRole('heading',{name:'QA next session'}).waitFor();assert.equal(await d.getByRole('button',{name:'Review date poll'}).count(),0)}
 await d.getByRole('button',{name:'Vote',exact:true}).nth(1).click();await confirm(d);await d.getByText('1 vote(s) · Your vote',{exact:true}).waitFor();
 if(role==='host'){await d.getByRole('button',{name:'Select & close'}).nth(1).click();await confirm(d);await d.getByText('1 vote(s) · Your vote · Selected',{exact:true}).waitFor()}
 await page.screenshot({path:out+'/polls-'+role+'.png'});await close(d);
 d=await open('My clubs & recorded balances');await d.getByRole('heading',{name:'QA Club B'}).waitFor();const firstClub=d.locator('.pkr-club-card').filter({has:page.getByRole('heading',{name:'QA Club A',exact:true})});assert.equal(await firstClub.count(),1,'Club A card not found: '+await d.innerText());const clubAmounts=async(card,pay,receive,confirmation)=>{for(const [key,value] of [['pay',pay],['receive',receive],['confirmation',confirmation]]){const field=card.getByTestId('club-balance-'+key);await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value)}};await clubAmounts(firstClub,'$20.00','$0.00','$0.00');await firstClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();const metric=label=>d.locator('.metric').filter({has:page.getByText(label,{exact:true})}).locator('.value');assert.equal(await metric('My clubs').innerText(),'2');assert.equal(await metric('To pay').innerText(),'$20');assert.equal(await metric('To receive').innerText(),'$0');assert.equal(await metric('Awaiting confirmation').innerText(),'$0');transfer.status='payer_claimed';transfer.amount=12500;await d.getByRole('button',{name:'Refresh my clubs'}).click();await clubAmounts(firstClub,'$0.00','$0.00','$125.00');await firstClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();assert.equal(await metric('To pay').innerText(),'$0');assert.equal(await metric('Awaiting confirmation').innerText(),'$125');transfer.status='owed';transfer.amount=2000;badLedger=true;await d.getByRole('button',{name:'Refresh my clubs'}).click();await d.getByText('Some payment evidence is unavailable. Combined totals are withheld.').waitFor();assert.equal(await metric('To pay').innerText(),'—');assert.equal(await metric('To receive').innerText(),'—');await d.getByText('Personal balances unavailable',{exact:true}).waitFor();await clubAmounts(firstClub,'$20.00','$0.00','$0.00');await firstClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();await page.screenshot({path:out+'/clubs-'+role+'.png'});
 badLedger=false;crossClub=true;transfer.amount=9000;await d.getByRole('button',{name:'Refresh my clubs'}).click();
 await clubAmounts(firstClub,'$90.00','$0.00','$0.00');await firstClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();
 const secondClub=d.locator('.pkr-club-card').filter({has:page.getByRole('heading',{name:'QA Club B',exact:true})});
 await clubAmounts(secondClub,'$0.00','$40.00','$0.00');await secondClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();
 assert.equal(await metric('To pay').innerText(),'$90');assert.equal(await metric('To receive').innerText(),'$40');
 await page.screenshot({path:out+'/PAY05-'+role+'-two-clubs.png'});
 removeSecond=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await d.getByRole('heading',{name:'QA Club B',exact:true}).waitFor({state:'detached'});
 await clubAmounts(firstClub,'$90.00','$0.00','$0.00');await firstClub.getByText('Reported not received: 0 ($0, included in due amounts)',{exact:true}).waitFor();
 assert.equal(await metric('My clubs').innerText(),'1');assert.equal(await metric('To receive').innerText(),'$0');assert.equal(await metric('To pay').innerText(),'$90');
 await page.screenshot({path:out+'/PAY05-'+role+'-revoked-club.png'});console.log('PASS PAY05 '+role+' '+width+': $90 payable / $40 receivable remain separate, revoked club removed on resume');
 await close(d);removeSecond=false;crossClub=false;transfer.amount=2000;
 d=await open('Game-night expenses');await d.getByText('No saved shared expense proposals.').waitFor();
 if(role==='host'){await d.getByLabel('Expense description').fill('QA shared meal');await d.getByLabel('Total AUD').fill('10.01');await d.getByLabel('Paid by',{exact:true}).selectOption(me.id);await d.getByLabel('Include QA Player A').check();await d.getByLabel('Include QA Player B').check();await d.getByRole('button',{name:'Review expense proposal'}).click();await confirm(d);await d.getByRole('button',{name:'Accept my share'}).click();await confirm(d);assert.equal(expenses[0].shares[0].status,'accepted')}else assert.equal(await d.getByRole('button',{name:'Review expense proposal'}).count(),0);
 await page.screenshot({path:out+'/expenses-'+role+'.png'});await close(d);
 d=await open('Companion schedule display');await d.getByText('QA Venue',{exact:true}).waitFor();assert.equal(await d.getByText('QA Player B',{exact:true}).count(),0);assert.equal(await d.getByRole('button',{name:/start|play|buy-in/i}).count(),0);await close(d);
 d=await open('Announcements & catering');await d.getByRole('heading',{name:'Club announcements',exact:true}).waitFor();
 const beforeCoordination=writes.length;
 if(role==='host'){
  await d.getByLabel('Announcement title').fill('QA club update');await d.getByLabel('Announcement message').fill('Friday dinner');
  await d.getByRole('button',{name:'Review announcement',exact:true}).click();assert.equal(writes.length,beforeCoordination);await confirm(d);
 }else{assert.equal(await d.getByRole('button',{name:'Review announcement',exact:true}).count(),0);assert.equal(await d.getByRole('button',{name:'Withdraw',exact:true}).count(),0)}
 await d.getByText('QA club update',{exact:true}).waitFor();
 if(role==='host')await d.getByText('Club totals: 1 standard · 0 vegetarian · 0 no meal',{exact:true}).waitFor();
 else assert.equal(await d.getByText(/Club totals:/).count(),0);
 await d.getByRole('button',{name:'Vegetarian meal',exact:true}).click();await confirm(d);await d.getByText('My preference: Vegetarian meal',{exact:true}).waitFor();
 await d.getByRole('button',{name:'Clear my choice',exact:true}).click();await confirm(d);await d.getByText('My preference: No preference recorded',{exact:true}).waitFor();
 if(role==='host'){await d.getByRole('button',{name:'Withdraw',exact:true}).click();await confirm(d);await d.getByText('No active announcements.',{exact:true}).waitFor()}
 assert.equal(writes.length-beforeCoordination,role==='host'?4:2);
 await page.screenshot({path:out+'/coordination-'+role+'.png'});await close(d);
 await nav.getByRole('button',{name:'Results',exact:true}).click();await page.getByRole('heading',{name:'Results',level:1,exact:true}).waitFor();
 d=await open('League seasons');if(role==='host'){await d.getByLabel('Season name').fill('QA season');await d.getByLabel('Season start (Brisbane)').fill(date(makeSeason().starts_at));await d.getByLabel('Season end (Brisbane)').fill(date(makeSeason().ends_at));await d.getByRole('button',{name:'Review season'}).click();await confirm(d)}else{await d.getByRole('button',{name:/QA season/}).waitFor();assert.equal(await d.getByRole('button',{name:'Review season'}).count(),0)}
 await d.getByRole('button',{name:/QA season/}).click();await d.getByText('10 pts',{exact:true}).waitFor();await page.screenshot({path:out+'/leagues-'+role+'.png'});await close(d);
 d=await open('My recorded statistics');await d.getByRole('button',{name:'Export my recorded results'}).waitFor();assert(await d.getByRole('button',{name:'Export my recorded results'}).isEnabled(),'Personal export not verified: '+await d.innerText());await d.getByRole('button',{name:'Export my recorded results'}).click();const download=page.waitForEvent('download');await d.getByRole('button',{name:'Confirm personal CSV export'}).click();assert.equal((await download).suggestedFilename(),'PKR-my-recorded-results.csv');await close(d);
 await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();await page.getByRole('heading',{name:'Account & settings'}).waitFor();d=await open('Help & support');await d.getByRole('button',{name:'Prepare support details'}).click();const details=await d.getByLabel('Support details').inputValue();assert(!/qa-a|fixture-only|QA Player|QA Club/.test(details));await close(d);
 assert.deepEqual(errors,[]);assert.equal(writes.length,role==='host'?10:3);console.log('PASS verified club experience',role,width);await context.close()
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
