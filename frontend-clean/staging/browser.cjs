// Executed against the actual compiled branded Cloudflare Worker. All API
// requests are isolated fictional fixtures. No credentials or writes.
const assert=require('node:assert/strict'),{chromium,webkit}=require('playwright'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',entry=origin+'/pkr-review/index.html',api='https://api-staging.mypkr.app';
const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization,content-type'};
(async()=>{
 const proof=await fetch(origin+'/pkr-review/review-proof.json',{redirect:'manual',cache:'no-store'});assert.equal(proof.status,200,'Review proof not served by compiled Worker');assert.deepEqual(await proof.json(),{schema:1,commit:process.env.GITHUB_SHA,environment:'staging',api_origin:api,entry:'/pkr-review/index.html',runtime:'actual-clean-workspace',sharedOrigin:true,gameplay:'existing',serviceWorkerMigration:false,billing:false});
 const html=await fetch(entry,{redirect:'manual',cache:'no-store'});assert.equal(html.status,200,'Static review entry must be served as HTML');assert.match(html.headers.get('content-type')||'',/text\/html/);assert.match(await html.text(),/PKR Power Play — Staging review/);
 const original=await fetch(origin+'/games/launch-live/play',{redirect:'manual'});assert.equal(original.status,200,'Existing gameplay route remains available');
 const now=Math.floor(Date.now()/1000);
 for(const engine of [chromium,webkit]){const browser=await engine.launch();try{
  for(const role of ['host','member'])for(const width of [390,1440]){
   const room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled'};
   const user={id:'fixture-user',name:'Fixture Host',email:'fixture@example.invalid',avatar_url:null,plan:'trial',is_active:true,trial_active:true};
   const members=[{id:user.id,name:user.name,role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}];
   const fixture={'/auth/me':user,'/events':[room],'/events/fixture-room':{...room,members},'/events/fixture-room/games':[game,saved],'/events/fixture-room/history':[saved],'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:[saved],transfers:[]},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/settled-game':{...saved,players:[],rsvps:[],transfers:[]}};
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
   const calls=[],unexpected=[];await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();if(u.origin!==api){unexpected.push(u.origin);return r.abort()}if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});calls.push(r.request().method());if(r.request().method()!=='GET')return r.abort();return r.fulfill({status:u.pathname in fixture?200:404,contentType:'application/json',headers,body:JSON.stringify(fixture[u.pathname]||{error:'Fixture route unavailable'})})});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(entry);await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();assert.equal(calls.length,0);
   assert.equal(await page.getByRole('link',{name:'Sign in or restore access'}).getAttribute('href'),'/mobile-login?help=transfer');
   // The same existing origin storage contract; no cross-origin token handoff.
   await page.evaluate(()=>localStorage.setItem('pkr_token','isolated-stage-fixture'));await page.reload();
   await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   await page.getByTestId('reference-table-art').locator('svg').waitFor({state:'visible'});
   await page.evaluate(()=>document.fonts.ready);assert(await page.evaluate(()=>document.fonts.check('400 16px PKRReviewInter')));
   assert.equal(await page.getByRole('link',{name:'Current staging app',exact:true}).getAttribute('href'),'/dashboard');
   const nav=page.locator(width<=820?'.bottom':'.sidebar');
   for(const section of ['Games','Players','Results','Payments']){await nav.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true,level:1}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
   await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();await page.getByRole('navigation',{name:'Account sections'}).waitFor();
   await page.getByRole('button',{name:'Notifications',exact:true}).click();await page.getByRole('heading',{name:'Device delivery',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Connect this review device'}).count(),0);assert.equal(await page.getByRole('link',{name:'Existing installation guide'}).getAttribute('href'),'/install');
   await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('heading',{name:'Personal appearance'}).waitFor();
   await page.getByRole('button',{name:'Change colour mode'}).click();await page.locator('html[data-theme="light"]').waitFor();
   await nav.getByRole('button',{name:'Home',exact:true}).click();await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByTestId('reference-table-art').locator('svg').waitFor();
   fs.mkdirSync('artifacts/staging-review',{recursive:true});await page.screenshot({path:'artifacts/staging-review/'+engine.name()+'-'+role+'-'+width+'.png'});
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert(calls.length>0&&calls.every(c=>c==='GET'));
   await page.goto(entry+'?code=unexpected');await page.getByRole('heading',{name:'Staging review unavailable'}).waitFor();assert.equal(new URL(page.url()).search,'');
   await context.close();console.log('PASS same-origin staged review',engine.name(),role,width);
  }
 }finally{await browser.close()}}
})().catch(e=>{console.error(e);process.exitCode=1});
