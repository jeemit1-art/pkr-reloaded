const assert=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',api='http://127.0.0.1:8787';
(async()=>{const browser=await chromium.launch();try{
 for(const scenario of ['host','player','lost-response']){
  const me={id:'qa-first',name:'QA First',email:'qa@example.invalid',avatar_url:null,plan:'trial',is_active:scenario!=='player',trial_active:scenario!=='player'},now=Math.floor(Date.now()/1000),club={id:'new-club',name:'QA Acceptance Club',description:'Fictional club',buy_in:0,host_id:me.id,created_at:now,role:'host',status:'active'},member={id:me.id,name:me.name,role:'host'},writes=[];
  let rooms=[];
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await context.addInitScript(()=>localStorage.setItem('pkr_token','first-use-fixture'));
  const errors=[];await context.route('**/*',async route=>{const request=route.request(),u=new URL(request.url()),method=request.method();
   if(u.origin===origin)return route.continue();if(u.origin!==api)return route.abort();
   const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,POST','access-control-allow-headers':'authorization,content-type'};
   const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(data)});
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   if(method==='POST'&&u.pathname==='/events'&&scenario!=='player'){
    const body=request.postDataJSON();assert.deepEqual(body,{name:club.name,description:club.description,buy_in:0});writes.push(body);assert.equal(writes.length,1);rooms=[club];
    if(scenario==='lost-response')return route.abort();return reply(club,201)
   }
   if(method!=='GET')throw Error('Unexpected write '+method+' '+u.pathname);
   const data={'/auth/me':me,'/events':rooms,'/events/new-club':{...club,members:[member]},'/events/new-club/games':[],'/events/new-club/history':[],'/events/new-club/leaderboard':[],'/events/new-club/join-requests':{requests:[]},'/events/new-club/dashboard-layout':{event_id:club.id,layout:'command'},'/invitations/v1/capabilities':{enabled:true},'/invitations/v1/my-invitations':{items:[]},'/invitations/v1/my-games':{viewer_id:me.id,games:[]}};
   return reply(data[u.pathname]??{error:'Unavailable'},u.pathname in data?200:404)
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('heading',{name:'No available clubs',exact:true}).waitFor();
  await page.getByRole('button',{name:/Create a private club/}).click();await page.getByRole('heading',{name:'First club setup'}).waitFor();
  if(scenario==='player'){
   await page.getByText('Your saved account does not currently have active hosting access.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Review club setup'}).count(),0);
   await page.getByRole('button',{name:/Join an existing club/}).click();for(const host of ['https://example.invalid','https://mypkr.app']){await page.getByLabel('Paste invitation link').fill(host+'/invitations/accept/'+'a'.repeat(64));await page.getByRole('button',{name:'Open invitation',exact:true}).click();await page.getByText('Use a valid private PKR invitation link.',{exact:true}).waitFor()}assert.equal(writes.length,0);
   await context.setOffline(true);await page.getByRole('status',{name:'Connection status'}).getByText('Browser reports offline',{exact:true}).waitFor();await page.getByLabel('Paste invitation link').fill('https://staging.mypkr.app/invitations/accept/'+'a'.repeat(64));await page.getByRole('button',{name:'Open invitation',exact:true}).click();await page.getByText('Reconnect before opening a private invitation.',{exact:true}).waitFor();await context.setOffline(false);await page.getByRole('status',{name:'Connection status'}).getByText('Connection reported restored',{exact:true}).waitFor();await page.getByRole('button',{name:'Dismiss connection notice'}).click();assert.equal(writes.length,0);
   const destination=origin+'/invitations/accept/'+'a'.repeat(64);await page.route(destination,r=>r.fulfill({status:200,contentType:'text/html',body:'<h1>Fixture invitation destination</h1>'}));await page.getByRole('button',{name:'Open invitation',exact:true}).click();await page.waitForURL(destination);await page.getByRole('heading',{name:'Fixture invitation destination'}).waitFor();assert.equal(writes.length,0)
  }else{
   await page.getByLabel('Club name',{exact:true}).fill('X');await page.getByRole('button',{name:'Review club setup'}).click();await page.getByRole('alert').filter({hasText:'3–80 characters'}).waitFor();
   await page.getByLabel('Club name',{exact:true}).fill(club.name);await page.getByLabel('Club description').fill(club.description);await page.getByRole('button',{name:'Review club setup'}).click();assert.equal(writes.length,0);await page.getByRole('button',{name:'Confirm create club'}).click();
   if(scenario==='lost-response'){await page.getByRole('button',{name:'Check saved clubs',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Confirm create club'}).count(),0);await page.getByRole('button',{name:'Check saved clubs',exact:true}).click()}
   await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();assert.equal(writes.length,1);assert.equal(await page.evaluate(()=>localStorage.getItem('pkr-clean-room')),club.id)
  }
  assert.deepEqual(errors,[]);fs.mkdirSync('artifacts/first-use',{recursive:true});await page.screenshot({path:'artifacts/first-use/'+scenario+'.png'});await context.close();console.log('PASS verified first-use setup',scenario)
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
