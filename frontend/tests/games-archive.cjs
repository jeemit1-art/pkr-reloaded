'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture,settled,liveGame,playersFor}=require('../scripts/launch-fixture.cjs');
const out='/tmp/pkr-games-archive';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});const reports=[];
try{
for(const role of (process.env.PKR_ROLES||'host,member').split(','))for(const theme of (process.env.PKR_THEMES||'dark,light').split(','))for(const width of (process.env.PKR_WIDTHS||'390,768,1440').split(',').map(Number)){
 const label=[role,theme,width].join(' '),fixture=createFixture();fixture.state.role=role;
 const history=settled.map((g,i)=>({...g,location:i===0?'Long venue name for an archived private club session':g.location,player_count:i===2?undefined:g.player_count}));
 const unfinished={...liveGame,scheduled_at:history.at(-1).scheduled_at-86400};
 const games=[...history,unfinished];
 const ctx=await browser.newContext({viewport:{width,height:width<600?850:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
 await ctx.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
 await ctx.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
 const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
 const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
 if(req.method()==='OPTIONS')return send({});
 if(url.pathname==='/events/'+room.id+'/games')return send(games);
 try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=games',{waitUntil:'domcontentloaded'});
  assert.equal(await page.getByTestId('games-history-workspace').count(),0,'History must not dominate Current');
  await page.getByRole('button',{name:'View game history',exact:true}).click();
  const historyTab=page.getByRole('navigation',{name:'Games sections'}).getByRole('button',{name:'History',exact:true});
  await historyTab.waitFor();assert.equal(await historyTab.getAttribute('aria-current'),'page');
  const root=page.getByTestId('games-history-workspace');await root.waitFor();
  const archive=root.getByRole('region',{name:'Historical games',exact:true});
  assert.equal(await root.getByRole('region',{name:'Club activity'}).count(),0,'Stats are secondary');
  await root.getByRole('button',{name:'Show attendance insights'}).click();
  const stats=root.locator('.pkr-ds-stat-strip>button strong');await stats.first().waitFor();
  assert.deepEqual(await stats.allTextContents(),['12','99','9.0','1']);
  assert((await root.innerText()).includes('Attendance is incomplete for 1 saved session'));
  const rows=archive.locator('.pkr-ds-history-row');assert.equal(await rows.count(),8);
  assert((await archive.innerText()).includes('1–8 of 13 sessions'));
  const filter=archive.getByRole('group',{name:'Historical session filter'});
  await filter.getByRole('button',{name:/Unfinished/}).click();assert.equal(await rows.count(),1);assert((await rows.first().innerText()).includes('Unfinished'));
  await filter.getByRole('button',{name:/Completed/}).click();assert.equal(await rows.count(),8);
  await archive.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await rows.count(),4);
  await archive.getByRole('button',{name:'Previous',exact:true}).click();assert.equal(await rows.count(),8);
  const search=archive.getByRole('searchbox',{name:'Search historical games'});
  await search.fill('Long venue name');assert.equal(await rows.count(),1);
  const records=rows.first().getByRole('button',{name:/View underlying records: Player records/});
  await records.click();const dialog=page.locator('dialog.pkr-record-dialog[open]');await dialog.waitFor();
  await dialog.locator('.pkr-record-row').first().waitFor();assert.equal(await dialog.locator('.pkr-record-row').count(),playersFor(history[0]).length);
  await dialog.getByRole('button',{name:'Close record details'}).click();
  await root.getByRole('button',{name:'View underlying records: Sessions with recorded attendance',exact:true}).first().click();
  await dialog.waitFor();await dialog.locator('.pkr-record-row').first().waitFor();assert.equal(await dialog.locator('.pkr-record-row').count(),11);
  await dialog.getByRole('button',{name:'Close record details'}).click();
  await search.fill('no matching venue');assert.equal(await rows.count(),0);
  await search.fill('');await filter.getByRole('button',{name:/All/}).click();
  await page.evaluate(()=>document.fonts.ready);await page.mouse.move(0,0);
  const layout=await root.evaluate(el=>{
   const r=el.getBoundingClientRect();const body=getComputedStyle(el);const style=e=>getComputedStyle(e);
   return {width:r.width,overflow:el.scrollWidth-el.clientWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth,ink:body.webkitTextFillColor,
    rows:[...el.querySelectorAll('.pkr-ds-history-row,.pkr-ds-stat-strip>button')].map(e=>({bg:style(e).backgroundColor,shadow:style(e).boxShadow,radius:style(e).borderRadius,overflow:e.scrollWidth-e.clientWidth}))};
  });
  assert(layout.overflow<=4&&layout.pageOverflow<=4,'Archive overflow '+JSON.stringify(layout));
  assert.equal(layout.ink,theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)','Archive must use restored production ink');
  for(const row of layout.rows){assert.equal(row.bg,'rgba(0, 0, 0, 0)');assert.equal(row.shadow,'none');assert.equal(row.radius,'0px');assert(row.overflow<=4,'History row clips');}
  assert.deepEqual(errors,[]);assert.equal(fixture.state.writes.length,0);
  if(role==='host'&&width!==768)await root.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',animations:'disabled'});
  reports.push({label,pass:true});console.log('PASS '+label);
 }catch(e){reports.push({label,pass:false,error:e.message});console.log('FAIL '+label+' '+e.message.slice(0,800))}
 finally{await ctx.close()}
}
}finally{await browser.close()}
const failures=reports.filter(r=>!r.pass);fs.writeFileSync(process.env.PKR_REPORT||out+'/report.json',JSON.stringify(reports,null,2));console.log('SUMMARY '+reports.length+' scenarios; '+failures.length+' failed');process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
