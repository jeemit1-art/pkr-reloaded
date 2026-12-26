'use strict';
// Cover the actual default full dashboard, not only the older Game Night
// Focus route. All membership and payment records here are fictional.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture,upcoming,liveGame,settled,transfersFor}=require('../scripts/launch-fixture.cjs');
function audit(){
 const rgb=s=>{const m=s.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\)/);return m?[+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]:null;};
 const blend=(a,b)=>a.slice(0,3).map((x,i)=>x*a[3]+b[i]*(1-a[3])).concat(1);
 const lum=c=>c.slice(0,3).reduce((n,x,i)=>{x/=255;return n+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)},0);
 const ratio=(a,b)=>{let l=lum(a),r=lum(b);return(Math.max(l,r)+.05)/(Math.min(l,r)+.05)};
 const cls=e=>e.tagName.toLowerCase()+(typeof e.className==='string'&&e.className.trim()?'.'+e.className.trim().split(/\s+/).slice(0,4).join('.'):'');
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&!e.closest('[aria-hidden="true"],[inert]')};
 const rows=[];const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 while(walker.nextNode()){
  const n=walker.currentNode,t=n.textContent.trim(),e=n.parentElement;if(!t||!e||!visible(e)||e.closest('script,style,svg,canvas,noscript,[disabled],[aria-disabled="true"],.pkr-rank-chip'))continue;
  const range=document.createRange();range.selectNodeContents(n);const rect=range.getBoundingClientRect();if(!rect.width||!rect.height)continue;
  let bg=[245,243,236,1],chain=[],opacity=1,gradient=false,bgElement='page';
  for(let p=e;p;p=p.parentElement){const c=getComputedStyle(p);opacity*=parseFloat(c.opacity)||0;const b=rgb(c.backgroundColor);if(c.backgroundImage!=='none')gradient=true;if(b&&b[3]>0){chain.push(b);if(bgElement==='page')bgElement=cls(p);if(b[3]===1)break;}}
  if(opacity<.3||gradient)continue;
  for(let i=chain.length-1;i>=0;i--)bg=blend(chain[i],bg);
  const s=getComputedStyle(e),fg=rgb(s.webkitTextFillColor)||rgb(s.color);if(!fg)continue;
  fg[3]*=opacity;const contrast=ratio(blend(fg,bg),bg),size=parseFloat(s.fontSize),weight=parseFloat(s.fontWeight),minimum=size>=24||(size>=18.67&&weight>=700)?3:4.5;
  if(contrast+0.03<minimum)rows.push({ratio:+contrast.toFixed(2),minimum,text:t.slice(0,55),element:cls(e),parent:cls(e.parentElement),bgElement,fg:fg.map(Math.round).join(','),bg:bg.map(Math.round).join(',')});
 }
 const unique=[...new Map(rows.map(x=>[x.element+'|'+x.parent+'|'+x.bgElement+'|'+x.fg+'|'+x.bg,x])).values()].sort((a,b)=>a.ratio-b.ratio);
 return {total:rows.length,issues:unique,overflow:document.documentElement.scrollWidth-innerWidth,theme:document.documentElement.dataset.pkrPersonalTheme};
}

