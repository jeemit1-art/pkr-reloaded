// Review the exact already-built production asset package. No deployment, real account or data.
'use strict';
const assert=require('node:assert/strict'),{webkit}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {startFixtureTransport}=require('./fixture-https-transport.cjs');
const {trackFixtureRequests,drainFixtureRequests}=require('./fixture-request-drain.cjs');
const origin='http://127.0.0.1:3000',actualOrigin='https://mypkr.app',api='https://pkr-reloaded-worker.jeemit1.workers.dev',actualEntry=actualOrigin+'/pkr-app/index.html';
const publicRoot=path.resolve(__dirname,'../artifacts/production-review-assets'),out=path.resolve('artifacts/exact-production-review');
const source='e7a84593fb3557ff2dd787dab539f38367ec6264';fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.jpg':'image/jpeg','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{try{assert(['GET','HEAD'].includes(req.method));const u=new URL(req.url,origin);assert.equal(u.origin,origin);const file=path.resolve(publicRoot,'.'+decodeURIComponent(u.pathname));assert(file.startsWith(publicRoot+path.sep));if(!fs.statSync(file).isFile())throw Error('Not file');res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Content-Length':fs.statSync(file).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')res.end();else fs.createReadStream(file).pipe(res)}catch{res.writeHead(404);res.end('Static asset unavailable')}});
async function checkPalette(page,theme){
 const ratios=await page.locator('.frame[data-design="production-v2"]').evaluate(el=>{
  const css=getComputedStyle(el),v=k=>css.getPropertyValue('--v2-'+k).trim();
  const linear=n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4};
  const light=h=>{h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const p=[0,2,4].map(i=>linear(parseInt(h.slice(i,i+2),16)));return .2126*p[0]+.7152*p[1]+.0722*p[2]};
  return [['text','surface'],['muted','surface'],['text','bg'],['muted','bg'],['accent-text','lime'],['good','surface'],['bad','surface'],['warn','surface'],['link','surface']].map(([a,b])=>{const x=light(v(a)),y=light(v(b));return {a,b,ratio:(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}});
 });assert(ratios.every(x=>Number.isFinite(x.ratio)&&x.ratio>=4.5),'Core palette normal-text contrast '+theme+': '+JSON.stringify(ratios));console.log('PASS core V2 palette contrast',theme,JSON.stringify(ratios));
}
async function accountSection(page,name){const b=page.getByRole('button',{name,exact:true});if(!await b.isVisible())await page.getByRole('button',{name:'All account settings',exact:true}).click();await b.click()}
async function openDirectoryFilters(page){const field=page.getByRole('combobox',{name:'Player role filter',exact:true});if(!await field.isVisible())await page.getByRole('button',{name:'Filters',exact:true}).click();await field.waitFor();return field}


