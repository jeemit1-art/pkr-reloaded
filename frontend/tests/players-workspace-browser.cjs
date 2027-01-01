'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,members,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/players-workspace';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true}),failures=[];
try{for(const role of ['host','cohost','member'])for(const theme of ['dark','light'])for(const width of [390,768,1440]){
 const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 await context.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme)},{storage:initialStorage,theme});
 const requests=[],blocked=[];
 await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin===BASE)return route.continue();if(u.origin!==API)return route.abort();
 const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});if(req.method()!=='GET'){blocked.push(u.pathname);return route.fulfill({status:403,headers,body:'Read-only fixture'});}
 requests.push(u.pathname);
 try{return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(fixture.resolve(u,req.method(),req.postData()))})}catch{return route.fulfill({status:404,headers,contentType:'application/json',body:'{}'})}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=members'+(role==='host'?'':'&view=requests'),{waitUntil:'domcontentloaded'});
  const root=page.locator('[data-workspace="players"]'),nav=root.getByRole('navigation',{name:'Members quick actions'}),roster=root.getByTestId('member-roster');
  await roster.waitFor();assert.equal(await root.getByRole('heading',{name:'Players',exact:true}).count(),1);
  const layout=await root.evaluate(e=>{const r=x=>x.getBoundingClientRect();const nav=e.querySelector('[aria-label="Members quick actions"]'),tools=e.querySelector('.v5-owned-directory-tools'),list=e.querySelector('.v5-owned-directory'),row=list.querySelector('.v5-person-row'),name=row.querySelector('.v5-person-copy strong');return {owned:e.getAttribute('data-pkr-v5-owned'),tabGap:r(tools).top-r(nav).bottom,rosterGap:r(list).top-r(tools).bottom,tracking:getComputedStyle(name).letterSpacing,font:getComputedStyle(name).fontFamily,rowHeight:r(row).height,searchHeight:r(tools.querySelector('.v5-directory-search')).height,overflow:e.scrollWidth>e.clientWidth+2,initial:name.textContent}});
  assert.equal(layout.owned,'players-workspace');assert.equal(await root.locator('.v5-owned-directory-tools,.v5-directory-search,.v5-directory-filters,.v5-owned-directory,.v5-person-row,.v5-person-id,.v5-person-avatar,.v5-person-more,.v5-person-extra').evaluateAll(es=>es.filter(e=>Array.from(e.classList).some(c=>c.includes('PlayersWorkspace_'))).length),0,'Canonical V5 directory must not inherit retired CSS module classes');assert(layout.tabGap>=20&&layout.tabGap<=30,'Reference tab to search gap '+JSON.stringify(layout));assert(layout.rosterGap>=20&&layout.rosterGap<=30,'Reference search to roster gap '+JSON.stringify(layout));assert.equal(layout.tracking,'normal');assert(layout.font.includes('system-ui'),'Reference font stack '+layout.font);assert(layout.searchHeight>=42&&layout.searchHeight<=44);assert(!layout.overflow,'Players workspace must fit viewport');
  assert.equal(await nav.getByRole('button').count(),role==='host'?3:1);
  const rows=roster.locator('[data-pkr-member-row]');assert.equal(await rows.count(),members.length);
  assert.equal(await rows.locator('[data-pkr-member-avatar]').count(),members.length);
  const search=root.getByRole('searchbox',{name:'Search members'});await search.fill('Jordan');assert.equal(await rows.count(),1);
  await search.fill('zz-nonexistent');assert.equal(await rows.count(),0);await root.getByRole('button',{name:'Clear player filters',exact:true}).click();assert.equal(await rows.count(),members.length);
  const filters=root.getByRole('group',{name:'Filter members by role'});await filters.getByRole('button',{name:'Admins',exact:true}).click();
  assert.equal(await rows.count(),role==='member'?1:2);await filters.getByRole('button',{name:'All',exact:true}).click();await search.fill('Jordan');assert.equal(await rows.count(),1);
  const person=rows.filter({hasText:'Jordan Lee'});const detailToggle=person.getByRole('button',{name:'Details for Jordan Lee',exact:true});const expandedBeforeReturn=await detailToggle.count()===1;if(expandedBeforeReturn)await detailToggle.click();await person.locator('[data-pkr-member-history]').click();const profile=page.locator('[data-workspace="player-profile"]');await profile.getByRole('heading',{name:'Jordan Lee',exact:true}).waitFor();await profile.getByRole('button',{name:'Game history',exact:true}).click();await profile.getByRole('heading',{name:'Individual game records'}).waitFor();assert(await profile.getByLabel('Find a saved game').isVisible());await profile.getByRole('button',{name:/Back to Players/}).click();await roster.waitFor();await page.waitForFunction(()=>document.querySelector('#pkr-member-search')?.value==='Jordan');assert.equal(await rows.count(),1,'Returning to a player directory restores the actual search and records');if(expandedBeforeReturn){const expanded=person.getByRole('button',{name:'Less details for Jordan Lee',exact:true});await expanded.waitFor();await expanded.click();}await root.getByRole('searchbox',{name:'Search members'}).fill('');
  if(role!=='member'){
   await person.getByRole('button',{name:/Details/}).click();const edit=person.getByRole('button',{name:'Edit player profile for Jordan Lee'});await edit.waitFor();await edit.click();await page.getByRole('button',{name:'Close player profile'}).click();
   if(role==='host'){await person.getByRole('button',{name:'Remove member',exact:true}).click();const confirmation=page.getByText('Remove Member?',{exact:true});await confirmation.waitFor();await page.getByRole('button',{name:'Cancel',exact:true}).click();await confirmation.waitFor({state:'hidden'});}
   await person.getByRole('button',{name:/Less/}).click();
  }else assert.equal(await person.getByRole('button',{name:'Edit player profile for Jordan Lee'}).count(),0);
  await page.evaluate(()=>{window.scrollTo(0,0);document.body.scrollTop=0});await page.screenshot({path:out+'/'+label+'-directory.png',fullPage:true,animations:'disabled'});
  if(role==='host'){
   await nav.getByRole('button',{name:'Invitations',exact:true}).click();const invite=root.getByTestId('member-invite');await invite.waitFor();assert(!await roster.isVisible());await invite.getByRole('button',{name:'New player invitation',exact:true}).click();
   const form=page.getByRole('dialog',{name:'New player invitation'});await form.waitFor();assert(await form.getByRole('button',{name:'Generate QR & WhatsApp invitation'}).isDisabled());await form.getByLabel('Player name',{exact:true}).fill('Synthetic Guest');await form.getByLabel('WhatsApp mobile number').fill('0491570156');assert(await form.getByRole('button',{name:'Generate QR & WhatsApp invitation'}).isEnabled());await page.screenshot({path:out+'/'+label+'-invite-form.png',fullPage:true,animations:'disabled'});await form.getByRole('button',{name:'Close invitation'}).click();await form.waitFor({state:'hidden'});
   assert(await root.getByRole('region',{name:'Private contacts'}).isVisible());await page.screenshot({path:out+'/'+label+'-invite.png',fullPage:true,animations:'disabled'});
   await nav.getByRole('button',{name:/Approvals/}).click();const pending=root.getByRole('region',{name:'Pending join requests'});await pending.waitFor();assert(await pending.getByText('Robin West',{exact:true}).isVisible());assert(await pending.getByRole('button',{name:'Approve',exact:true}).isVisible());assert(!await invite.isVisible());
   await page.screenshot({path:out+'/'+label+'-approvals.png',fullPage:true,animations:'disabled'});
   await nav.getByRole('button',{name:'Directory',exact:true}).click();await roster.waitFor();assert.equal(await rows.count(),members.length);
  }else{
   assert.equal(await root.getByTestId('member-invite').count(),0);assert.equal(await root.getByRole('region',{name:'Pending join requests'}).count(),0);
   assert(!requests.some(x=>/\/(phone-contacts|join-requests)$/.test(x)),'Private owner endpoints must not be called by other roles');
  }
  const geometry=await root.evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth,headings:[...el.querySelectorAll('h1')].filter(e=>e.getClientRects().length).length}));
  assert(geometry.overflow<=4&&geometry.pageOverflow<=4&&geometry.headings===1,JSON.stringify(geometry));assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.equal(fixture.state.writes.length,0);console.log('PASS '+label,JSON.stringify(geometry));
 }catch(e){failures.push(label+': '+(e.stack||e.message));await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{})}finally{await context.close()}
}}finally{await browser.close()}if(failures.length)throw Error(failures.join('\n'));console.log('PASS Players: 18 role/theme/viewport cases; actual directory, records, profiles, invitation form and approval access; no writes')})().catch(e=>{console.error(e);process.exitCode=1});
