// Every external browser request is intercepted; production is never contacted.
const assert=require('node:assert/strict'),{chromium,webkit}=require('playwright'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',virtual='https://mypkr.app',entry=virtual+'/pkr-app/index.html',api='https://pkr-reloaded-worker.jeemit1.workers.dev';
const headers={'access-control-allow-origin':virtual,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization,content-type','access-control-max-age':'600','vary':'Origin, Access-Control-Request-Headers, Access-Control-Request-Method'};
(async()=>{
 const proof=await fetch(origin+'/pkr-app/review-proof.json',{redirect:'manual',cache:'no-store'});assert.equal(proof.status,200);const p=await proof.json();assert.equal(p.environment,'production-rehearsal');assert.equal(p.publishable,false);assert.equal(p.commit,process.env.GITHUB_SHA);assert.equal(p.api_origin,api);
 const publicProof=await(await fetch(origin+'/release-proof.json')).json();assert.equal(publicProof.environment,'production-rehearsal');assert.equal(publicProof.commit,p.commit);
 for(const path of ['/games/launch-live/play','/account','/dashboard','/manifest.json'])assert.equal((await fetch(origin+path,{redirect:'manual'})).status,200,path);
 const m=await(await fetch(origin+'/manifest.json')).json();assert.equal(m.id,'/dashboard');assert.equal(m.start_url,'/dashboard');assert.equal(m.scope,'/');
 fs.mkdirSync('artifacts/production-rehearsal',{recursive:true});
 for(const engine of [chromium,webkit]){const browser=await engine.launch();try{for(const role of ['host','member'])for(const width of [390,1440]){
 const now=Math.floor(Date.now()/1000);
   const room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled'};
   const secondRoom={...room,id:'fixture-room-two',name:'Fixture Second Club'};
   const user={id:'fixture-user',name:'Fixture Host',email:'fixture@example.invalid',avatar_url:null,plan:'trial',is_active:true,trial_active:true};
   const members=[{id:user.id,name:user.name,role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}];
   const fixture={'/auth/me':user,'/events':[room,secondRoom],'/events/fixture-room-two':{...secondRoom,members},'/events/fixture-room-two/games':[],'/events/fixture-room-two/history':[],'/events/fixture-room-two/leaderboard':[],'/events/fixture-room-two/join-requests':{requests:[]},'/events/fixture-room-two/dashboard-layout':{event_id:secondRoom.id,layout:'command'},'/events/fixture-room':{...room,members},'/events/fixture-room/games':[game,saved],'/events/fixture-room/history':[saved],'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:[saved],transfers:[]},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/settled-game':{...saved,players:[],rsvps:[],transfers:[]}};
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const calls=[],unexpected=[],unexpectedWrites=[];
 try{
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin===virtual){const response=await r.fetch({url:origin+u.pathname+u.search,maxRedirects:0});return r.fulfill({response});}if(u.origin!==api){unexpected.push(u.origin);return r.abort();}if(r.request().method()==='OPTIONS'){const requested=(r.request().headers()['access-control-request-headers']||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);assert(requested.every(h=>['authorization','content-type'].includes(h)),'Unexpected CORS request headers: '+requested.join(','));return r.fulfill({status:204,headers,body:''});}calls.push(r.request().method());if(r.request().method()!=='GET'){unexpectedWrites.push(r.request().method()+' '+u.pathname);return r.fulfill({status:403,headers,body:'Fixture writes blocked'});}return r.fulfill({status:u.pathname in fixture?200:404,headers,contentType:'application/json',body:JSON.stringify(fixture[u.pathname]||{error:'Fixture unavailable'})});});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(entry);await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();assert.equal(calls.length,0);
 await context.addInitScript(()=>{localStorage.setItem('pkr_token','fixture-only');localStorage.setItem('pkr_approved_device_refresh_v1','fixture-approved-device')});
 await page.goto(virtual+'/dashboard');await page.waitForURL(entry);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();await page.waitForLoadState('networkidle');
 assert.equal(await page.locator(width<=820?'.stage-mobile':'.legacy-workspace-link').getAttribute('href'),'/dashboard?workspace=legacy');
 const nav=page.locator(width<=820?'.bottom':'.sidebar');
 for(const section of ['Games','Players','Results','Payments']){await nav.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true,level:1}).waitFor();await page.waitForLoadState('networkidle');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));const urls=await page.locator('a[href]').evaluateAll(a=>a.map(x=>x.href));assert(!urls.some(x=>x.includes('staging.mypkr.app')||x.includes('api-staging')));await page.screenshot({path:'artifacts/production-rehearsal/'+engine.name()+'-'+role+'-'+width+'-'+section+'.png'});}
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(unexpectedWrites,[],'No writes expected from returning approved-device fixture');assert(calls.length>0&&calls.every(x=>x==='GET'));
 await page.goto(entry+'?code=unexpected');await page.getByRole('heading',{name:'Workspace unavailable'}).waitFor();assert.equal(new URL(page.url()).search,'');
 console.log('PASS isolated production origin, existing authenticated handoff and responsive workspace',engine.name(),role,width);
 }finally{await context.close();}
 }}finally{await browser.close();}}
})().catch(e=>{console.error(e);process.exitCode=1});