(async()=>{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(3000,'127.0.0.1',ok)});
 const proof=await(await fetch(origin+'/pkr-app/workspace-proof.json')).json();assert.equal(proof.commit,source);assert.equal(proof.environment,'production');assert.equal(proof.publicationAuthorised,false);assert.equal(proof.api_origin,api);
 const now=Math.floor(Date.now()/1000),matrix=[];
 try{for(const [role,width] of [['host',390],['member',1440]])for(const mode of ['direct','extended','extended-link']){
  const label=role+'-'+width+'-'+mode,trace=[],errors=[],crashes=[],fixtureErrors=[],calls=[];
  let browser,context,page,transport;
  const event=(kind,value={})=>{trace.push({time:Date.now(),kind,...value});if(trace.length>1800)trace.shift()};
  try{
   const room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled'};
   const secondRoom={...room,id:'fixture-room-two',name:'Fixture Second Club'};
   const user={id:'fixture-user',name:'Fixture Host',email:'fixture@example.invalid',avatar_url:null,plan:'trial',is_active:true,trial_active:true};
   const members=[{id:user.id,name:user.name,role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}];
   const fixture={'/auth/me':user,'/events':[room,secondRoom],'/events/fixture-room-two':{...secondRoom,members},'/events/fixture-room-two/games':[],'/events/fixture-room-two/history':[],'/events/fixture-room-two/leaderboard':[],'/events/fixture-room-two/join-requests':{requests:[]},'/events/fixture-room-two/dashboard-layout':{event_id:secondRoom.id,layout:'command'},'/events/fixture-room':{...room,members},'/events/fixture-room/games':[game,saved],'/events/fixture-room/history':[saved],'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:[saved],transfers:[]},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/settled-game':{...saved,players:[],rsvps:[],transfers:[]}};


   transport=await startFixtureTransport({base:actualOrigin,api,frontendOrigin:origin,resolve:(u,method)=>{calls.push({path:u.pathname,method});assert.equal(method,'GET','No diagnostic writes');return fixture[u.pathname]||{error:'Fixture route unavailable'}},onFailure:e=>fixtureErrors.push(e.message)});
   browser=await webkit.launch({headless:true,proxy:transport.proxy});
   context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce',ignoreHTTPSErrors:true});
   await context.addInitScript(()=>{for(const name of ['pageshow','pagehide','popstate','hashchange'])window.addEventListener(name,e=>console.log('PKR-DIAG '+JSON.stringify({name,path:location.pathname,search:location.search,hash:location.hash,persisted:e.persisted??null})));});
   page=await context.newPage();page.setDefaultTimeout(15000);trackFixtureRequests(page,{base:actualOrigin,api,transport});
   page.on('crash',()=>{crashes.push(page.url());event('crash',{url:page.url()});console.error('PAGE CRASH '+label+' '+page.url())});
   page.on('pageerror',e=>{errors.push(e.message);event('error',{message:e.message,url:page.url()})});
   page.on('framenavigated',f=>{if(f===page.mainFrame())event('navigate',{url:f.url()})});
   page.on('console',m=>{if(m.text().startsWith('PKR-DIAG '))event('lifecycle',{message:m.text()})});
   page.on('request',r=>event('request',{url:r.url(),method:r.method()}));page.on('response',r=>event('response',{url:r.url(),status:r.status()}));page.on('requestfailed',r=>event('failed',{url:r.url(),error:r.failure()?.errorText}));
   const go=async(target,url)=>{await drainFixtureRequests(target);event('goto',{url,from:target.url()});return target.goto(url,{waitUntil:'domcontentloaded',timeout:30000})};
   console.log('START EXACT PRODUCTION '+label);
   await go(page,actualEntry);await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();assert.equal(calls.length,0);
   await page.evaluate(()=>localStorage.setItem('pkr_token','fixture-only'));
   await go(page,actualEntry+'?room=fixture-room'+(mode==='direct'?'#Account':''));
   if(mode!=='direct'){
    await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();await checkPalette(page,'dark');
    assert.equal(await page.getByTestId('staging-v2-review-notes').count(),0);
   const switcher=page.getByRole('button',{name:'Switch club',exact:true});
   const clubDialog=page.getByRole('dialog',{name:'Select club',exact:true});
   const nav=page.locator(width<=680?'.bottom':'.sidebar');
   const navHome=nav.getByRole('button',{name:'Home',exact:true});const originalNavY=(await navHome.boundingBox()).y;
   await switcher.click();await clubDialog.waitFor();assert.equal(await page.locator('#club-switcher').count(),1);assert.equal(await page.locator('.sidebar select, .content select').count(),0);assert.equal((await navHome.boundingBox()).y,originalNavY,'Club selector must not displace navigation');
   await clubDialog.getByRole('button',{name:'Select club Fixture Poker Club',exact:true}).click();await clubDialog.waitFor({state:'hidden'});await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   await switcher.click();await clubDialog.waitFor();await page.keyboard.press('Escape');await clubDialog.waitFor({state:'hidden'});
   await switcher.click();await clubDialog.getByRole('button',{name:'Select club Fixture Second Club',exact:true}).click();await page.getByRole('heading',{name:'No upcoming game',exact:true}).waitFor();assert.equal(await page.evaluate(()=>localStorage.getItem('pkr-clean-room')),'fixture-room-two');
   await switcher.click();await clubDialog.getByRole('button',{name:'Select club Fixture Poker Club',exact:true}).click();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   for(const section of ['Games','Players','Results','Payments']){await nav.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true,level:1}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(section==='Games'){const gameTabs=page.getByRole('tablist',{name:'Game views'});const expectedTabs=['Overview','Calendar','RSVPs & sharing','History',...(role==='host'?['Hosting tools']:[])];assert.deepEqual((await gameTabs.getByRole('tab').allTextContents()).map(t=>t.trim()),expectedTabs,'Exact visible role-scoped game navigation, including persistent History');await page.getByRole('button',{name:'View all games',exact:true}).click();await page.getByRole('heading',{name:'Saved game history'}).waitFor();assert.equal(await gameTabs.getByRole('tab',{name:'History',exact:true}).getAttribute('aria-selected'),'true');await gameTabs.getByRole('tab',{name:'Overview',exact:true}).click();assert.equal(await gameTabs.getByRole('tab',{name:'History',exact:true}).count(),1);await gameTabs.getByRole('tab',{name:'History',exact:true}).click();await page.getByRole('heading',{name:'Saved game history'}).waitFor();await gameTabs.getByRole('tab',{name:'Overview',exact:true}).click();const overview=gameTabs.getByRole('tab',{name:'Overview',exact:true});await overview.focus();await page.keyboard.press('ArrowRight');const calendar=gameTabs.getByRole('tab',{name:'Calendar',exact:true});await calendar.and(page.locator('[aria-selected="true"]')).waitFor();await calendar.and(page.locator(':focus')).waitFor();await page.keyboard.press('Home');await overview.and(page.locator('[aria-selected="true"]')).waitFor();}if(section==='Results'){const periods=page.getByRole('group',{name:'Results period',exact:true});await periods.waitFor();assert.equal(await periods.getByRole('button',{name:'All time',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await periods.getByRole('button',{name:'Last 6 calendar months',exact:true}).getAttribute('aria-pressed'),'false');}await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(out,label+'-'+section.toLowerCase()+'-dark.png')});}
   await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();await page.locator('.account-profile-card .v2-account-identity').waitFor();await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   await accountSection(page,'Notifications');await page.locator('details').filter({has:page.getByText('Additional delivery diagnostics',{exact:true})}).locator('summary').click();await page.getByRole('heading',{name:'Device delivery',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Connect this review device'}).count(),0);assert.equal(await page.getByRole('link',{name:'Existing installation guide'}).getAttribute('href'),'/install');
   await accountSection(page,'Appearance');await page.getByRole('heading',{name:'Personal appearance'}).waitFor();
   await page.getByRole('button',{name:/^Light/}).click();await page.locator('html[data-theme="light"]').waitFor();await checkPalette(page,'light');
   await nav.getByRole('button',{name:'Home',exact:true}).click();await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByTestId('reference-table-art').locator('svg').waitFor({state:'attached'});

    await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
   }
   await page.locator('.account-profile-card .v2-account-identity').waitFor();
   const identity=await page.locator('.account-profile-card .v2-account-identity').innerText();
   await drainFixtureRequests(page);event('reload',{url:page.url()});await page.reload({waitUntil:'domcontentloaded',timeout:30000});
   await page.locator('.account-profile-card .v2-account-identity').waitFor();assert.equal(await page.locator('.account-profile-card .v2-account-identity').innerText(),identity);
   if(mode==='extended-link'){
    await drainFixtureRequests(page);event('normal-link',{from:page.url()});
    await page.evaluate(href=>{const a=document.createElement('a');a.href=href;a.id='diagnostic-normal-link';a.textContent='Reopen workspace';a.style.cssText='position:fixed;left:8px;top:8px;z-index:999999;background:white;color:black;padding:10px';document.body.append(a)},actualEntry);
    await Promise.all([page.waitForURL(actualEntry,{waitUntil:'domcontentloaded',timeout:30000}),page.locator('#diagnostic-normal-link').click({timeout:30000})]);
   }else await go(page,actualEntry);
   await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   assert.equal(await page.getByTestId('staging-v2-review-notes').count(),0);await drainFixtureRequests(page);assert.deepEqual(crashes,[]);assert.deepEqual(errors,[]);assert.deepEqual(fixtureErrors,[]);
   await page.screenshot({path:path.join(out,label+'-reopened.png')});matrix.push({label,outcome:'pass',reads:calls.length});console.log('PASS EXACT PRODUCTION '+label);
  }catch(error){matrix.push({label,outcome:'fail',error:String(error.stack||error),crashes,errors,fixtureErrors,reads:calls.length});console.error('FAIL EXACT PRODUCTION '+label,error);if(page&&!crashes.length)await page.screenshot({path:path.join(out,label+'-failure.png'),timeout:3000}).catch(()=>{});}
  finally{fs.writeFileSync(path.join(out,label+'.json'),JSON.stringify({label,trace,errors,crashes,fixtureErrors,calls},null,2));await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await transport?.close().catch(()=>{});}
 }}finally{await new Promise(ok=>server.close(ok));fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify({source,artifact:18454270885,matrix},null,2));console.log('EXACT PRODUCTION MATRIX '+JSON.stringify(matrix))}
 assert(matrix.length===6&&matrix.every(x=>x.outcome==='pass'),'Exact production package extended WebKit review failed; no release authorisation');
})().catch(e=>{console.error(e);process.exitCode=1});
