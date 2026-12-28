'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const routes=[
 ['home','/dashboard?home=night',role=>role==='host'?'[data-testid="private-club-host-home"]':'[data-testid="private-club-player-home"]'],
 ['games','/events/'+room.id+'?tab=games','[data-workspace="games"] [data-pkr-workspace-heading]'],
 ['players','/events/'+room.id+'?tab=members','[data-testid="private-club-players"]'],
 ['results','/results?room='+room.id,'[data-testid="private-club-results"]'],
 ['payments','/payments?room='+room.id,'.pkr-no-payments-hero'],
 ['ledger','/payments?room='+room.id+'&paymentsView=ledger','.hub-reconciliation'],
 ['my-profile','/account#settings-my-profile','#settings-panel-my-profile'],
 ['profile','/account#settings-profile','#settings-panel-profile'],
 ['club-settings','/account#settings-club','#settings-panel-club'],
 ['privacy','/account#settings-privacy','#settings-panel-privacy'],
 ['appearance','/account#settings-appearance','#settings-panel-appearance'],
 ['notifications','/account#settings-notifications','#settings-panel-notifications'],
 ['devices','/account#settings-devices','#settings-panel-devices'],
 ['install','/install?group='+room.id,'.pkr-setup-modern'],
 ['game-detail','/games/launch-upcoming','.pkr-app.pkr-game-detail']
];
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
(async()=>{const browser=await chromium.launch({headless:true});const reports=[];const widths=(process.env.PKR_WIDTHS||'390,1440').split(',').map(Number);const roles=(process.env.PKR_ROLES||'host,member').split(',');const themes=(process.env.PKR_THEMES||'light').split(',');
try{for(const theme of themes)for(const role of roles)for(const width of widths){
 const context=await browser.newContext({viewport:{width,height:width<500?873:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
 const fixture=createFixture();fixture.state.role=role;
 await context.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
 await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});if(req.method()==='OPTIONS')return send({});if(url.pathname==='/notifications/preferences')return send({available:true,preferences:[{category:'game',enabled:true},{category:'payment',enabled:true}]});if(url.pathname==='/notifications/quiet-hours')return send({available:true,quiet:null});try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}});
 for(const [name,url,ready] of routes){if(role==='member'&&name==='ledger'||process.env.PKR_ROUTE&&!process.env.PKR_ROUTE.split(',').includes(name))continue;
  const page=await context.newPage();page.setDefaultTimeout(5000);const label=[theme,role,width,name].join(' ');
  try{await page.goto(BASE+url,{waitUntil:'domcontentloaded'});await page.locator(typeof ready==='function'?ready(role):ready).first().waitFor({state:'visible'});await page.evaluate(()=>document.fonts.ready);if(name==='payments'||name==='ledger'){await page.locator('.pkr-payment-hub[aria-busy="false"] .hub-metrics[aria-busy="false"]').waitFor();await page.getByRole('button',{name:'View ledger →',exact:true}).waitFor({state:'visible'});await page.waitForFunction(()=>{const b=document.querySelector('.hub-summary-title button');return b&&!b.disabled&&getComputedStyle(b).opacity==='1'});}await page.waitForTimeout(120);
   const result=await page.evaluate(audit);reports.push({label,...result});console.log(label+' '+result.total+' failures, '+result.issues.length+' patterns, overflow '+result.overflow);
    if(result.total)console.error('CONTRAST_DIAGNOSTICS '+JSON.stringify({label,issues:result.issues}));
   if(process.env.PKR_STATES==='1'){
    async function state(title,selector,after){
     const target=typeof selector==='string'?page.locator(selector).first():selector;
     if(!await target.count()||!await target.isVisible())return;
     try{await target.click({timeout:3000});await page.waitForTimeout(250);if(after)await after();
      const result=await page.evaluate(audit);reports.push({label:label+' '+title,...result});console.log(label+' '+title+' '+result.total+' failures, '+result.issues.length+' patterns, overflow '+result.overflow);
     }catch(e){reports.push({label:label+' '+title,error:e.message.slice(0,350)});console.log(label+' '+title+' ERROR '+e.message.slice(0,100))}
    }
    if(name==='results'){await state('record-dialog',page.getByRole('button',{name:'View underlying records: Completed games',exact:true}),()=>page.locator('dialog.pkr-record-dialog[open]').waitFor({timeout:3000}));}
    if(name==='ledger'){
     await state('player-balances',page.getByRole('button',{name:'Player balances',exact:true}));
     await state('payment-status',page.getByRole('button',{name:/Disputed payments/}));
     await state('expanded-reports',page.getByRole('button',{name:'Saved game integrity review',exact:true}));
    }
    if(name==='players'&&role==='host'){
     await state('invitation',page.getByRole('button',{name:'Invitations',exact:true}));
     await state('approvals',page.locator('nav[aria-label="Members quick actions"] button').filter({hasText:'Approvals'}).first());
    }
    if(name==='games'){
     await state('completed-games',page.getByRole('navigation',{name:'Games sections'}).getByRole('button',{name:'History',exact:true}));
    }
    if(name==='payments'){
     await state('payment-history',page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name:'History',exact:true}));
     await state('advanced-filters','.hub-date-filters>summary');
    }
    if(name==='notifications')await state('advanced-notifications','.pkr-settings-advanced>summary');
   }
   if(process.env.PKR_SCREENSHOTS==='1')await page.screenshot({path:'/tmp/pkr-light-audit-'+label.replaceAll(' ','-')+'.png',fullPage:false});
  }catch(e){reports.push({label,error:e.message.slice(0,350)});console.log(label+' ERROR '+e.message.slice(0,150));}finally{await page.close();}
 }await context.close();
}}finally{await browser.close();}
fs.writeFileSync(process.env.PKR_REPORT||'/tmp/pkr-light-audit.json',JSON.stringify(reports,null,2));
console.log('COMPLETE '+reports.length+' routes and states'); if(reports.some(r=>r.error||r.total>0||r.overflow>4))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});

