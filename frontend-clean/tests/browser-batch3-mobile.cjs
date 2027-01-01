'use strict';
// D02-D07 consolidated browser evidence with isolated account/club fixtures.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const APP='http://127.0.0.1:3000',API='http://127.0.0.1:8787',phase=process.env.PKR_BATCH3_PHASE||'candidate',out='artifacts/batch3-mobile/'+phase;fs.mkdirSync(out,{recursive:true});
(async()=>{const failures=[];for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});try{
 for(const role of ['host','member'])for(const theme of ['light','dark'])for(const width of [320,360,390]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const now=Date.parse('2026-12-31T13:59:00Z')/1000,user={id:'fixture-user',name:'Fixture Player',avatar_url:null};
 const room={id:'club-a',name:'Fixture Alpha Very Long Private Poker Club Name',role,status:'active',member_count:4},second={id:'club-b',name:'Fixture Beta',role:'member',status:'active',member_count:1};
 const game={id:'game-a',event_id:room.id,scheduled_at:now+120,location:'Alpha session',seats:9,status:'scheduled',player_count:0},gameB={...game,id:'game-b',event_id:second.id,location:'Beta session',scheduled_at:now+3600};
 const choices=[{value:'19:00',label:'7 pm',status:'yes'},{value:'maybe',label:'Maybe',status:'maybe'},{value:'not-coming',label:'Not coming',status:'no'}],reply=(status,choice)=>({id:'r-a',status,choice,seat_number:null});
 let answer=reply('yes','19:00'),waitlist=null,available=4,approvals=0,received=0,fillRace=false,deadline=now+86400,clock=now,writeCount=0,joins=0,boardRevision=0,layout='command',extraHistory=false,net=10000,missingDetail=false;
 const cors={'access-control-allow-origin':APP,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
 await context.addInitScript(theme=>{localStorage.setItem('pkr_token','isolated-test-only');localStorage.setItem('pkr-clean-theme',theme)},theme);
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
 if(method!=='GET')return send({error:'Unexpected fixture write '+path},403);
 const qa={event_id:room.id,viewer_id:user.id,checked_at:clock,sources:{legacy_phone:true,unified:true},requests:approvals?[{id:'legacy-phone:req-a',source:'legacy-phone',event_id:room.id,request_id:'req-a',invitation_id:'inv-a',account_id:null,contact_id:'contact-a',name:'Pending player',expected_member:'Pending player',phone:null,scope:'club',game_id:null,role:'member',requested_at:now-100,expires_at:now+86400,recovery:false,rejoin:false,state:'pending'}]:[],count:approvals};
 const plan={rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false,deadline_at:null,deadline_closed:false};
 const guest=answer?{...answer,display_name:user.name,arrival_option:answer.choice,updated_at:clock}:null;
 const board=(g,r,mine)=>({game:g,event:r,guests:mine?[mine]:[],players:[],options:['19:00'],responses:choices.slice(1),planning:plan,version:boardRevision});
 const ag=(g,r,isA)=>({event_id:r.id,viewer_id:user.id,role:r.role,checked_at:clock,complete:true,games:g.status==='scheduled'?[{id:g.id,event_id:r.id,scheduled_at:g.scheduled_at,status:g.status,seats:g.seats,available:isA?available:8,choices,answer:isA?answer:reply('no','not-coming'),registered:false,assigned_seat:null,waitlist:isA?waitlist:null,deadline_at:null,deadline_closed:false,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}}]:[]});
 const items=received?[{id:'direct',event_id:second.id,game_id:gameB.id,club:second.name,scope:'game',scheduled_at:gameB.scheduled_at,status:'not_requested',expires_at:now+86400,revoked_at:null,link_state:'active'}]:[];
 const historic={id:'saved-a',event_id:room.id,scheduled_at:now-7200,created_at:now-10000,location:'Saved Alpha',seats:9,status:'settled',player_count:2};
 const players=[{game_id:historic.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:10000,cashout:10000+net,net},{game_id:historic.id,user_id:'other',display_name:'Other',buy_ins:1,buy_in_total:10000,cashout:10000-net,net:-net}];
 const leaders=players.map(x=>({user_id:x.user_id,name:x.display_name,games_played:1,games_won:x.net>0?1:0,total_net:x.net,source_game_players:[{game_id:x.game_id,user_id:x.user_id}]}));
 const tr={id:'saved-transfer',game_id:historic.id,from:user.id,to:'other',amount:9000,status:'owed',created_at:now-3600};
 const data={'/auth/me':user,'/events':[room,second],'/events/club-a':{...room,members:[{id:user.id,name:user.name,role}]},'/events/club-b':{...second,members:[{id:user.id,name:user.name,role:'member'}]},'/events/club-a/games':extraHistory?[game,historic]:[game],'/events/club-b/games':[gameB],'/events/club-a/history':extraHistory?[historic]:[],'/events/club-b/history':[],'/events/club-a/leaderboard':extraHistory?leaders:[],'/events/club-b/leaderboard':[],'/events/club-a/approval-queue':qa,'/events/club-a/dashboard-layout':{event_id:room.id,layout},'/events/club-b/dashboard-layout':{event_id:second.id,layout:'command'},'/events/club-a/settlement-ledger':extraHistory?{games:[historic],transfers:[tr]}:{games:[],transfers:[]},'/events/club-b/settlement-ledger':{games:[],transfers:[]},'/games/game-a':{...game,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-b':{...gameB,players:[],rsvps:[],transfers:[],format:'cash'},'/games/game-a/rsvp-board':board(game,room,guest),'/games/game-b/rsvp-board':board(gameB,second,null),'/invitations/v1/capabilities':{enabled:true},'/invitations/v1/my-invitations':{viewer_id:user.id,complete:true,items},'/invitations/v1/my-games':{viewer_id:user.id,games:[]},'/invitations/v1/clubs/club-a/home-attendance':ag(game,room,true),'/invitations/v1/clubs/club-b/home-attendance':ag(gameB,second,false),'/invitations/v1/games/game-a':{game,club_access:true,choices,mine:guest,available,occupied:[],waitlist,planning:plan,result:null,transfers:[]}};
 if(path==='/games/saved-a')return missingDetail?send({error:'Missing fixture result'},404):send({...historic,game:historic,players,rsvps:[],transfers:[tr],format:'cash'});
 if(path==='/events/club-a/approval-queue'&&role!=='host')throw Error('Unpermitted approval queue read');
 return send(data[path]??{error:'Fixture read unavailable'},path in data?200:404)
 });
 answer=null;extraHistory=true;received=1;approvals=role==='host'?1:0;
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));try{
 await page.clock.install({time:new Date(now*1000)});await page.goto(APP+'/?room=club-a');

 const label=engine.name()+'-'+role+'-'+theme+'-'+width,metrics=[];
 const measure=async(name,loc,minHeight=0,minWidth=0)=>{await loc.waitFor({state:'visible'});await loc.scrollIntoViewIfNeeded();const m=await loc.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {width:r.width,height:r.height,left:r.left,right:r.right,viewport:innerWidth,font:s.fontSize,lineHeight:s.lineHeight,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}});metrics.push({name,...m});if(phase==='candidate'){assert(m.height>=minHeight-1,name+' height '+JSON.stringify(m));assert(m.width>=minWidth-1,name+' width '+JSON.stringify(m));assert(m.left>=-2&&m.right<=m.viewport+2,name+' clipped '+JSON.stringify(m))}return m};
 const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const geo=await page.evaluate(()=>({viewport:innerWidth,documentWidth:document.documentElement.scrollWidth}));metrics.push({name,...geo});await page.screenshot({path:out+'/'+label+'-'+name+'.png',animations:'disabled',fullPage:true});if(phase==='candidate')assert(geo.documentWidth<=geo.viewport+4,name+' page overflow '+JSON.stringify(geo))};
 const verifyTabs=async(tablist,lastName,aria='aria-selected')=>{await tablist.waitFor();const first=tablist.locator('button').first(),last=tablist.getByRole(aria==='aria-current'?'button':'tab',{name:lastName,exact:true});if(phase==='candidate'){await first.focus();await first.press('End');if(aria==='aria-current')await last.press('Enter')}else await last.click();await page.waitForFunction(({label,aria,name})=>{const n=[...document.querySelectorAll('nav')].find(x=>x.getAttribute('aria-label')===label),b=[...(n?.querySelectorAll('button')||[])].find(x=>x.textContent.trim()===name);return b?.getAttribute(aria)===(aria==='aria-current'?'page':'true')},{label:await tablist.getAttribute('aria-label'),aria,name:lastName});if(phase==='candidate'){const selected=await last.evaluate(b=>{const r=b.getBoundingClientRect(),n=b.closest('nav').getBoundingClientRect();return r.left>=n.left-2&&r.right<=n.right+2});assert(selected,'Selected final tab is clipped')}await measure('selected-tab',last,44,0)};

 await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);const nav=page.locator('.bottom');
 const task=page.getByTestId('home-task-rsvp').first();await task.waitFor();await measure('task',task,44,180);
 const copy=phase==='candidate'?task.locator('.home-task-copy'):task.locator('span').first();await measure('task-copy',copy,0,100);await capture('home');
 await nav.getByRole('button',{name:'Games',exact:true}).click();await page.getByRole('tab',{name:'Calendar',exact:true}).click();await page.getByLabel('Club calendar',{exact:true}).waitFor();
 await measure('calendar-previous',page.getByRole('button',{name:'Previous month',exact:true}),44,44);await measure('calendar-next',page.getByRole('button',{name:'Next month',exact:true}),44,44);await capture('calendar');
 await page.getByRole('button',{name:/^Open Alpha session on /}).filter({visible:true}).click();
 const tabs=page.getByRole('tablist',{name:'Game detail views',exact:true});await verifyTabs(tabs,'Activity');await capture('game-tabs');
 await page.setViewportSize({width:700,height:width});await measure('landscape-tab',tabs.getByRole('tab',{name:'Activity',exact:true}),44);await capture('landscape');await page.setViewportSize({width,height:900});await measure('portrait-tab',tabs.getByRole('tab',{name:'Activity',exact:true}),44);
 await nav.getByRole('button',{name:'Players',exact:true}).click();const search=page.getByLabel('Search players',{exact:true});await measure('players-search',search,0,130);await search.fill('Fixture Player');await page.getByRole('button').filter({hasText:'Fixture Player'}).filter({visible:true}).last().click();await page.getByRole('tablist',{name:'Player profile views'}).waitFor();if(phase==='candidate')assert.equal(await page.locator('h1:visible').count(),1);await capture('player-profile');
 await nav.getByRole('button',{name:'Payments',exact:true}).click();await page.getByTestId('payments-page-summary').waitFor();await capture('payments');
 assert.equal(writeCount,0);assert.equal(joins,0);assert.deepEqual(errors,[]);fs.writeFileSync(out+'/'+label+'.json',JSON.stringify({phase,metrics},null,2));console.log('PASS P08/UI01-UI06 '+phase+' '+label,JSON.stringify(metrics));
 }catch(e){failures.push(engine.name()+' '+role+' '+theme+' '+width+' '+e.message);console.error(failures.at(-1));await page.screenshot({path:out+'/'+engine.name()+'-'+role+'-'+theme+'-'+width+'-failed.png'}).catch(()=>{})}finally{await context.close()}
 } }finally{await browser.close()}
 }assert.deepEqual(failures,[]);})().catch(e=>{console.error(e);process.exitCode=1});
