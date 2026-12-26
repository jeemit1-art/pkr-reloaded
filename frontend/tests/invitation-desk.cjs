'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,FIXED_TIME,room,initialStorage,createFixture,upcoming,liveGame,settled}=require('../scripts/launch-fixture.cjs');
const out='/tmp/pkr-invitation-check';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});const reports=[];
try{
for(const role of (process.env.PKR_ROLES||'host,member').split(','))for(const theme of (process.env.PKR_THEMES||'dark,light').split(','))for(const width of (process.env.PKR_WIDTHS||'390,768,1440').split(',').map(Number))for(const state of ['empty','upcoming','live']){
 const label=[role,theme,width,state].join(' '),fixture=createFixture();fixture.state.role=role;
 const games=state==='empty'?settled:state==='upcoming'?[upcoming,...settled]:[liveGame,...settled];
 const context=await browser.newContext({viewport:{width,height:width<600?850:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
 await context.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
 await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
  const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  if(req.method()==='OPTIONS')return send({});
  if(url.pathname==='/events/'+room.id+'/games')return send(games);
  try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}
 });
 const page=await context.newPage();
 // These historical synthetic fixtures represent a specific game night.
 // Freeze only the browser's date, preserving normal timers and requests.
 await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=night',{waitUntil:'domcontentloaded'});
  const root=page.getByTestId('game-night-hub');await root.waitFor();
  await root.locator(state==='empty'?'.pkr-invite-empty-hero':'.pkr-invite-session').waitFor();
  if(state==='upcoming')await root.locator('.pkr-invite-stats').waitFor();
  if(state==='live')await root.getByRole('region',{name:'Live table sharing'}).waitFor();
  await page.evaluate(()=>document.fonts.ready);await page.mouse.move(0,0);
  const result=await root.evaluate(el=>{
   const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};
   const style=e=>{const c=getComputedStyle(e);return {bg:c.backgroundColor,img:c.backgroundImage,fill:c.webkitTextFillColor,insideLead:!!e.closest('.pkr-invite-empty-hero,.pkr-invite-session'),pad:parseFloat(c.paddingLeft),radius:c.borderRadius,shadow:c.boxShadow,filter:c.filter,font:parseFloat(c.fontSize),border:c.borderLeftWidth};};
   const r=rect(el),lead=el.querySelector('.pkr-invite-empty-hero,.pkr-invite-session');
   const children=[...el.children].filter(e=>rect(e).h>0);
   const gaps=children.slice(1).map((e,i)=>rect(e).y-rect(children[i]).bottom);
   const steps=[...el.querySelectorAll('.pkr-invite-how-grid>div')].map(e=>({...style(e),rect:rect(e)}));
   const cards=[...el.querySelectorAll('.pkr-invite-workflow-grid>.pkr-invite-card,.pkr-invite-roster,.pkr-invite-stats>button')].map(e=>({...style(e),rect:rect(e)}));
   const primary=[...el.querySelectorAll('button.pkr-invite-primary')].filter(e=>rect(e).h>0).map(e=>({...style(e),rect:rect(e)}));
   // Check actual text fill as well as effective opaque backgrounds.
   const rgb=s=>{const m=s.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\)/);return m?[+m[1],+m[2],+m[3],m[4]===undefined?1:+m[4]]:null;};
   const lum=c=>c.slice(0,3).reduce((n,x,i)=>{x/=255;return n+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)},0);
   const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
   const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const low=[];
   while(walker.nextNode()){
    const n=walker.currentNode,t=n.textContent.trim(),e=n.parentElement;if(!t||!e||!rect(e).h||e.closest('script,style,svg,[disabled],.pkr-invite-more-content'))continue;
    const range=document.createRange();range.selectNodeContents(n);if(!range.getBoundingClientRect().height)continue;
    let bg=null;for(let p=e;p;p=p.parentElement){const c=rgb(getComputedStyle(p).backgroundColor);if(c&&c[3]===1){bg=c;break;}}
    const s=getComputedStyle(e),fg=rgb(s.webkitTextFillColor)||rgb(s.color);if(!bg||!fg)continue;
    const threshold=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.67&&parseFloat(s.fontWeight)>=700)?3:4.5;
    if(ratio(fg,bg)+.04<threshold)low.push({text:t.slice(0,80),class:e.className,fg,bg,ratio:ratio(fg,bg)});
   }
   return {root:r,lead:style(lead),gaps,steps,cards,primary,heading:style(el.querySelector('h1')),low,overflow:el.scrollWidth-el.clientWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert(result.overflow<=4&&result.pageOverflow<=4,'Unexpected overflow '+JSON.stringify(result));
  assert.equal(result.lead.bg,'rgb(20, 56, 47)');assert(result.lead.pad>=18);
  assert(result.gaps.every(x=>x>=16),'Section gaps must remain visible '+JSON.stringify(result.gaps));
  assert.equal(result.heading.fill,theme==='dark'?'rgb(243, 244, 237)':'rgb(27, 42, 39)','Main heading not an accent colour');
  for(const s of [...result.steps,...result.cards]){assert.equal(s.bg,'rgba(0, 0, 0, 0)','No nested cards');assert.equal(s.shadow,'none');assert.equal(s.radius,'0px')}
  for(const b of result.primary){assert.equal(b.bg,theme==='light'&&!b.insideLead?'rgb(36, 95, 72)':'rgb(185, 235, 206)');assert.equal(b.fill,theme==='light'&&!b.insideLead?'rgb(255, 255, 255)':'rgb(20, 44, 35)');assert.equal(b.filter,'none');assert(b.rect.h>=44);}
  assert.deepEqual(result.low,[],'Invitation contrast failures');
  if(state==='empty'){
   assert.equal(result.steps.length,3);
   await root.getByRole('button',{name:'Past game nights'}).waitFor();
   if(role==='host'){await root.getByRole('button',{name:/Schedule a game/}).click();const d=page.getByRole('dialog',{name:'Schedule a game',exact:true});await d.waitFor();await page.getByRole('button',{name:'Close game scheduler',exact:true}).click();}
   else assert.equal(await root.getByRole('button',{name:/Schedule a game/}).count(),0);
  }
  if(state==='upcoming'){
   assert.equal(await root.locator('.pkr-invite-stats>button').count(),4);assert(await root.locator('.pkr-invite-person').count()>0);
   if(role==='host'){
    assert(await root.getByRole('button',{name:/WhatsApp invitation/}).isVisible());assert(await root.getByRole('button',{name:/WhatsApp update/}).isVisible());
    const follow=root.locator('details.pkr-invite-followup');await follow.locator('summary').click();assert(await follow.locator('.pkr-invite-followup-body').isVisible());
   }else assert.equal(await root.getByRole('button',{name:/WhatsApp invitation/}).count(),0);
  }
  const more=root.locator('details.pkr-invite-more');await more.locator('summary').click();
  assert(await more.getByRole('button',{name:/Notification preferences/}).isVisible());
  await more.locator('summary').click();
  assert.deepEqual(errors,[]);
  if(role==='host'&&width!==768)await root.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',animations:'disabled'});
  reports.push({label,pass:true});console.log('PASS '+label);
 }catch(e){reports.push({label,pass:false,error:e.message});console.log('FAIL '+label+' '+e.message.slice(0,1200))}
 finally{await context.close()}
}
}finally{await browser.close()}
fs.writeFileSync(process.env.PKR_REPORT||out+'/report.json',JSON.stringify(reports,null,2));const failures=reports.filter(r=>!r.pass);console.log('SUMMARY '+reports.length+' scenarios; '+failures.length+' failed');process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
