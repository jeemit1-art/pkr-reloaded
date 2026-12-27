'use strict';
// Real browser regression for the unboxed Results standings list.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='/tmp/pkr-clean-standings';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});const reports=[];
try{
for(const role of (process.env.PKR_ROLES||'host,member').split(','))for(const theme of (process.env.PKR_THEMES||'dark,light').split(','))for(const layout of (process.env.PKR_LAYOUTS||'command,live').split(','))for(const width of (process.env.PKR_WIDTHS||'320,390,768,1440').split(',').map(Number)){
 const label=[role,theme,layout,width].join(' ');const fixture=createFixture();fixture.state.role=role;fixture.state.layout=layout;
 const original=fixture.resolve(API+'/events/'+room.id+'/leaderboard');
 // Stress long names and realistic multi-digit results without real user data.
 const standings=original.map((p,i)=>({...p,display_name:i===0?'Christopher Montgomery-Williams':i===1?'Alexandra Taylor':p.display_name,total_net:i===0?508500:i===1?491500:i===2?349000:-23500-i*18000}));
 const ctx=await browser.newContext({viewport:{width,height:width<600?850:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
 await ctx.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();
  if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
  const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  if(req.method()==='OPTIONS')return send({});
  if(url.pathname==='/events/'+room.id+'/leaderboard')return send(standings);
  try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(BASE+'/results?view=standings&room='+room.id,{waitUntil:'domcontentloaded'});
  const list=page.getByRole('region',{name:'Club leaderboard',exact:true});
  await list.waitFor({state:'visible'});
  await list.locator('[data-pkr-results-player]').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await page.mouse.move(0,0);
  const data=await list.evaluate(el=>{
   const rect=e=>{const r=e.getBoundingClientRect();return {x:r.left,y:r.top,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};
   const clean=e=>{const s=getComputedStyle(e);return {bg:s.backgroundColor,img:s.backgroundImage,border:s.borderTopWidth,leftBorder:s.borderLeftWidth,rightBorder:s.borderRightWidth,bottomBorder:s.borderBottomWidth,shadow:s.boxShadow,radius:s.borderRadius};};
   const rgb=e=>getComputedStyle(e).webkitTextFillColor;
   const sections=[...el.querySelectorAll('[aria-label="Ranked player ledger"]')].filter(e=>rect(e).w>0&&rect(e).h>0).map(e=>({name:e.className,...clean(e),rect:rect(e)}));
   const rows=[...el.querySelectorAll('[data-pkr-results-player]')].filter(e=>rect(e).w>0&&rect(e).h>0).map(e=>{
    const rank=e.querySelector('[data-pkr-results-rank]'),person=e.querySelector('[data-pkr-results-name]'),avatar=e.querySelector('[data-avatar-source]'),name=person.querySelector('strong'),meta=person.querySelector('small'),net=e.querySelector('[data-pkr-results-amount] strong');
    return {text:name.textContent,rect:rect(e),rank:rect(rank),person:rect(person),avatar:rect(avatar),name:rect(name),meta:rect(meta),net:rect(net),colour:rgb(name),metaColour:rgb(meta),netColour:rgb(net),negative:net.dataset.tone==='loss',font:parseFloat(getComputedStyle(name).fontSize),...clean(e),bare:e.matches('button[data-pkr-results-player]')};
   });
   return {sections,rows,referenceWidth:el.querySelector('.v5-owned-leaders')?.clientWidth||el.clientWidth,overflow:document.documentElement.scrollWidth-innerWidth,bodyOverflow:document.body.scrollWidth-innerWidth};
  });
  assert(data.overflow<=4&&data.bodyOverflow<=4,'Page overflow '+JSON.stringify([data.overflow,data.bodyOverflow]));
  const ink=theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)',muted=theme==='dark'?'rgb(165, 178, 199)':'rgb(70, 91, 119)';
  for(const s of data.sections){assert.equal(s.bg,'rgba(0, 0, 0, 0)','No outer card');assert.equal(s.img,'none');assert.equal(s.border,'1px','One top list separator');assert.equal(s.leftBorder,'0px','No outer left border');assert.equal(s.rightBorder,'0px','No outer right border');assert.equal(s.bottomBorder,'0px','No outer bottom border');assert.equal(s.shadow,'none');assert.equal(s.radius,'0px');}
  assert(data.rows.length>=9);
  const lum=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(n=>{const c=Number(n)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((n,c,i)=>n+c*[.2126,.7152,.0722][i],0);
  const bg=theme==='dark'?'rgb(11, 13, 20)':'rgb(245, 243, 236)';const contrast=fg=>{const a=lum(fg),b=lum(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  for(const r of data.rows){
   const fail=msg=>msg+' '+JSON.stringify(r);
   assert(r.bare,fail('Flat row must keep record click'));
   assert.equal(r.bg,'rgba(0, 0, 0, 0)',fail('No nested box'));
   assert.equal(r.img,'none');assert.equal(r.shadow,'none');assert.equal(r.radius,'0px');assert.equal(r.border,'0px');assert.equal(r.leftBorder,'0px');assert.equal(r.rightBorder,'0px');assert.equal(r.bottomBorder,'1px','One row separator');
   assert(r.rank.right<=r.avatar.x+1,fail('Rank overlaps avatar'));
   assert(r.avatar.right<=r.name.x+1,fail('Avatar overlaps name'));
   assert(r.name.right<=r.net.x+1,fail('Name overlaps amount'));
   assert(r.meta.right<=r.net.x+1,fail('Statistics overlap amount'));
   assert(r.net.right<=r.rect.right+1&&r.name.w>=24,fail('Player or amount clipped'));
   assert(r.net.y>=r.rect.y-1&&r.net.bottom<=r.rect.bottom+1,fail('Amount not contained'));
   assert(Math.abs((r.rank.y+r.rank.h/2)-(r.net.y+r.net.h/2))<r.rect.h/3,fail('Rank and net not aligned'));
   assert.equal(r.colour,ink,fail('Name colour'));assert.equal(r.metaColour,muted,fail('Metadata colour'));
   assert.equal(r.netColour,theme==='dark'?(r.negative?'rgb(255, 131, 125)':'rgb(71, 214, 161)'):(r.negative?'rgb(185, 39, 64)':'rgb(9, 118, 71)'),fail('Financial sign colour'));
   assert([r.colour,r.metaColour,r.netColour].every(c=>contrast(c)>=4.5),fail('Reference ledger text must retain 4.5:1 contrast'));
   assert.equal(r.font,data.referenceWidth<=610?13:14,fail('Approved V5 container-based name typography'));
  }
  // Preserve the underlying record interaction for both layouts.
  const first=list.locator('[data-pkr-results-player]').first();
  await first.click();const profile=page.locator('[data-workspace="player-profile"]');
  await profile.getByRole('heading',{level:1}).waitFor();
  assert(new URL(page.url()).pathname.endsWith('/'+encodeURIComponent(standings[0].user_id)),'The ranked row must open its exact saved player identity');
  await profile.getByRole('button',{name:'Game history',exact:true}).click();
  await profile.getByRole('button',{name:/View underlying records: .*original game history/}).click();
  const dialog=page.locator('dialog.pkr-record-dialog[open]');await dialog.waitFor();assert(await dialog.locator('h2').isVisible());
  await dialog.getByRole('button',{name:'Close record details'}).click();await dialog.waitFor({state:'hidden'});
  await page.goto(BASE+'/results?view=standings&room='+room.id,{waitUntil:'domcontentloaded'});await list.waitFor();
  const search=list.getByRole('searchbox',{name:'Search results by player'});await search.fill('Christopher Montgomery');
  const rows=list.locator('[data-pkr-results-player]');
  await rows.first().waitFor();assert.equal(await rows.count(),1,'Search must still work');
  await search.fill('');
  assert.deepEqual(errors,[],'Client runtime errors');
  if(role==='host'&&(width===390||width===1440)){
   await list.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
   await list.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',animations:'disabled'});
  }
  reports.push({label,pass:true,rows:data.rows.length});console.log('PASS '+label+' '+data.rows.length+' aligned rows');
 }catch(e){reports.push({label,pass:false,error:e.message});console.log('FAIL '+label+' '+(e.stack||e.message).slice(0,2000));await page.screenshot({path:out+'/'+label.replaceAll(' ','-')+'-failed.png',fullPage:true}).catch(()=>{})}
 finally{await ctx.close();}
}
}finally{await browser.close()}
fs.writeFileSync(process.env.PKR_REPORT||out+'/report.json',JSON.stringify(reports,null,2));const failures=reports.filter(x=>!x.pass);console.log('SUMMARY '+reports.length+' scenarios; '+failures.length+' failed');process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
