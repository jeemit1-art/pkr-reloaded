'use strict';
// P07: two isolated browser sessions, shared fictional saved records, no real API or player writes.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const APP='http://127.0.0.1:3000',API='http://127.0.0.1:8787',out='artifacts/club-refresh';
fs.mkdirSync(out,{recursive:true});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
(async()=>{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 const contexts=[];
 try{
  const now=Math.floor(Date.now()/1000),owner={id:'fixture-user',name:'Fixture Host',avatar_url:null};
  const roomA={id:'club-a',name:'Fixture Alpha',role:'host',status:'active',member_count:2},roomB={id:'club-b',name:'Fixture Beta',role:'member',status:'active',member_count:1};
  let rooms=[roomA,roomB],guests=1,paid=false,held=null,changes=0;
  const member=(id,name,role='member')=>({id,name,role});
  const game=(r,id,location)=>({id,event_id:r.id,scheduled_at:now+86400,location,seats:9,status:'scheduled',player_count:0});
  const a=game(roomA,'game-a','Alpha session'),b=game(roomB,'game-b','Beta session'),saved={...a,id:'saved-a',status:'settled',scheduled_at:now-86400,results_token:'fixture-results'};
  const transfer=()=>({id:'due-a',game_id:saved.id,from:owner.id,from_name:owner.name,to:'player-b',to_name:'Player B',amount:9000,status:paid?'paid':'owed',...(paid?{paid_at:now}:{})});
  const cors={'access-control-allow-origin':APP,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'authorization,content-type'};
  for(const device of ['A','B']){
   const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});contexts.push(ctx);
   await ctx.addInitScript(()=>localStorage.setItem('pkr_token','isolated-test-only'));
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method();
    if(u.origin===APP)return route.continue();
    if(u.origin!==API)return route.abort();
    if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
    if(method!=='GET'){
     assert.equal(device,'B','device A must not replay writes');
     if(u.pathname==='/games/game-a/rsvp-board'&&method==='POST'){guests=2;roomA.member_count=3;changes++;return reply({ok:true})}
     if(u.pathname==='/games/saved-a/transfers/due-a/status'&&method==='PUT'){paid=true;changes++;return reply({ok:true})}
     return reply({error:'Unexpected fixture write'},404);
    }
    const membersA=[member(owner.id,owner.name,'host'),member('player-b','Player B'),...(guests>1?[member('player-c','Player C')]:[])];
    const board=(g,r,n)=>({game:g,event:r,guests:Array.from({length:n},(_,i)=>({id:'guest-'+i,display_name:'Guest '+i,status:'yes',seat_number:i+1})),players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}});
    const rows={'/auth/me':owner,'/events':rooms,'/events/club-a':{...roomA,members:membersA},'/events/club-b':{...roomB,members:[member(owner.id,owner.name)]},
     '/events/club-a/games':[a,saved],'/events/club-b/games':[b],'/events/club-a/history':[saved],'/events/club-b/history':[],
     '/events/club-a/leaderboard':[],'/events/club-b/leaderboard':[],'/events/club-a/approval-queue':{event_id:roomA.id,viewer_id:owner.id,checked_at:now,sources:{legacy_phone:true,unified:true},requests:[],count:0},
     '/events/club-a/dashboard-layout':{event_id:roomA.id,layout:'command'},'/events/club-b/dashboard-layout':{event_id:roomB.id,layout:'command'},
     '/events/club-a/settlement-ledger':{games:[saved],transfers:[transfer()]},'/events/club-b/settlement-ledger':{games:[],transfers:[]},
     '/games/game-a':{...a,format:'cash',players:[],rsvps:[],transfers:[]},'/games/game-b':{...b,format:'cash',players:[],rsvps:[],transfers:[]},
     '/games/game-a/rsvp-board':board(a,roomA,guests),'/games/game-b/rsvp-board':board(b,roomB,1)};
    if(device==='A'&&u.pathname==='/events/club-a/games'&&held&&!held.started){const h=held;h.started=true;h.entered.resolve();await h.release.promise;try{await reply([{...a,location:'STALE ALPHA RESPONSE'},saved])}finally{h.finished.resolve()}return}
    return reply(rows[u.pathname]||{error:'Unknown fixture read'},u.pathname in rows?200:404);
   });
  }
  const [p,q]=await Promise.all(contexts.map(c=>c.newPage()));
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(APP+'/?room=club-a');await q.goto(APP+'/?room=club-a');
  const hero=p.locator('.hero'),count=hero.locator('.hero-stats div').first().locator('strong');
  const expectCount=async n=>{await count.waitFor();await p.waitForFunction(n=>document.querySelector('.hero .hero-stats div strong')?.textContent?.trim().startsWith(n+' /'),String(n))};
  const resume=async()=>{await p.bringToFront();await p.evaluate(()=>window.dispatchEvent(new Event('focus')))};
  const write=async(path,method,body)=>{const status=await q.evaluate(async({api,path,method,body})=>(await fetch(api+path,{method,headers:{'Content-Type':'application/json','Authorization':'Bearer isolated-test-only'},body:JSON.stringify(body)})).status,{api:API,path,method,body});assert.equal(status,200)};
  const choose=async name=>{await p.locator('.top').getByRole('button',{name:'Switch club',exact:true}).click();await p.getByRole('button',{name:'Select club '+name,exact:true}).click()};
  await p.bringToFront();await hero.getByRole('heading',{name:'Alpha session'}).waitFor();await expectCount(1);
  await p.screenshot({path:out+'/'+engine.name()+'-before.png'});
  await write('/games/game-a/rsvp-board','POST',{arrival_option:'yes'});await resume();await expectCount(2);
  await p.screenshot({path:out+'/'+engine.name()+'-after.png'});
  const nav=p.locator('.sidebar');await nav.getByRole('button',{name:'Payments',exact:true}).click();
  await p.getByTestId('clean-payment-rows').getByText('Fixture Host → Player B',{exact:true}).waitFor();
  await write('/games/saved-a/transfers/due-a/status','PUT',{status:'paid'});await resume();
  await p.getByText('You have no outstanding payments.',{exact:true}).waitFor();
  assert.equal(await p.getByTestId('clean-payment-rows').count(),0,'Paid transfer leaves Outstanding after device resume');
  assert.equal(await p.getByTestId('payments-page-summary').getByRole('button',{name:/^You owe/}).locator('.value').innerText(),'$0.00');
  await p.getByRole('tab',{name:'History',exact:true}).click();await p.getByTestId('clean-payment-rows').getByText('Fixture Host → Player B',{exact:true}).waitFor();
  await nav.getByRole('button',{name:'Home',exact:true}).click();await expectCount(2);
  held={entered:deferred(),release:deferred(),finished:deferred(),started:false};await resume();
  await Promise.race([held.entered.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('No resume read')),15000))]);
  await choose('Fixture Beta');await hero.getByRole('heading',{name:'Beta session'}).waitFor();await expectCount(1);
  held.release.resolve();await held.finished.promise;await p.waitForTimeout(200);
  assert.equal(await hero.getByRole('heading',{name:'Beta session'}).count(),1);assert.equal(await p.getByText('STALE ALPHA RESPONSE',{exact:true}).count(),0);
  await choose('Fixture Alpha');await hero.getByRole('heading',{name:'Alpha session'}).waitFor();await expectCount(2);
  rooms=[roomB];await resume();await hero.getByRole('heading',{name:'Beta session'}).waitFor();await expectCount(1);
  await p.locator('.top').getByRole('button',{name:'Switch club',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Select club Fixture Alpha',exact:true}).count(),0);
  assert.equal(changes,2);assert.deepEqual(errors,[]);
  console.log('PASS P07 '+engine.name()+': resume changed RSVP and payment, delayed previous-club response, lost club access');
 }finally{await Promise.all(contexts.map(c=>c.close()));await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
