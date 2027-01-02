// Every external browser request is intercepted; production is never contacted.
const assert=require('node:assert/strict'),{chromium,webkit}=require('playwright'),fs=require('node:fs'),http=require('node:http'),https=require('node:https'),net=require('node:net'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const origin='http://127.0.0.1:3000',virtual='https://mypkr.app',entry=virtual+'/pkr-app/index.html',api='https://pkr-reloaded-worker.jeemit1.workers.dev';
const headers={'access-control-allow-origin':virtual,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization,content-type','cache-control':'no-store','vary':'Origin, Access-Control-Request-Headers, Access-Control-Request-Method'};
// Use actual TLS and CORS on loopback, rather than intercepting Playwright's
// WebKit cross-origin response pipeline. Neither origin can contact the internet:
// this proxy only CONNECTs the two reviewed hostnames to the local fixture.
// Browser certificate trust is relaxed for this disposable synthetic context ONLY.

async function accountSection(page,name){const b=page.getByRole('button',{name,exact:true});if(!await b.isVisible())await page.getByRole('button',{name:'All account settings',exact:true}).click();await b.click()}
async function openDirectoryFilters(page){const field=page.getByRole('combobox',{name:'Player role filter',exact:true});if(!await field.isVisible())await page.getByRole('button',{name:'Filters',exact:true}).click();await field.waitFor();return field}
// Exercise actual top-layer components, not only their closed page layout.
async function checkDialogViewport(page,dialog,controls){
 await dialog.waitFor();const initial=page.viewportSize();
 try{
  const sizes=initial.width<=680?[initial,{width:320,height:568},{width:844,height:390},{width:390,height:350},{width:768,height:1024}]:[initial];
  // The original Safari defect occurred after returning to the initial size.
  // Include that transition in the geometry and actionability assertions.
  for(const viewport of [...sizes,initial]){
   await page.setViewportSize(viewport);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const geometry=await dialog.evaluate(el=>{const r=el.getBoundingClientRect(),v=window.visualViewport,top=v?.offsetTop||0,left=v?.offsetLeft||0;return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,viewLeft:left,viewTop:top,viewRight:left+(v?.width||innerWidth),viewBottom:top+(v?.height||innerHeight),width:r.width,height:r.height,modal:el.matches(':modal')}});
   assert(geometry.modal&&geometry.width>0&&geometry.height>0&&geometry.left>=geometry.viewLeft-2&&geometry.top>=geometry.viewTop-2&&geometry.right<=geometry.viewRight+2&&geometry.bottom<=geometry.viewBottom+2,'Dialog outside visual viewport: '+JSON.stringify(geometry));
   for(const control of controls)await control.click({trial:true});
   const header=dialog.locator(':scope > .dialog-head');
   const rect=await header.evaluate(el=>{const b=el.getBoundingClientRect(),v=window.visualViewport;return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,viewTop:v?.offsetTop||0,viewLeft:v?.offsetLeft||0,viewHeight:v?.height||innerHeight,viewWidth:v?.width||innerWidth}});
   assert(rect.top>=rect.viewTop-2&&rect.bottom<=rect.viewTop+rect.viewHeight+2&&rect.left>=rect.viewLeft-2&&rect.right<=rect.viewLeft+rect.viewWidth+2,'Dialog header escaped after scrolling: '+JSON.stringify(rect));
  }
 }finally{
  const current=page.viewportSize();
  if(current.width!==initial.width||current.height!==initial.height)await page.setViewportSize(initial);
 }
}

