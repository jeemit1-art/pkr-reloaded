'use strict';
const {openCompleteOverview}=require('./v5-home-navigation.cjs');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {BASE,API,FIXED_TIME,room,user,initialStorage,createFixture,upcoming,settled,liveGame,transfersFor}=require('../scripts/launch-fixture.cjs');
const wait=(p,ms=10000)=>p.waitFor({state:'visible',timeout:ms});
const visibleText=async(p,regex)=>{await wait(p);assert.match(await p.innerText(),regex)};
const csv='session_id,date,venue,player,buy_in,cash_out\nhist-one,2025-03-01,Example room,Example A,100,120\nhist-one,2025-03-01,Example room,Example B,100,80\n';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const theme of ['dark','light'])for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:width<500?873:1000},serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane'});
  const fixture=createFixture();let live=false;const planning=new Map();
  let rsvpPolicy={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false},policyWrites=0;
  await ctx.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin===BASE)return route.continue();if(u.origin!==API&&u.origin!=='http://localhost:8787')return route.abort();
   const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
   const send=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(data)});
   if(req.method()==='OPTIONS')return send({});
   if(req.method()==='GET'&&u.pathname==='/games/'+upcoming.id+'/rsvp-board')return send({...fixture.resolve(u,req.method(),req.postData()),planning:{...rsvpPolicy,deadline_at:rsvpPolicy.rsvp_deadline_hours?upcoming.scheduled_at-rsvpPolicy.rsvp_deadline_hours*3600:null,deadline_closed:false}});
   if(req.method()==='PUT'&&u.pathname==='/games/'+upcoming.id+'/rsvp-policy'){policyWrites++;rsvpPolicy=req.postDataJSON();return route.abort();}
   if(req.method()==='POST'&&u.pathname==='/events/'+room.id+'/historical-imports/preview'){
    const data=JSON.parse(req.postData()||'{}');assert.equal(data.source_id,'hist-one');assert.equal(data.time,'19:00');
    assert.deepEqual(data.rows.map(r=>[r.member_id,r.buy_ins,r.buy_in_total,r.cashout]),[[user.id,2,10000,12000],['launch-player-1',2,10000,8000]]);
    return send({preview_hash:'a'.repeat(64),review:{...data,event_id:room.id,total:20000,payment_history:'unverified',rows:data.rows.map((r,i)=>({...r,member_name:i?'Jordan Lee':'Alex Morgan',net:r.cashout-r.buy_in_total}))},conflicts:[],already_imported:null,can_import:true});
   }
   if(req.method()==='POST'&&u.pathname==='/events/'+room.id+'/historical-imports')throw Error('No official posting is allowed in this browser fixture');
   if(u.pathname.startsWith('/events/'+room.id+'/host-planning/')){
    const kind=decodeURIComponent(u.pathname.split('/').pop()),prior=planning.get(kind)||{event_id:room.id,kind,revision:0,updated_at:null,data:null};
    if(req.method()==='GET')return send(prior);
    if(req.method()==='PUT'){
     const body=JSON.parse(req.postData()||'{}');if(body.expected_revision!==prior.revision)return send({error:'Revision conflict'},409);
     const record={event_id:room.id,kind,revision:prior.revision+1,updated_at:upcoming.created_at,data:body.data};planning.set(kind,record);return send(record);
    }
   }
   if(req.method()==='GET'&&u.pathname==='/games/'+settled[0].id+'/change-history'){
    const kind=u.searchParams.get('kind');
    if(kind==='actions')return send({game_id:settled[0].id,kind,rows:[{id:2,entity_type:'game_players',entity_id:'fixture-player',operation:'update',actor_id:'fixture-host',actor_name:'Example Host',action:'buy_in',request_id:'fixture-request',old_json:JSON.stringify({buy_in_total:5000}),new_json:JSON.stringify({buy_in_total:7500}),changed_at:settled[0].scheduled_at}],next_offset:null,note:'Actor audit fixture'});
    return send({game_id:settled[0].id,kind,rows:kind==='players'?[{id:1,revision:1,display_name:'Example A',old_buy_ins:0,new_buy_ins:1,old_buy_in_total:0,new_buy_in_total:5000,changed_at:settled[0].scheduled_at}]:[{id:'e',action:'confirm',previous_status:'payer_claimed',new_status:'paid',actor_name:'Example Host',created_at:settled[0].scheduled_at}],next_offset:null,note:'Recorded audit fixture'});
   }
   if(req.method()==='GET'&&u.pathname==='/events/'+room.id+'/games')return send([...(live?[liveGame]:[upcoming]),...settled]);
   if(req.method()==='GET'&&u.pathname==='/games/'+settled[0].id+'/hands')return send([{id:'hand-one',hand_no:1,created_at:settled[0].scheduled_at,voided:0},{id:'hand-two',hand_no:2,created_at:settled[0].scheduled_at,voided:1}]);
   try{return send(fixture.resolve(u,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}
  });
  const page=await ctx.newPage();page.setDefaultTimeout(10000);await page.clock.setFixedTime(new Date(FIXED_TIME));
  async function geometry(){const metrics=await page.evaluate(()=>Array.from(document.querySelectorAll('.pkr-smart')).filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0).map(e=>({w:e.clientWidth,scroll:e.scrollWidth})));assert(metrics.length);for(const m of metrics)assert(m.scroll<=m.w+5,JSON.stringify(m));}
  try{
   await page.goto(BASE+'/games/'+upcoming.id+'/rsvp?settings=1');
   const policy=page.getByRole('region',{name:'RSVP deadline and reminders'});await wait(policy);
   await policy.getByLabel('Hours before game',{exact:true}).fill('1');await policy.getByLabel('Two-hour reminder',{exact:true}).uncheck();
   await policy.getByRole('button',{name:'Save deadline and reminders',exact:true}).click();
   await wait(policy.getByText('RSVP planning policy saved and verified.',{exact:true}));
   assert.equal(policyWrites,1);assert.equal(rsvpPolicy.rsvp_deadline_hours,1);assert.equal(rsvpPolicy.reminder_soon,false);
   assert.equal(await policy.getByLabel('Hours before game',{exact:true}).inputValue(),'1');
   assert.equal(await policy.getByLabel('Two-hour reminder',{exact:true}).isChecked(),false);
   await page.goto(BASE+'/dashboard?home=night');await wait(page.getByTestId('private-club-host-home'));await openCompleteOverview(page);const assistant=page.getByTestId('game-night-assistant');await wait(assistant);await geometry();assert.equal(await assistant.count(),1);
   const shortcut=page.getByRole('navigation',{name:'Host workspace shortcuts'});
   await wait(shortcut);await shortcut.getByRole('button',{name:'Host action centre',exact:true}).click();
   await wait(assistant.getByRole('button',{name:'Hide actions'}));await assistant.getByRole('button',{name:'Hide actions'}).click();
   const actions=assistant.getByLabel('Host action centre');await actions.getByRole('button',{name:'Review actions'}).click();await wait(actions.getByText('1 membership approvals'));await wait(actions.getByText(/recorded payment actions/));await actions.getByRole('button',{name:'Hide actions'}).click();
   await assistant.getByRole('button',{name:'Show preparation checklist'}).click();
   await assistant.getByRole('checkbox',{name:/Invitations shared/}).check();await wait(assistant.getByText('2 of 4',{exact:true}));
   const syncPlanning=assistant.getByLabel('Cross-device planning sync');await syncPlanning.getByRole('button',{name:'Check cloud copy'}).click();await wait(syncPlanning.getByText('No cloud copy yet'));await syncPlanning.getByRole('button',{name:'Save device copy to cloud'}).click();await syncPlanning.getByRole('button',{name:'Confirm save'}).click();await wait(syncPlanning.getByText('Cloud copy saved. Other signed-in devices can load it.'));
   await assistant.getByRole('checkbox',{name:/Invitations shared/}).uncheck();await syncPlanning.getByRole('button',{name:'Load cloud copy'}).click();await syncPlanning.getByRole('button',{name:'Confirm load'}).click();assert(await assistant.getByRole('checkbox',{name:/Invitations shared/}).isChecked());
   await page.reload();await wait(assistant);await assistant.getByRole('button',{name:'Show preparation checklist'}).click();assert(await assistant.getByRole('checkbox',{name:/Invitations shared/}).isChecked());
   await page.goto(BASE+'/events/'+room.id+'?tab=games');const tools=page.getByRole('region',{name:'Host planning tools'});
   await wait(page.getByTestId('private-club-games'));
   const hostTabs=page.getByRole('navigation',{name:'Games sections'}),hosting=hostTabs.getByRole('button',{name:'Hosting tools',exact:true});
   assert.equal(await tools.count(),0,'Advanced tools stay off Overview until deliberately opened');
   await hosting.click();await page.waitForURL(url=>url.searchParams.get('gamesView')==='tools');
   await wait(tools);assert.equal(await tools.count(),1);
   assert.equal(await hostTabs.getByRole('button',{name:'Hosting tools',exact:true}).getAttribute('aria-current'),'page','Hosting destination is selected');
   assert.equal(await page.getByTestId('private-club-games').count(),0,'Do not duplicate Overview behind the host tools');
   for(const label of [/Chip inventory/,/Practice mode/,/Historical import/])assert.equal(await tools.getByRole('button',{name:label}).getAttribute('aria-expanded'),'false','Advanced tool panels start collapsed');
   await tools.getByRole('button',{name:/Chip inventory/}).click();const inventory=tools.getByRole('region',{name:'Physical chip inventory'});await wait(inventory);
   await inventory.getByLabel('available denomination 1',{exact:true}).fill('1');await visibleText(inventory,/at least one denomination is short/);await inventory.getByRole('button',{name:'Save chip set'}).click();await visibleText(inventory,/Chip set saved on this device/);await geometry();
   await tools.getByRole('button',{name:/Practice mode/}).click();const practice=tools.getByRole('region',{name:'Practice game'});await practice.getByRole('button',{name:'Start practice'}).click();
   assert(await practice.getByRole('button',{name:'Review practice results'}).isDisabled());for(const [name,value] of [['Alex','120'],['Morgan','90'],['Taylor','90']])await practice.getByLabel('Final points for '+name+' (demo)').fill(value);
   await practice.getByRole('button',{name:'Review practice results'}).click();await visibleText(practice,/Practice complete/);
   await tools.getByRole('button',{name:/Historical import/}).click();const archive=tools.getByRole('region',{name:'Historical data import'});await wait(archive);
   const upload=async content=>archive.locator('input[type=file]').setInputFiles({name:'records.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
   await upload(csv.replace('100,80','100,81'));await wait(archive.getByText('Resolve all errors before saving.'));assert(await archive.getByRole('button',{name:'Save reference archive'}).isDisabled());
   await upload(csv);await wait(archive.getByText('1 sessions · 2 player rows',{exact:true}));await archive.getByRole('checkbox').check();await archive.getByRole('button',{name:'Save reference archive'}).click();await visibleText(archive,/1 reviewed sessions saved/);
   await archive.getByRole('button',{name:/2025-03-01.*Example room/}).click();await visibleText(archive,/Example A/);await geometry();
   const comparison=archive.getByRole('region',{name:'Verify imported session'});await comparison.getByRole('button',{name:'Check saved games'}).click();await wait(comparison.getByText(/No saved game on this Brisbane date/));assert.equal(await comparison.getByRole('button',{name:'Download comparison report'}).count(),0);await comparison.getByRole('button',{name:'Close comparison'}).click();await geometry();
   const official=archive.getByRole('region',{name:'Official historical result import'});await official.getByRole('button',{name:'Prepare official import'}).click();
   const check=official.getByRole('button',{name:'Preview official import'});await wait(check);assert(await check.isDisabled());
   await official.getByLabel('Original game start time (Brisbane)').fill('19:00');
   await official.getByLabel('Approved member for Example A').selectOption(user.id);await official.getByLabel('Approved member for Example B').selectOption('launch-player-1');
   await official.getByLabel('Recorded buy-in count for Example A').fill('2');await official.getByLabel('Recorded buy-in count for Example B').fill('2');
   await check.click();await wait(official.getByText('Review the official result'));const confirm=official.getByRole('button',{name:'Confirm official historical import'});assert(await confirm.isDisabled());await official.getByRole('checkbox').check();assert(await confirm.isEnabled());await geometry();
   await official.getByRole('button',{name:'Close official import'}).click();
   await upload(csv);await wait(archive.getByText(/Duplicate reference session IDs/));await archive.getByRole('checkbox').check();assert(await archive.getByRole('button',{name:'Save reference archive'}).isDisabled());
   await tools.getByRole('button',{name:'Game templates & scheduling'}).click();const dialog=page.getByRole('dialog',{name:'Schedule a game',exact:true});await wait(dialog);
   const templateDisclosure=dialog.locator('details').filter({hasText:'Game templates'});
   await wait(templateDisclosure.locator('summary'));
   assert(await templateDisclosure.evaluate(e=>e.open),'The dedicated templates shortcut opens the template panel immediately');
   const templates=dialog.getByRole('region',{name:'Reusable game templates'});await wait(templates);
   const venue=dialog.getByPlaceholder("e.g. Mike's place");await venue.fill('Example venue');await templates.getByPlaceholder('e.g. Friday cash game').fill('Friday template');await templates.getByRole('button',{name:'Save template'}).click();await visibleText(templates,/Template saved/);await venue.fill('Changed venue');await templates.getByRole('button',{name:'Apply',exact:true}).click();assert.equal(await venue.inputValue(),'Example venue');
   await page.goto(BASE+'/games/'+settled[0].id);await page.getByRole('navigation',{name:'Game record sections'}).getByRole('button',{name:'Activity',exact:true}).click();const recap=page.getByTestId('game-night-recap');await wait(recap);await visibleText(recap,/Saved results are reconciled/);await recap.getByRole('button',{name:/Hand records/}).click();await wait(recap.getByText('1 non-voided hand records · 1 voided. Only recorded hands are counted.'));await recap.getByRole('button',{name:'Recorded activity',exact:true}).click();await visibleText(recap,/Session created|Player result saved|RSVP record/);await geometry();
   const changes=recap.getByLabel('Host change history');await changes.getByRole('button',{name:'View changes'}).click();await wait(changes.getByText('Example A · revision 1'));await changes.getByRole('button',{name:'Payment events'}).click();await wait(changes.getByText(/payer_claimed → paid · Example Host/));await changes.getByRole('button',{name:'Who changed what'}).click();await wait(changes.getByText(/Example Host · game players · update/));await visibleText(changes,/Recorded in: \$50 → \$75/);await changes.getByRole('button',{name:'Hide history'}).click();
   await recap.getByRole('button',{name:/Saved game transfers/}).click();const records=page.locator('dialog.pkr-record-dialog[open]');await wait(records);await wait(records.locator('.pkr-record-row').first());assert.equal(await records.locator('.pkr-record-row').count(),transfersFor(settled[0]).length);
   const originalViewport=page.viewportSize();for(const viewport of [{width:320,height:568},{width:390,height:350},{width:768,height:1024},{width:1024,height:768}]){await page.setViewportSize(viewport);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert(await records.evaluate(el=>{const b=el.getBoundingClientRect(),v=window.visualViewport;return b.left>=(v?.offsetLeft||0)-2&&b.top>=(v?.offsetTop||0)-2&&b.right<=(v?.width||innerWidth)+(v?.offsetLeft||0)+2&&b.bottom<=(v?.height||innerHeight)+(v?.offsetTop||0)+2}),JSON.stringify(viewport));await records.getByRole('button',{name:'Close record details',exact:true}).click({trial:true});await records.getByRole('button',{name:'Done',exact:true}).click({trial:true});}await page.setViewportSize(originalViewport);
   if(theme==='dark'&&width===390){
    live=true;await page.goto(BASE+'/games/'+liveGame.id+'/play');await page.getByRole('button',{name:'Open table controls'}).click();const sync=page.getByTestId('table-sync-status');await wait(sync.getByText('No queued changes',{exact:true}));
    await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await wait(sync.getByText('Recovery needed',{exact:true}));
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));await wait(sync.getByText('No queued changes',{exact:true}));live=false;
   }
   fixture.state.role='member';await page.goto(BASE+'/dashboard?home=night');await wait(page.getByTestId('private-club-player-home'));await openCompleteOverview(page);const personal=page.getByTestId('my-session-record');await wait(personal);await wait(personal.getByText('Assigned seat',{exact:true}));await geometry();
   const performance=page.getByRole('region',{name:'My game performance'});await performance.getByRole('button',{name:'Explore results'}).click();await wait(performance.getByText('Verified games'));assert.equal(await performance.locator('.pkr-smart-record-row').count(),5);await performance.getByRole('button',{name:'Last 10 games'}).click();await wait(performance.locator('.pkr-smart-record-row').nth(9));assert.equal(await performance.locator('.pkr-smart-record-row').count(),10);await geometry();
   await page.goto(BASE+'/events/'+room.id+'?tab=games');await wait(page.getByTestId('private-club-games'));assert.equal(await page.getByRole('region',{name:'Host planning tools'}).count(),0);
   assert.equal(await page.locator('#pkr-host-tools-disclosure').count(),0,'Member must not receive host-only controls');
   assert.equal(await page.getByRole('navigation',{name:'Games sections'}).getByRole('button',{name:'Hosting tools',exact:true}).count(),0);
   await page.goto(BASE+'/events/'+room.id+'?tab=games&gamesView=tools');await wait(page.getByTestId('private-club-games'));
   assert.equal(await page.getByRole('region',{name:'Host planning tools'}).count(),0,'Direct host-tool URL must not expose tools to members');
   if(theme==='dark'&&width===390){
    fixture.state.role='host';
    // The current brand provider intentionally paints Private Club. Exercise
    // the retained CSS fallback directly, not a nonexistent user theme switch.
    await page.goto(BASE+'/events/'+room.id+'?tab=games');
    await wait(page.getByTestId('private-club-games'));
    const legacyHosting=page.getByRole('navigation',{name:'Games sections'}).getByRole('button',{name:'Hosting tools',exact:true});
    await wait(legacyHosting);
    await page.evaluate(()=>document.documentElement.setAttribute('data-pkr-personal-style','standard'));
    await wait(page.getByTestId('private-club-games'));
    assert.equal(await page.locator('.pkr-pc-old-games').count(),0,'Legacy preferences must not revive a second Games layout');
    await legacyHosting.click();await page.waitForURL(url=>url.searchParams.get('gamesView')==='tools');
    await wait(page.getByRole('region',{name:'Host planning tools'}));
    assert.equal(await page.getByRole('region',{name:'Host planning tools'}).count(),1);
    await geometry();
   }
   assert.equal(fixture.state.writes.length,0,JSON.stringify(fixture.state.writes));console.log('PASS smart host',theme,width,'host + member, import safeguards, templates, chip plan, practice, recap, exact-game records, no writes');
  }catch(e){await page.screenshot({path:'/tmp/pkr-smart-failure-'+theme+'-'+width+'.png',fullPage:true}).catch(()=>{});console.error('FAIL',theme,width,page.url(),e);throw e}finally{await ctx.close()}
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
