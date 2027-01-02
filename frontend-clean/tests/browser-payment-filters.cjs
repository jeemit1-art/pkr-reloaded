'use strict';
// PAY03: replay original clean-workspace filter assertions on both browser engines.
// Synthetic saved records, isolated API only; no writes.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const out='artifacts/payment-filter-evidence';fs.mkdirSync(out,{recursive:true});
(async()=>{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});try{
 for(const role of ['host','cohost','member'])for(const width of [320,390,768,1440]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const now=Math.floor(Date.parse('2026-12-31T15:00:00Z')/1000),room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled',results_token:'fixture-results'},historic={...saved,id:'historical-game',historical_import:true,payment_history:'unverified'};
  const transfers=[{id:'due',game_id:saved.id,from:'fixture-user',from_name:'Fixture Host',to:'player-b',to_name:'Player B',amount:12500,status:'owed',created_at:now-600},{id:'pending',game_id:saved.id,from:'player-b',from_name:'Player B',to:'fixture-user',to_name:'Fixture Host',amount:7500,status:'payer_claimed',created_at:Math.floor(Date.parse('2026-11-30T15:00:00Z')/1000)},{id:'paid',game_id:saved.id,from:'fixture-user',from_name:'Fixture Host',to:'player-c',to_name:'Player C',amount:6000,status:'paid',paid_at:now-80000,created_at:now-86400},{id:'other',game_id:saved.id,from:'player-c',from_name:'Player C',to:'player-b',to_name:'Player B',amount:9000,status:'not_received'}];
  let partial=false,reminderOutcome='not_confirmed',homeCase='base';const calls=[];await context.addInitScript(()=>localStorage.setItem('pkr_token','isolated-test-only'));
  await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin==='http://127.0.0.1:3000')return r.continue();if(u.origin!=='http://127.0.0.1:8787')return r.abort();if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':'http://127.0.0.1:3000','access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization,content-type'}});
   calls.push(r.request().method());assert.equal(r.request().method(),'GET');
   const savedGames=partial||homeCase==='incomplete'?[saved,historic]:[saved];
   const paymentRows=homeCase==='zero'?[]:homeCase==='disputed'?[...transfers,{id:'disputed-receive',game_id:saved.id,from:'player-c',from_name:'Player C',to:'fixture-user',to_name:'Fixture Host',amount:2345,status:'not_received',created_at:now-86400}]:transfers;
   const rows={'/auth/me':{id:'fixture-user',name:'Fixture Host',avatar_url:null},'/events':[room],'/events/fixture-room':{...room,members:[{id:'fixture-user',name:'Fixture Host',role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}]},'/events/fixture-room/games':[game,...savedGames],'/events/fixture-room/history':savedGames,'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/approval-queue':{event_id:room.id,viewer_id:'fixture-user',checked_at:now,sources:{legacy_phone:true,unified:true},requests:[],count:0},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:savedGames,transfers:paymentRows},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/fixture-game/change-history':{game_id:game.id,kind:u.searchParams.get('kind'),rows:[],next_offset:null,note:'Fixture audit records'}};
   if(u.pathname==='/games/settled-game/transfers/due/reminder-history')rows[u.pathname]={event_id:room.id,game_id:saved.id,transfer_id:'due',viewer_id:'fixture-user',current_status:'owed',checked_at:now,reminder_count:reminderOutcome==='accepted'?1:0,latest:{attempted_at:now-300,outcome:reminderOutcome,accepted:reminderOutcome==='accepted'?1:0},next_eligible_at:now+86400,schedule:'scheduled',history_may_be_incomplete:true};
   return r.fulfill({status:u.pathname in rows?200:404,contentType:'application/json',headers:{'access-control-allow-origin':'http://127.0.0.1:3000','access-control-allow-credentials':'true'},body:JSON.stringify(rows[u.pathname]||{error:'Unknown fixture route'})});
  });

 const page=await context.newPage();try{
 await page.clock.setFixedTime(new Date(now*1000));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:3000',{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
 const nav=page.locator(width<=680?'.bottom':'.sidebar');
 if(width===390||width===1440){
  const home=()=>nav.getByRole('button',{name:'Home',exact:true}).click(),homeSummary=page.getByTestId('home-payment-summary');
  async function expectHome(values){
   await page.locator('[data-testid="home-payment-summary"][aria-busy="false"]').waitFor();
   assert.equal(await homeSummary.count(),1,'Exactly one Home payment summary');
   assert.equal(await page.getByTestId('payments-page-summary').count(),0,'Payment workspace is removed when Home opens');
   for(const [target,value] of Object.entries(values)){
    const field=homeSummary.getByTestId('home-payment-'+target).locator('.value');
    await field.filter({hasText:value}).waitFor();assert.equal(await field.innerText(),value);
   }
  }
  const cases=[
   ['base',{'pay':'$125.00','receive':'$0.00','confirmations':'$75.00'}],
   ['zero',{'pay':'$0.00','receive':'$0.00','confirmations':'$0.00'}],
   ['disputed',{'pay':'$125.00','receive':'$23.45','confirmations':'$75.00'}],
   ['incomplete',{'pay':'—','receive':'—','confirmations':'—'}]
  ];
  for(const [name,expected] of cases){
   homeCase=name;await home();await expectHome(expected);
   for(const [target,title] of [['pay','You owe'],['receive',"You're owed"],['confirmations','Awaiting confirmation']]){
    await homeSummary.getByTestId('home-payment-'+target).click();
    const payment=page.getByTestId('payments-page-summary').locator('.payment-summary');
    await payment.waitFor();await homeSummary.waitFor({state:'detached'});
    const metric=payment.getByRole('button',{name:new RegExp('^'+title+'\\s')}).locator('.value');
    await metric.filter({hasText:expected[target]}).waitFor();
    assert.equal(await metric.innerText(),expected[target]);
    assert.equal(await page.getByRole('tab',{name:target==='confirmations'?'Confirmations':'Outstanding',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('combobox',{name:'Direction',exact:true}).inputValue(),target==='pay'?'To pay':target==='receive'?'To receive':'All');
    assert.equal(await page.getByTestId('payments-page-summary').count(),1);assert.equal(await page.getByRole('button',{name:'My payments',exact:true}).getAttribute('aria-pressed'),'true');
    if(name==='disputed'&&target==='receive')await page.getByTestId('clean-payment-rows').getByText('Player C → Fixture Host',{exact:true}).waitFor();
    if(name==='zero')await page.getByText('No payments match these filters.',{exact:true}).waitFor();
    if(name==='incomplete')await page.getByText('Some historical payment evidence is unavailable or unverified. Totals are withheld; only available saved records are listed.',{exact:true}).waitFor();
    if(target==='receive'&&name==='disputed')await page.screenshot({path:out+'/D01-'+engine.name()+'-'+role+'-'+width+'-payment.png'});
    await home();await expectHome(expected);
   }
   await page.screenshot({path:out+'/D01-'+engine.name()+'-'+role+'-'+width+'-'+name+'-home.png'});
  }
  homeCase='base';await home();await expectHome(cases[0][1]);
  console.log('PASS D01 '+engine.name()+' '+role+' '+width+': zero, disputed, pending, incomplete; Home and personal Payments exact values and filters');
 }
 await nav.getByRole('button',{name:'Payments',exact:true}).click();
 await page.getByTestId('payments-page-summary').waitFor();assert.equal(await page.getByRole('button',{name:'My payments',exact:true}).getAttribute('aria-pressed'),'true');
 assert.equal(await nav.getByRole('button',{name:'Payments',exact:true}).getAttribute('aria-current'),'page');
 await page.getByTestId('home-payment-summary').waitFor({state:'detached'});
 // All widths exercise history-driven navigation, including the formerly failing 320px case.
 await page.goBack();await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByTestId('payments-page-summary').waitFor({state:'detached'});
 await page.goForward();await page.getByTestId('payments-page-summary').waitFor();await page.getByTestId('home-payment-summary').waitFor({state:'detached'});
 assert.equal(await nav.getByRole('button',{name:'Payments',exact:true}).getAttribute('aria-current'),'page');
 console.log('PASS D01 exclusive Home and Payments, history back/forward '+engine.name()+' '+role+' '+width);
 const rows=page.getByTestId('clean-payment-rows'),tab=name=>page.getByRole('tab',{name,exact:true});
 const status=page.getByRole('combobox',{name:'Status',exact:true}),direction=page.getByRole('combobox',{name:'Direction',exact:true}),search=page.getByRole('searchbox',{name:'Search payment records'});
 const due='Fixture Host → Player B',paid='Fixture Host → Player C',pending='Player B → Fixture Host',foreign='Player C → Player B';
 const checkRows=async names=>{
  await page.waitForFunction(names=>{const records=[...document.querySelectorAll('[data-testid="clean-payment-rows"] .payment-row .copy strong')].map(e=>e.textContent);return JSON.stringify(records.sort())===JSON.stringify(names.slice().sort())},names);
  assert.equal(await rows.locator('.payment-row').count(),names.length);
 };
 const choices=async expected=>assert.deepEqual(await status.locator('option').allTextContents(),expected);
 await checkRows([due]);assert.equal(await rows.getByTestId('payment-age').innerText(),'Recorded today · due date not recorded');await choices(['All','Outstanding','Reported not received']);assert.equal(await status.inputValue(),'All');
 if(width===390){
  await rows.getByText(due,{exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Payment details',exact:true});
  await dialog.getByRole('button',{name:'View reminder history',exact:true}).click();
  const history=dialog.getByRole('region',{name:'Payment reminder history',exact:true});
  await history.getByText('Provider acceptance not confirmed',{exact:true}).waitFor();await history.getByText('Saved provider-accepted reminder count: 0',{exact:true}).waitFor();
  reminderOutcome='suppressed';await history.getByRole('button',{name:'Refresh reminder history'}).click();await history.getByText('Suppressed by notification policy',{exact:true}).waitFor();await history.getByText('Saved provider-accepted reminder count: 0',{exact:true}).waitFor();
  reminderOutcome='accepted';await history.getByRole('button',{name:'Refresh reminder history'}).click();await history.getByText('Provider accepted — receipt not confirmed',{exact:true}).waitFor();await history.getByText('Saved provider-accepted reminder count: 1',{exact:true}).waitFor();
  await history.getByText(/Next eligible:/).scrollIntoViewIfNeeded();await page.screenshot({path:out+'/PAY13-'+engine.name()+'-'+role+'-390.png'});
  await history.getByRole('button',{name:'Close reminder history'}).click();await dialog.getByRole('button',{name:'Done',exact:true}).click();await checkRows([due]);
  console.log('PASS PAY13 '+engine.name()+' '+role+': unconfirmed, suppressed, accepted and eligibility; no writes');
 }
 await status.selectOption('Outstanding');await direction.selectOption('To pay');await search.fill('Player B');await checkRows([due]);
 await tab('History').click();await checkRows([paid]);assert.equal(await rows.getByTestId('payment-age').count(),0);assert.equal(await direction.inputValue(),'All');assert.equal(await search.inputValue(),'');assert.equal(await status.inputValue(),'All');
 await choices(['All','Recorded paid','Historical / unverified']);
 await status.selectOption('Recorded paid');await checkRows([paid]);assert.match(await rows.innerText(),/\$60/);
 await search.fill('does not exist');await page.getByText('No payments match these filters.',{exact:true}).waitFor();
 await search.clear();await checkRows([paid]);assert.equal(await status.inputValue(),'Recorded paid');
 await page.screenshot({path:out+'/'+engine.name()+'-'+role+'-'+width+'-paid-history.png'});
 await search.fill('Player C');await direction.selectOption('To pay');await tab('Outstanding').click();await checkRows([due]);assert.equal(await search.inputValue(),'');assert.equal(await status.inputValue(),'All');assert.equal(await direction.inputValue(),'All');
 await direction.selectOption('To receive');await page.getByText('No payments match these filters.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Advanced filters',exact:true}).click();await page.getByRole('button',{name:'Clear filters',exact:true}).click();await checkRows([due]);assert.equal(await direction.inputValue(),'All');
 await tab('Confirmations').click();await checkRows([pending]);assert.equal(await rows.getByTestId('payment-age').innerText(),'31 days since recording · due date not recorded');await page.screenshot({path:out+'/PAY12-'+engine.name()+'-'+role+'-'+width+'-prior-month.png'});await choices(['Awaiting confirmation']);assert.equal(await status.inputValue(),'Awaiting confirmation');
 await tab('Outstanding').click();await checkRows([due]);assert.equal(await status.inputValue(),'All');
 await page.screenshot({path:out+'/'+engine.name()+'-'+role+'-'+width+'-outstanding.png'});
 if(role!=='member'){
  await page.getByRole('button',{name:'Club payments',exact:true}).click();await checkRows([due,foreign]);
  await status.selectOption('Reported not received');await checkRows([foreign]);assert.equal(await rows.getByTestId('payment-age').innerText(),'Recording date unavailable · due date not recorded');await page.screenshot({path:out+'/PAY12-'+engine.name()+'-'+role+'-'+width+'-unknown.png'});await tab('History').click();await checkRows([paid]);assert.equal(await status.inputValue(),'All');await status.selectOption('Recorded paid');await checkRows([paid]);
  await page.getByRole('button',{name:'My payments',exact:true}).click();await checkRows([due]);assert.equal(await status.inputValue(),'All');assert.equal(await tab('Reconciliation').count(),0);
 }else assert.equal(await page.getByRole('button',{name:'Club payments',exact:true}).count(),0);
 assert.deepEqual(errors,[]);assert(calls.length>0&&calls.every(c=>c==='GET'));
 console.log('PASS PAY12 '+engine.name()+' '+role+' '+width+': today, prior-month and paid exclusion'+(role==='member'?'':' plus missing date'));
 console.log('PASS PAY03 paid history, search clear, legal status choices, direction and tab resets; '+engine.name()+' '+role+' '+width);
 }catch(e){await page.screenshot({path:out+'/navigation-failed-'+engine.name()+'-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{});console.error('Failed case',engine.name(),role,width,await page.locator('.content').evaluate(el=>({headings:[...el.querySelectorAll('h1,h2')].map(x=>x.textContent),home:el.querySelectorAll('[data-testid="home-payment-summary"]').length,payments:el.querySelectorAll('[data-testid="payments-page-summary"]').length})).catch(()=>null));throw e}finally{await context.close()}
 }
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