// Versioned read-only synthetic report from the existing saved-game fixtures.
function reportFixture(roomId,details,url){
 const games=[...details].sort((a,b)=>a.scheduled_at-b.scheduled_at||(a.id<b.id?-1:a.id>b.id?1:0));
 const version=require('node:crypto').createHash('sha256').update(JSON.stringify(games)).digest('hex');
 const offset=Number(url.searchParams.get('offset')),requested=url.searchParams.get('version');
 if(!url.searchParams.has('offset')||!Number.isSafeInteger(offset)||offset<0||offset>games.length||offset>0&&offset===games.length||requested!==null&&requested!==version)throw Error('Invalid synthetic reporting page request');
 return {event_id:roomId,version,total_games:games.length,offset,next_offset:offset+50<games.length?offset+50:null,games:games.slice(offset,offset+50)};
}
async function localFixture(data,calls,unexpected,unexpectedWrites,network){
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'pkr-https-fixture-'));
 const key=path.join(scratch,'key.pem'),cert=path.join(scratch,'cert.pem');
 const frontendHost=new URL(virtual).host,apiHost=new URL(api).host;
 const allow=new Set([frontendHost+':443',apiHost+':443']);
 const sockets=new Set();
 const track=server=>server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
 const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port))});
 let tls,proxy;
 function blocked(target){unexpected.push(String(target||'missing')); }
 async function close(){
  for(const socket of sockets)socket.destroy();
  for(const server of [proxy,tls])if(server?.listening)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(scratch,{recursive:true,force:true});
 }
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,'-subj','/CN='+frontendHost,'-addext','subjectAltName=DNS:'+frontendHost+',DNS:'+apiHost],{stdio:'ignore'});
  fs.chmodSync(key,0o600);
  tls=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{
   const host=req.headers.host,method=req.method;
   if(host===apiHost)network.push({event:'fixture',method,path:(req.url||'').split('?')[0],origin:req.headers.origin||null,hasFixtureAuth:req.headers.authorization==='Bearer fixture-only',requestMethod:req.headers['access-control-request-method']||null,requestHeaders:req.headers['access-control-request-headers']||null});
   if(!req.url?.startsWith('/')||req.url.startsWith('//')){blocked(host);res.writeHead(400).end();return;}
   if(host===frontendHost){
    if(method!=='GET'&&method!=='HEAD'){unexpectedWrites.push(method+' frontend');res.writeHead(403).end();return;}
    // Serve the exact compiled local Worker. No forwarded cookies, provider
    // tokens or third-party destinations; no network except loopback.
    const upstream=http.request(new URL(origin+req.url),{method,headers:{'accept':req.headers.accept||'*/*','accept-encoding':'identity','user-agent':req.headers['user-agent']||'PKR fixture'}},reply=>{
     const h={...reply.headers};delete h.connection;delete h['transfer-encoding'];delete h['keep-alive'];
     if(h.location&&h.location.startsWith(origin+'/'))h.location=virtual+h.location.slice(origin.length);
     res.writeHead(reply.statusCode,h);reply.pipe(res);
    });
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()});res.on('close',()=>upstream.destroy());upstream.end();return;
   }
   if(host!==apiHost){blocked(host);res.writeHead(403).end();return;}
   const u=new URL(api+req.url);
   if(req.headers.origin!==virtual){blocked('invalid-api-origin');res.writeHead(403).end();return;}
   if(method==='OPTIONS'){
    const requested=(req.headers['access-control-request-headers']||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
    if(req.headers['access-control-request-method']!=='GET'||requested.some(h=>!['authorization','content-type'].includes(h))){unexpectedWrites.push('unexpected preflight '+u.pathname);res.writeHead(403,headers).end();return;}
    res.writeHead(204,headers).end();return;
   }
   calls.push(method);
   if(method!=='GET'){unexpectedWrites.push(method+' '+u.pathname);res.writeHead(403,headers).end();return;}
   // The invitation capability endpoint is public in the actual Worker.
   // Permit only this exact anonymous GET; every private read remains authenticated.
   if(u.pathname==='/invitations/v1/capabilities'&&!u.search&&req.headers.authorization===undefined){
    const body=JSON.stringify({enabled:true,version:1,manual_sharing:true,account_rsvp:true});
    res.writeHead(200,{...headers,'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(body)}).end(body);return;
   }
   if(req.headers.authorization!=='Bearer fixture-only'){blocked('unexpected-fixture-auth');res.writeHead(401,headers).end();return;}
   // Exercise the real versioned reporting path using the same saved roster
   // as the existing detail fixture. Unrelated API paths still fail closed.
   const value=data[u.pathname];
   let payload;
   try{payload=typeof value==='function'?value(u):value}catch(error){unexpected.push(String(error.message||error));res.writeHead(409,headers).end();return;}
   const body=JSON.stringify(payload??{error:'Fixture unavailable'});
   res.writeHead(u.pathname in data?200:404,{...headers,'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(body)}).end(body);
  });
  track(tls);const tlsPort=await listen(tls);
  proxy=http.createServer((req,res)=>{blocked(req.url);res.writeHead(403).end()});
  track(proxy);
  proxy.on('connect',(req,socket,head)=>{
   if(!allow.has(req.url)){blocked(req.url);socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;}
   const upstream=net.connect(tlsPort,'127.0.0.1',()=>{
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);
   });
   upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());
   socket.on('close',()=>upstream.destroy());
  });
  const proxyPort=await listen(proxy);
  return {proxy:'http://127.0.0.1:'+proxyPort,close};
 }catch(e){await close();throw e;}
}
(async()=>{
 const candidate=process.argv[2]==='candidate';assert(process.argv.length===2||candidate&&process.argv.length===3);
 const environment=candidate?'production':'production-rehearsal';
 const proof=await fetch(origin+'/pkr-app/'+(candidate?'workspace-proof.json':'review-proof.json'),{redirect:'manual',cache:'no-store'});assert.equal(proof.status,200);const p=await proof.json();assert.equal(p.environment,environment);assert.equal(candidate?p.publicationAuthorised:p.publishable,false);assert.equal(p.commit,process.env.GITHUB_SHA);assert.equal(p.api_origin,api);
 const publicProof=await(await fetch(origin+'/release-proof.json')).json();assert.equal(publicProof.environment,environment);assert.equal(publicProof.commit,p.commit);
 if(candidate){
  const privatePaths=['/dashboard','/games/launch-live/play','/games/launch-live/tv','/payments','/results','/invite/fixture','/invitations/accept/fixture','/invited-games/fixture','/mobile-login','/pkr-app/index.html'];
  for(const route of ['/', '/pricing','/install','/support','/terms','/privacy','/responsible-use',...privatePaths]){
   const response=await fetch(origin+route,{redirect:'manual',cache:'no-store'});assert.equal(response.status,200,route);
   if(privatePaths.includes(route)){assert.match(response.headers.get('x-robots-tag')||'',/noindex/i,route);}
   else assert(!/noindex/i.test(response.headers.get('x-robots-tag')||''),'Public marketing route accidentally blocked: '+route);
   assert.match(response.headers.get('content-type')||'',/text\/html/i,route);await response.body?.cancel();
  }
  const robots=await(await fetch(origin+'/robots.txt')).text();assert.match(robots,/Sitemap:\s*https:\/\/mypkr\.app\/sitemap\.xml/i);assert(!/^Disallow:\s*\/\s*$/im.test(robots));
  for(const route of ['/pkr-review/index.html','/pkr-review/review-proof.json','/pkr-app/review-proof.json','/definitely-not-a-pkr-route-20261225'])assert.equal((await fetch(origin+route,{redirect:'manual'})).status,404,route);
  for(const route of ['/release-proof.json','/app-version.json','/sw.js','/manifest.json','/pkr-app/workspace-proof.json']){const response=await fetch(origin+route);assert.equal(response.status,200,route);assert.match(response.headers.get('cache-control')||'',/no-store/i,route);await response.body?.cancel();}
 }
 for(const path of ['/games/launch-live/play','/account','/dashboard','/manifest.json'])assert.equal((await fetch(origin+path,{redirect:'manual'})).status,200,path);
 const m=await(await fetch(origin+'/manifest.json')).json();assert.equal(m.id,'/dashboard');assert.equal(m.start_url,'/dashboard');assert.equal(m.scope,'/');
 fs.mkdirSync('artifacts/production-rehearsal',{recursive:true});
 for(const engine of [chromium,webkit])for(const role of ['host','member'])for(const width of [390,1440]){
 const now=Math.floor(Date.now()/1000);
   const room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled'};
   const secondRoom={...room,id:'fixture-room-two',name:'Fixture Second Club'};saved.player_count=2;const players=[{game_id:saved.id,user_id:'fixture-user',display_name:'Fixture Host',buy_ins:1,buy_in_total:2000,cashout:1000,net:-1000},{game_id:saved.id,user_id:'player-b',display_name:'Player B',buy_ins:1,buy_in_total:2000,cashout:3000,net:1000}];const leaders=players.map(p=>({user_id:p.user_id,display_name:p.display_name,games_played:1,games_won:p.net>0?1:0,total_net:p.net,source_game_players:[{game_id:saved.id,user_id:p.user_id}]}));const transfer={id:'fixture-transfer',game_id:saved.id,from:'fixture-user',from_name:'Fixture Host',to:'player-b',to_name:'Player B',amount:1000,status:'owed',paid_at:null,payment_revision:null};
   const user={id:'fixture-user',name:'Fixture Host',email:'fixture@example.invalid',avatar_url:null,plan:'trial',is_active:true,trial_active:true};
   const members=[{id:user.id,name:user.name,role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}];
   const fixture={'/auth/me':user,'/events':[room,secondRoom],'/events/fixture-room-two':{...secondRoom,members,host_features:{version:1,custom_tournament:false,coordination:false,advanced_tournament:false}},'/events/fixture-room-two/games':[],'/events/fixture-room-two/history':[],'/events/fixture-room-two/leaderboard':[],'/events/fixture-room-two/join-requests':{requests:[]},'/events/fixture-room-two/dashboard-layout':{event_id:secondRoom.id,layout:'command'},'/events/fixture-room':{...room,members,host_features:{version:1,custom_tournament:true,coordination:true,advanced_tournament:true}},'/events/fixture-room/games':[game,saved],'/events/fixture-room/history':[saved],'/events/fixture-room/leaderboard':leaders,'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:[saved],transfers:[transfer]},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/settled-game':{...saved,players,rsvps:[],transfers:[transfer]}};
 fixture['/events/fixture-room/reporting-page']=u=>reportFixture(room.id,[{...saved,players}],u);
 fixture['/events/fixture-room-two/reporting-page']=u=>reportFixture(secondRoom.id,[],u);
 const calls=[],unexpected=[],unexpectedWrites=[],network=[];
 const server=await localFixture(fixture,calls,unexpected,unexpectedWrites,network);let browser,context;
 try{
 browser=await engine.launch({proxy:{server:server.proxy}});
 context=await browser.newContext({viewport:{width,height:width<=680?844:900},isMobile:width<=820,hasTouch:width<=820,serviceWorkers:'block',reducedMotion:'reduce',ignoreHTTPSErrors:true});
 // Real browser network stack uses the loopback fixture for both exact origins.
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>{errors.push(e.message);network.push({event:'pageerror',message:e.message,stack:e.stack?.slice(0,500)})});
 page.on('requestfailed',r=>{const u=new URL(r.url());network.push({event:'requestfailed',method:r.method(),path:u.origin+u.pathname,error:r.failure()?.errorText})});
 page.on('response',r=>{const u=new URL(r.url());if(u.origin===api)network.push({event:'response',method:r.request().method(),path:u.pathname,status:r.status()})});
 await page.goto(entry);await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();assert.equal(calls.length,0);
 await context.addInitScript(()=>{localStorage.setItem('pkr_token','fixture-only');localStorage.setItem('pkr_approved_device_refresh_v1','fixture-approved-device')});
 await page.goto(virtual+'/dashboard');await page.waitForURL(entry);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
 // Verify the actual summary before using networkidle. A missing report
 // endpoint or a stalled Home read cannot be mistaken for a ready page.
 // A club refresh can invalidate a completed generation between separate
 // Playwright attribute reads. Require the signed amount, count, ready
 // state and aria-busy=false on the SAME rendered generation.
 const verified=await page.waitForFunction(()=>{
  const panel=document.querySelector('[data-testid="home-performance"]');
  const net=panel?.querySelector('[data-testid="home-performance-net"]')?.textContent?.trim();
  const count=panel?.querySelector('[data-testid="home-performance-sessions"]')?.textContent?.trim();
  const action=panel?.querySelector('[data-testid="home-performance-open"]');
  const state=panel?.getAttribute('data-performance-state'),busy=panel?.getAttribute('aria-busy');
  if(state!=='ready'||busy!=='false'||!net||!/^\-\$10(?:\.00)?$/.test(net)||count!=='1'||!action?.textContent?.includes('View my results')||getComputedStyle(action).backgroundColor!=='rgb(213, 249, 106)')return false;
  return {state,busy,net,count};
 },null,{timeout:30000});
 const verifiedHome=await verified.jsonValue();await verified.dispose();
 assert.equal(verifiedHome.state,'ready');assert.equal(verifiedHome.busy,'false');assert.match(verifiedHome.net,/^-\$10(?:\.00)?$/);assert.equal(verifiedHome.count,'1');
 console.log('PASS consistent verified Home performance',engine.name(),role,width,JSON.stringify(verifiedHome));
 assert(network.some(r=>r.event==='response'&&r.method==='GET'&&r.path==='/events/fixture-room/reporting-page'&&r.status===200),'The compiled production workspace must use the versioned report endpoint');
 await page.waitForLoadState('networkidle');
 assert.equal(await page.locator(width<=680?'.stage-mobile':'.legacy-workspace-link').getAttribute('href'),'/dashboard?workspace=legacy');
 const nav=page.locator(width<=680?'.bottom':'.sidebar');
 await page.getByRole('button',{name:/Announcements & catering/}).waitFor();
 await nav.getByRole('button',{name:'Players',exact:true}).click();
 const roleFilter=await openDirectoryFilters(page);await roleFilter.selectOption('admins');
 await page.getByRole('button',{name:'Clear player filters',exact:true}).click();
 await nav.getByRole('button',{name:'Games',exact:true}).click();
 await page.getByRole('tab',{name:'Calendar',exact:true}).click();
 await page.getByRole('region',{name:'Scrollable club calendar',exact:true}).waitFor();
 assert(await page.locator('.calendar .day').evaluateAll(c=>c.length>0&&c.every(d=>d.getBoundingClientRect().width>=43.5)));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
 await accountSection(page,'Club settings');
 const liveLayout=page.getByRole('button',{name:/Live Poker/});await liveLayout.waitFor();
 if(role==='host'){await liveLayout.click();await page.getByRole('heading',{name:'Unsaved preview: Live Poker',exact:true}).waitFor();assert.equal(await page.getByTestId('v5-saved-layout').innerText(),'Saved layout: Command Centre');await page.getByRole('button',{name:'Cancel preview',exact:true}).click()}
 else assert(await liveLayout.isDisabled());
 console.log('PASS actual production workspace Batch 3 controls without provider writes',engine.name(),role,width);
 await nav.getByRole('button',{name:'Games',exact:true}).click();
 await page.getByRole('heading',{name:'Games',exact:true,level:1}).waitFor();
 if(role==='host'){await page.getByRole('tab',{name:'Hosting tools',exact:true}).click();await page.getByRole('heading',{name:'Advanced tournament host tools',exact:true}).waitFor();}else assert.equal(await page.getByRole('tab',{name:'Hosting tools',exact:true}).count(),0);
 await page.waitForLoadState('networkidle');
 for(const section of ['Games','Players','Results','Payments']){await nav.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true,level:1}).waitFor();if(section==='Results'){await page.getByRole('img',{name:/Cumulative saved net result/}).waitFor();assert.equal(await page.getByText('Results need review',{exact:true}).count(),0);}
 if(section==='Payments'){await page.getByTestId('clean-payment-rows').getByText('Fixture Host → Player B',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Retry ledger'}).count(),0);}
 await page.waitForLoadState('networkidle');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const presentation=await page.locator('.frame[data-design="production-v2"]').evaluate(root=>{const style=getComputedStyle(root),primary=[...root.querySelectorAll('.page .btn.primary')].filter(e=>e.getClientRects().length&&!e.closest('.hero'));return {bg:style.getPropertyValue('--v2-bg').trim(),accent:style.getPropertyValue('--v2-lime').trim(),font:style.fontFamily,primary:primary.map(e=>getComputedStyle(e).backgroundColor)}});
 assert.equal(presentation.bg,'#0d1627');assert.equal(presentation.accent,'#d5f96a');assert(presentation.font.toLowerCase().includes('inter')||presentation.font.includes('__'));assert(presentation.primary.every(c=>c==='rgb(213, 249, 106)'),section+' inconsistent primary action: '+JSON.stringify(presentation));
 const urls=await page.locator('a[href]').evaluateAll(a=>a.map(x=>x.href));assert(!urls.some(x=>x.includes('staging.mypkr.app')||x.includes('api-staging')));await page.screenshot({path:'artifacts/production-rehearsal/'+engine.name()+'-'+role+'-'+width+'-'+section+'.png'});}
 // Open a recorded payment, exercise both confirmation states without writing,
 // and then emulate a previously recorded paid transfer in the fixture only.
 const transferRow=()=>page.getByTestId('clean-payment-rows').getByText('Fixture Host → Player B',{exact:true});
 const paymentDialog=page.getByRole('dialog',{name:'Payment details',exact:true});
 await transferRow().click();
 await checkDialogViewport(page,paymentDialog,[paymentDialog.getByRole('button',{name:'Close',exact:true}),paymentDialog.getByRole('button',{name:'Done',exact:true})]);
 await paymentDialog.getByRole('button',{name:'Done',exact:true}).click();
 if(role==='host'){
  await page.getByRole('button',{name:'Club payments',exact:true}).click();await transferRow().click();
  await paymentDialog.getByRole('button',{name:'Record paid',exact:true}).click();
  const reasonpaid=paymentDialog.getByRole('textbox',{name:'Correction reason',exact:true});
  assert(await paymentDialog.getByRole('button',{name:'Confirm status update',exact:true}).isDisabled(),'Correction requires a verified reason');
  await reasonpaid.fill('Synthetic receipt review only; cancel without writes');
  await checkDialogViewport(page,paymentDialog,[paymentDialog.getByRole('button',{name:'Close',exact:true}),paymentDialog.getByRole('button',{name:'Confirm status update',exact:true}),paymentDialog.getByRole('button',{name:'Cancel update',exact:true})]);
  await paymentDialog.getByRole('button',{name:'Cancel update',exact:true}).click();await paymentDialog.getByRole('button',{name:'Done',exact:true}).click();
 }
 transfer.status='paid';transfer.paid_at=now-3600;transfer.payment_revision='fixture-paid-revision';
 await page.getByRole('tab',{name:'History',exact:true}).click();
 await page.getByRole('button',{name:'Refresh ledger',exact:true}).click();await transferRow().click();
 await paymentDialog.getByText('Recorded paid',{exact:true}).waitFor();
 await checkDialogViewport(page,paymentDialog,[paymentDialog.getByRole('button',{name:'Close',exact:true}),paymentDialog.getByRole('button',{name:'Done',exact:true})]);
 if(role==='host'){
  await paymentDialog.getByRole('button',{name:'Record unpaid',exact:true}).click();
  const reasonunpaid=paymentDialog.getByRole('textbox',{name:'Correction reason',exact:true});
  assert(await paymentDialog.getByRole('button',{name:'Confirm status update',exact:true}).isDisabled(),'Correction requires a verified reason');
  await reasonunpaid.fill('Synthetic receipt review only; cancel without writes');
  await checkDialogViewport(page,paymentDialog,[paymentDialog.getByRole('button',{name:'Confirm status update',exact:true}),paymentDialog.getByRole('button',{name:'Cancel update',exact:true})]);
  await paymentDialog.getByRole('button',{name:'Cancel update',exact:true}).click();
 }
 await paymentDialog.getByRole('button',{name:'Done',exact:true}).click();
 // Other shared modal types: club tools, notification centre, cash/tournament
 // scheduling, sign-out and club switching. Nothing here submits a record.
 await page.getByRole('button',{name:/^Game-night expenses/}).click();
 const experience=page.getByRole('dialog',{name:'Game-night expenses',exact:true});
 await checkDialogViewport(page,experience,[experience.getByRole('button',{name:'Close club tools',exact:true})]);await experience.getByRole('button',{name:'Close club tools',exact:true}).click();
 await page.getByRole('button',{name:/^Open notification centre/}).click();
 const notifications=page.getByRole('dialog',{name:'Notifications',exact:true});
 await checkDialogViewport(page,notifications,[notifications.getByRole('button',{name:'Close notifications',exact:true}),notifications.getByRole('button',{name:'Notification preferences',exact:true})]);await notifications.getByRole('button',{name:'Close notifications',exact:true}).click();
 if(role==='host'){
  await nav.getByRole('button',{name:'Games',exact:true}).click();
  await page.getByRole('button',{name:'Schedule game',exact:true}).filter({visible:true}).first().click();
  const scheduler=page.locator('dialog.schedule-dialog[open]');
  await checkDialogViewport(page,scheduler,[scheduler.getByRole('button',{name:'Close scheduler',exact:true}),scheduler.getByRole('button',{name:'Game templates',exact:true})]);
  await scheduler.getByRole('button',{name:'Tournament',exact:true}).click();
  await checkDialogViewport(page,scheduler,[scheduler.getByRole('button',{name:'Close scheduler',exact:true}),scheduler.getByRole('button',{name:'Cash game',exact:true})]);
  await scheduler.getByRole('button',{name:'Close scheduler',exact:true}).click();
 }
 await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 const signout=page.getByRole('dialog',{name:'Confirm sign-out',exact:true});
 await checkDialogViewport(page,signout,[signout.getByRole('button',{name:'Cancel',exact:true}),signout.getByRole('checkbox',{name:'Confirm synchronised changes'})]);await signout.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Switch club',exact:true}).filter({visible:true}).click();
 const clubs=page.getByRole('dialog',{name:'Select club',exact:true});
 await checkDialogViewport(page,clubs,[clubs.getByRole('button',{name:'Close club selector',exact:true}),clubs.getByRole('button',{name:'Select club Fixture Second Club',exact:true})]);
 await page.getByRole('button',{name:'Select club Fixture Second Club',exact:true}).click();await page.getByRole('heading',{name:'No upcoming game',exact:true}).waitFor();await page.waitForLoadState('networkidle');
 assert.equal(await page.getByRole('button',{name:/Announcements & catering/}).count(),0);
 if(role==='host'){await nav.getByRole('button',{name:'Games',exact:true}).click();await page.getByRole('tab',{name:'Hosting tools',exact:true}).click();assert.equal(await page.getByRole('heading',{name:'Advanced tournament host tools',exact:true}).count(),0);await page.waitForLoadState('networkidle');}
 if(errors.length||unexpected.length||unexpectedWrites.length){console.error('Synthetic network diagnostics',JSON.stringify({engine:engine.name(),role,width,errors,unexpected,unexpectedWrites,network}));}
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[],'No writes expected from returning approved-device fixture');assert(calls.length>0&&calls.every(x=>x==='GET'));
 await page.goto(entry+'?code=unexpected');await page.getByRole('heading',{name:'Workspace unavailable'}).waitFor();assert.equal(new URL(page.url()).search,'');
 console.log('PASS isolated production origin, existing authenticated handoff and responsive workspace',engine.name(),role,width);
 }finally{if(context)await context.close();if(browser)await browser.close();await server.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
