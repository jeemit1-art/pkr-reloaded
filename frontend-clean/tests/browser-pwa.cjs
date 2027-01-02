const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),http=require('node:http');const origin='http://127.0.0.1:3000',out='artifacts';fs.mkdirSync(out,{recursive:true});
// Exercise actual worker handlers in an isolated VM without a push provider.
const handlers={},shows=[],opened=[],network=[];
const worker={location:{origin},addEventListener:(name,fn)=>handlers[name]=fn,clients:{claim:async()=>{},openWindow:async url=>{opened.push(url)}},registration:{showNotification:async(...args)=>{shows.push(args)}}};
vm.runInNewContext(fs.readFileSync('public/pkr-clean-sw.js','utf8'),{self:worker,URL,Response,fetch:async(req,opts)=>{network.push({req,opts});throw Error('offline')}});
(async()=>{
 let work;handlers.push({data:{json:()=>({title:'Private player',body:'Balance $100',data:{url:'https://example.invalid/token'}})},waitUntil:p=>work=p});await work;assert.equal(shows[0][0],'PKR update');assert(!JSON.stringify(shows).includes('Private player'));assert(!JSON.stringify(shows).includes('example.invalid'));
 handlers.notificationclick({notification:{data:{url:'https://example.invalid'},close(){}},waitUntil:p=>work=p});await work;assert.deepEqual(opened,[origin+'/?alerts=1']);
 for(const path of ['/games/abc/play','/events/abc','/?code=private','/phone-invite/private','/api/private']){let intercept=false;handlers.fetch({request:{mode:'navigate',method:'GET',url:origin+path},respondWith:()=>{intercept=true}});assert(!intercept,'Never intercept private or gameplay route '+path)}
 let response;handlers.fetch({request:{mode:'navigate',method:'GET',url:origin+'/'},respondWith:p=>response=p});assert.equal((await response).status,503);assert.equal(network[0].opts.cache,'no-store');
 const browser=await chromium.launch();try{const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'}),page=await context.newPage();try{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/install');await page.getByRole('heading',{name:'Install and reconnect',exact:true}).waitFor();const manifest=await page.getAttribute('link[rel="manifest"]','href');assert.equal(manifest,'/pkr-clean.webmanifest');const response=await context.request.get(origin+manifest);assert(response.ok());const data=await response.json();assert.equal(data.id,'/pkr-clean-workspace');assert.equal(data.start_url,'/');assert.equal(data.scope,'/');assert.equal(data.display,'standalone');assert(data.icons.some(i=>i.purpose==='maskable'));assert(data.icons.every(i=>i.src.includes('v4')));assert.equal(await page.getAttribute('link[rel="icon"]','href'),'/pkr-icon-v4-192.png');for(const icon of data.icons){const image=await context.request.get(origin+icon.src);assert(image.ok());const png=await image.body();assert.equal(png.readUInt32BE(16),Number(icon.sizes.split('x')[0]));assert.equal(png.readUInt32BE(20),Number(icon.sizes.split('x')[1]))}
 assert.equal(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))),false);
 await page.getByRole('button',{name:'Prepare this browser for installation'}).click();await page.getByText('Clean workspace worker active',{exact:true}).waitFor();const status=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {path:new URL(r.active.scriptURL).pathname,scope:r.scope,cache:await caches.keys()}});assert.equal(status.path,'/pkr-clean-sw.js');assert.equal(status.scope,origin+'/');assert.deepEqual(status.cache,[]);await page.screenshot({path:out+'/pwa-install-390.png'});assert.deepEqual(errors,[]);
 // Verify that the actual app is controlled, not merely that registration exists.
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated'&&new URL(navigator.serviceWorker.controller.scriptURL).pathname==='/pkr-clean-sw.js');
 console.log('PASS app manifest, original icons, explicit registration and actual controlling worker');
 }finally{await context.close()}
 // Browser emulation of offline mode does not necessarily disable networking
 // inside a service worker. Use a separate real HTTP origin and make its
 // transport fail, while keeping the exact production candidate worker intact.
 let fail=false,requests=0,failedRequests=0,fixtureWorkerVersion=1;
 const fixture=http.createServer((req,res)=>{
   if(req.url==='/pkr-clean-sw.js'){res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store','Service-Worker-Allowed':'/'});res.end(fs.readFileSync('public/pkr-clean-sw.js','utf8')+'\nself.__fixtureVersion='+fixtureWorkerVersion+';\n');return}
   if(req.url==='/'){requests++;if(fail){failedRequests++;req.socket.destroy();return}res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<!doctype html><html><h1>Online fixture</h1><label>Fictional draft<input id="fixture-draft"></label></html>');return}
   res.writeHead(404);res.end();
 });
 await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(0,'127.0.0.1',resolve)});
 const fixtureOrigin='http://127.0.0.1:'+fixture.address().port;
 const isolated=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'});try{
   const page=await isolated.newPage();await page.goto(fixtureOrigin+'/');await page.getByRole('heading',{name:'Online fixture',exact:true}).waitFor();
   await page.evaluate(async()=>{await navigator.serviceWorker.register('/pkr-clean-sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready});
   await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
   const online=await page.goto(fixtureOrigin+'/');assert.equal(online.status(),200);assert.equal(online.fromServiceWorker(),true,'Online root must be served through the actual worker');
   const before=requests;fail=true;
   const offline=await page.goto(fixtureOrigin+'/');assert.equal(offline.fromServiceWorker(),true,'Offline page must come from the worker');assert.equal(offline.status(),503);assert(failedRequests>0&&requests>before,'The worker must attempt a real failed network request');
   await page.getByRole('heading',{name:'Connection required',exact:true}).waitFor();assert.equal(await page.getByText('No cached private data is available.',{exact:false}).count(),1);
   assert.equal(await page.getByRole('heading',{name:'Online fixture',exact:true}).count(),0);assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
   await page.screenshot({path:out+'/pwa-offline-390.png'});
   fail=false;await page.getByRole('link',{name:'Reconnect to PKR'}).click();await page.getByRole('heading',{name:'Online fixture',exact:true}).waitFor();
   console.log('PASS real worker transport failure, no private cache, offline message and online recovery');
   // Exercise an actual waiting update without modifying the shipped worker.
   await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
   await page.getByLabel('Fictional draft').fill('Unsubmitted fixture draft');
   const updateRequests=requests;fixtureWorkerVersion=2;
   await page.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration('/');await reg.update()});
   await page.waitForFunction(async()=>{const reg=await navigator.serviceWorker.getRegistration('/');return reg?.waiting?.state==='installed'});
   assert.equal(await page.getByLabel('Fictional draft').inputValue(),'Unsubmitted fixture draft');
   assert.equal(requests,updateRequests,'Detection must not reload the old client');
   let replacement;
   for(const sw of isolated.serviceWorkers()){try{if(await sw.evaluate(()=>self.__fixtureVersion)===2)replacement=sw}catch{}}
   assert(replacement,'Replacement worker must be observable while waiting');
   await page.close();
   const deadline=Date.now()+15000;let activated=false;
   while(Date.now()<deadline){try{activated=await replacement.evaluate(()=>self.registration.waiting===null&&self.registration.active?.state==='activated');if(activated)break}catch{}await new Promise(resolve=>setTimeout(resolve,150))}
   assert(activated,'Waiting worker should activate after the old client closes');
   const reopened=await isolated.newPage();await reopened.goto(fixtureOrigin+'/');await reopened.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
   assert.equal(await reopened.getByLabel('Fictional draft').inputValue(),'');assert.deepEqual(await reopened.evaluate(()=>caches.keys()),[]);
   console.log('PASS real service worker update waits for the old client, preserves the open draft and activates on relaunch (browser fixture only)');
 }finally{await isolated.close();await new Promise(resolve=>fixture.close(resolve))}
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
