'use strict';
// Compiled web UI, fictional notifications and read receipts only.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,user,upcoming,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/v5-account';fs.mkdirSync(out,{recursive:true});
async function scenario(browser,role,theme,width){
 const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 const notices=[
  {id:'synthetic-game-alert',event_id:room.id,category:'game',kind:'game_scheduled',title:'Upcoming game',body:'Check attendance and seating',target:'/games/'+upcoming.id,created_at:Math.floor(FIXED_TIME/1000),read_at:null,actioned_at:null},
  {id:'synthetic-payment-alert',event_id:room.id,category:'payment',kind:'payment_due',title:'Settlement records',body:'Open the saved payment workspace',target:'/payments?room='+room.id,created_at:Math.floor(FIXED_TIME/1000)-100,read_at:null,actioned_at:null}
 ];
 const writes=[],errors=[];
 await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_appearance_v1',theme);localStorage.setItem('pkr_personal_visual_style_v1','private-club');},{storage:initialStorage,theme});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(url.origin===BASE)return route.continue();if(url.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,PUT,POST,PATCH,OPTIONS'};
  const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  if(method==='OPTIONS')return send({});
  if(url.pathname==='/notifications'&&method==='GET')return send({available:true,items:notices,unread:notices.filter(n=>!n.read_at).length});
  if(url.pathname==='/notifications/preferences'&&method==='GET')return send({available:true,preferences:[{category:'game',enabled:true},{category:'payment',enabled:true}]});
  if(url.pathname==='/notifications/quiet-hours'&&method==='GET')return send({available:true,quiet:null});
  if(method!=='GET'){
   const id=notices.find(n=>url.pathname.startsWith('/notifications/'+n.id+'/')||url.pathname==='/notifications/'+n.id);
   const body=JSON.parse(req.postData()||'{}');const action=body.action||url.pathname.split('/').at(-1);
   if(id&&['read','actioned'].includes(action)){writes.push({id:id.id,action});id.read_at=100;if(action==='actioned')id.actioned_at=100;return send({ok:true});}
   writes.push({unexpected:method+' '+url.pathname});return send({error:'Read only synthetic fixture'},403);
  }
  try{return send(fixture.resolve(url,method,req.postData()))}catch(e){return send({error:String(e)},404)}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(12000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',e=>errors.push(e.message));
 const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const geo=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(geo.scroll<=geo.width+4,JSON.stringify(geo));await page.screenshot({path:out+'/'+label+'-'+name+'.png',fullPage:true,animations:'disabled'});};
 try{
  await page.goto(BASE+'/account');
  const account=page.locator('[data-pkr-v5-owned="account"]');await account.waitFor();
  const nav=account.getByRole('navigation',{name:'Account sections'});
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['Preferences','Security & devices','Notifications','Subscription','Privacy']);
  assert(await account.getByRole('heading',{name:user.name,exact:true}).isVisible());
  const tabsFit=await nav.evaluate(el=>{const r=el.getBoundingClientRect();return [...el.querySelectorAll('button')].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left-1&&x.right<=r.right+1&&x.height>=44})});assert(tabsFit,'Every account section must be visible, not horizontally clipped');
  const appearance=account.getByTestId('personal-appearance');assert.equal(await appearance.locator('img:visible').count(),0);assert.equal(await appearance.getByRole('group',{name:'PKR colour mode'}).getByRole('button').count(),3);
  await capture('preferences');
  const bell=page.locator('[data-pkr-inbox-slot="'+(width>=1100?'desktop':'mobile')+'"] button');await bell.waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="inbox-button"]').count(),1);
  const bellBox=await bell.boundingBox(),header=await page.locator(width>=1100?'.v5-desktop-topbar':'.v5-mobile-topbar').boundingBox();
  assert(bellBox.x>=header.x&&bellBox.x+bellBox.width<=header.x+header.width&&bellBox.y>=header.y-1&&bellBox.y+bellBox.height<=header.y+header.height+1,'Inbox control must remain inside the real visible header');
  await nav.getByRole('button',{name:'Security & devices',exact:true}).click();await account.getByTestId('app-version-settings').waitFor();await capture('security');
  await nav.getByRole('button',{name:'Subscription',exact:true}).click();await account.getByRole('heading',{name:'Subscription & entitlement'}).waitFor();await capture('subscription');
  await nav.getByRole('button',{name:'Privacy',exact:true}).click();assert(await account.getByRole('link',{name:'Manage account deletion'}).isVisible());await capture('privacy');
  await nav.getByRole('button',{name:'Notifications',exact:true}).click();await account.getByRole('heading',{name:'Notification preferences',exact:true}).waitFor();await capture('notification-preferences');
  assert.deepEqual(writes,[],'Reading settings must not change financial, push or account state');
  await bell.click();await page.waitForURL('**/account/notifications');
  const inbox=page.locator('[data-pkr-v5-owned="notification-inbox"]');await inbox.getByText('Upcoming game',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="inbox-button"]').count(),0,'No duplicate inbox controller');
  assert.equal(await inbox.locator('.notification-row').count(),2);await capture('inbox');
  await inbox.locator('.notification-row').filter({hasText:'Upcoming game'}).getByRole('button',{name:'Mark read'}).click();
  await inbox.getByRole('button',{name:'Unread',exact:true}).click();
  await inbox.getByText('Upcoming game',{exact:true}).waitFor({state:'hidden'});assert.equal(await inbox.locator('.notification-row').count(),1);
  await inbox.locator('.notification-row').getByRole('button',{name:'Archive alert'}).click();
  await inbox.getByRole('button',{name:'To action',exact:true}).click();await inbox.getByText('Settlement records',{exact:true}).waitFor({state:'hidden'});
  assert.deepEqual(writes,[{id:'synthetic-game-alert',action:'read'},{id:'synthetic-payment-alert',action:'actioned'}]);
  await inbox.getByRole('button',{name:'Notification preferences',exact:true}).click();await page.waitForURL('**/account#settings-notifications');await account.getByRole('heading',{name:'Notification preferences',exact:true}).waitFor();
  assert.deepEqual(errors,[]);console.log('PASS '+label+' account sections, header inbox, real fixture receipts and private settings routes');
 }catch(e){await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{});throw e}
 finally{await ctx.close()}
}
(async()=>{const browser=await chromium.launch({headless:true}),fail=[];try{for(const role of ['host','cohost','member'])for(const [theme,width] of [['dark',390],['light',1440]]){try{await scenario(browser,role,theme,width)}catch(e){fail.push(role+'-'+theme+'-'+width+': '+e.message)}}}finally{await browser.close()}if(fail.length)throw Error(fail.join('\n'))})().catch(e=>{console.error(e);process.exitCode=1});