const cases=[
 {id:'command-empty',layout:'command',schedule:'empty',ledger:'none'},
 {id:'command-upcoming',layout:'command',schedule:'upcoming',ledger:'pending'},
 {id:'command-live',layout:'command',schedule:'live',ledger:'pending'},
 {id:'command-unverified',layout:'command',schedule:'empty',ledger:'unverified'},
 {id:'command-new-club',layout:'command',schedule:'empty',ledger:'new'},
 {id:'live-empty',layout:'live',schedule:'empty',ledger:'none'},
 {id:'live-upcoming',layout:'live',schedule:'upcoming',ledger:'pending'},
 {id:'live-active',layout:'live',schedule:'live',ledger:'pending'},
 {id:'cohost-empty',layout:'command',schedule:'empty',ledger:'none',role:'cohost'},
 {id:'night-empty',layout:'command',schedule:'empty',ledger:'none',home:'night'},
 {id:'night-upcoming',layout:'command',schedule:'upcoming',ledger:'pending',home:'night'},
 {id:'player-empty',layout:'command',schedule:'empty',ledger:'none',role:'member'},
 {id:'player-upcoming',layout:'command',schedule:'upcoming',ledger:'pending',role:'member'}
];
const out='/tmp/pkr-full-home-light';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});const reports=[];
try{for(const c of cases.filter(c=>!process.env.PKR_CASES||process.env.PKR_CASES.split(',').includes(c.id)))for(const width of (process.env.PKR_WIDTHS||'390,768,1440').split(',').map(Number))for(const theme of (process.env.PKR_THEMES||'light').split(',')){
 const label=[c.id,theme,width].join(' ');const fixture=createFixture();
 fixture.state.role=c.role||'host';fixture.state.layout=c.layout;
 const history=c.ledger==='new'?[]:c.ledger==='none'||c.ledger==='unverified'?settled.slice(0,1):settled.slice(0,2);
 const current=c.schedule==='live'?[liveGame]:c.schedule==='upcoming'?[upcoming]:[];
 const transfers=c.ledger==='pending'?history.flatMap(transfersFor):[];
 const ctx=await browser.newContext({viewport:{width,height:width<500?873:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
 await ctx.addInitScript(({stored,theme,home})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);localStorage.setItem('pkr_home_view:v2',home);},{stored:initialStorage,theme,home:c.home||'full'});
 await ctx.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();const p=url.pathname,headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});if(req.method()==='OPTIONS')return send({});
 if(req.method()==='GET'){
  if(p==='/events/'+room.id+'/games')return send([...current,...history]);
  if(p==='/events/'+room.id+'/history')return send(history);
  if(p==='/events/'+room.id+'/join-requests')return send({requests:[]});
  if(p==='/events/'+room.id+'/leaderboard'&&c.ledger==='new')return send([]);
  if(p==='/events/'+room.id+'/settlement-ledger')return c.ledger==='unverified'?send({error:'Unavailable'},503):send({games:history,transfers});
  if(c.ledger==='unverified'&&history.some(g=>p==='/games/'+g.id||p==='/games/results/'+g.results_token))return send({error:'Unavailable'},503);
 }
 try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}});
 const page=await ctx.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  // No ?home=night query: reproduce the screenshot's normal landing route.
  await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});
  const full=c.role!=='member'&&c.home!=='night';
  if(full){
   await page.locator('.pkr-dual-root[data-layout="'+c.layout+'"]:not([hidden]) .pkr-dual-hero').waitFor({state:'visible'});
   const card=page.getByTestId('room-outstanding').filter({visible:true});
   // Wait for the actual saved payment state, not a transient loading view.
   await card.waitFor({state:'visible'});await card.locator('.pkr-room-outstanding-total').filter({hasNotText:/Checking records/}).waitFor({state:'visible'});
   if(c.schedule==='empty')await page.getByRole('heading',{name:c.layout==='command'?'No session scheduled':'No game scheduled',exact:true}).waitFor();
   if(c.ledger==='none'){
    await card.getByText('No outstanding payment transfers recorded for this room.',{exact:true}).waitFor();
    assert.equal(await card.getByTestId('room-outstanding-amount').innerText(),'$0');
    await card.locator('.pkr-room-outstanding-no-transfers summary').click();
    await card.getByText('These games have no transfer entries in the saved ledger.',{exact:false}).waitFor();
   }
   if(c.ledger==='unverified')await card.getByTestId('room-payment-unverified').waitFor();
   if(c.ledger==='pending')await card.locator('.pkr-room-outstanding-row').first().waitFor();
  }else{
   await page.locator(c.role==='member'?'[data-testid="private-club-player-home"]':'[data-testid="private-club-host-home"]').first().waitFor({state:'visible'});
  }
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(200);
  const result=await page.evaluate(audit);
  const surfaces=full?await page.evaluate(()=>{const s=sel=>{const el=document.querySelector(sel),c=el&&getComputedStyle(el);if(!c)return null;let paint=el,paintStyle=c;while(paint.parentElement&&paintStyle.backgroundColor==='rgba(0, 0, 0, 0)'){paint=paint.parentElement;paintStyle=getComputedStyle(paint);}return {bg:c.backgroundColor,img:c.backgroundImage,color:c.color,border:c.borderColor,pad:parseFloat(c.paddingLeft),paint:paintStyle.backgroundColor,paintImage:paintStyle.backgroundImage,padBlock:parseFloat(c.paddingTop)}};return {hero:s('.pkr-dual-root:not([hidden]) .pkr-dual-hero'),next:s('.pkr-dual-root:not([hidden]) :is(.pkr-dual-nextgame,.pkr-home-rsvp-board)'),payments:s('.pkr-dual-root:not([hidden]) .pkr-room-outstanding')};}):null;
  const issues=[];
  if(theme==='light'&&full&&process.env.PKR_BASELINE!=='1'){
   assert.equal(surfaces.hero.bg,'rgb(20, 56, 47)','Full dashboard hero must match approved slate');
   assert.equal(surfaces.next.bg,'rgb(252, 252, 247)','Next game panel must actually be light');assert.equal(surfaces.next.img,'none');assert(surfaces.next.pad>=16,'Next game panel needs interior spacing');
   const payment=surfaces.payments;
   assert.equal(payment.bg,'rgba(0, 0, 0, 0)','Payments must remain an unboxed record section');
   assert.equal(payment.img,'none');assert.equal(payment.paintImage,'none','Underlying light canvas must not hide a gradient');
   assert(['rgb(245, 245, 239)','rgb(252, 252, 247)','rgb(255, 255, 255)'].includes(payment.paint),'Transparent payment section must actually sit on a light canvas: '+JSON.stringify(payment));
   assert(payment.padBlock>=16,'Payment records need breathing space');
  }
  if(result.total)issues.push(result.total+' text contrast failures');if(result.overflow>4)issues.push('horizontal overflow');if(errors.length)issues.push(...errors);
  reports.push({label,...result,surfaces,errors:issues});console.log((issues.length?'FAIL ':'PASS ')+label+' '+result.total+' contrast failures, overflow '+result.overflow);if(result.total)console.log('CONTRAST_DIAGNOSTICS '+JSON.stringify({label,issues:result.issues}));
   if(result.total)console.error('CONTRAST_DIAGNOSTICS '+JSON.stringify({label,issues:result.issues}));
  if(c.id==='command-empty'||process.env.PKR_SCREENSHOTS==='1')await page.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',fullPage:false,animations:'disabled'});
 }catch(e){reports.push({label,error:e.message});console.log('FAIL '+label+' '+e.message.slice(0,350));}finally{await ctx.close();}
}}finally{await browser.close();}
fs.writeFileSync(process.env.PKR_REPORT||out+'/report.json',JSON.stringify(reports,null,2));const failed=reports.filter(r=>r.error||r.errors?.length);console.log('SUMMARY '+reports.length+' scenarios; '+failed.length+' failed');process.exitCode=failed.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
