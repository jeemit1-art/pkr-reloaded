'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {paymentHistoryFixture,assertRecordedTimeline}=require('./payment-history-browser-fixture.cjs');
const evidenceDir='artifacts/payment-dialog-viewport';fs.mkdirSync(evidenceDir,{recursive:true});
const {chromium,webkit}=require('playwright');
const {BASE,API,room,user,settled,createFixture,initialStorage}=require('../scripts/launch-fixture.cjs');
async function checkPaymentDialog(page,evidenceName){
 const dialog=page.getByRole('dialog');await dialog.waitFor();const reason=dialog.getByLabel('Correction reason',{exact:true});if(await reason.count()){assert(await dialog.getByRole('button',{name:'Confirm update',exact:true}).isDisabled());await reason.fill('Reviewed fixture evidence');}
 const initial=page.viewportSize();
 try{
  for(const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:390,height:350}]){
   await page.setViewportSize(viewport);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const geometry=await dialog.locator('.hub-dialog-inner').evaluate(el=>{
    const r=el.getBoundingClientRect(),v=window.visualViewport,top=v?.offsetTop||0,left=v?.offsetLeft||0;
    return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,viewLeft:left,viewTop:top,viewRight:left+(v?.width||innerWidth),viewBottom:top+(v?.height||innerHeight),width:r.width,height:r.height};
   });
   assert(geometry.width>0&&geometry.height>0&&geometry.left>=geometry.viewLeft-2&&geometry.top>=geometry.viewTop-2&&geometry.right<=geometry.viewRight+2&&geometry.bottom<=geometry.viewBottom+2,'Payment confirmation outside visual viewport: '+JSON.stringify(geometry));
   for(const name of ['Confirm update','Cancel'])await dialog.getByRole('button',{name,exact:true}).click({trial:true});
   if(evidenceName){const path=evidenceDir+'/'+evidenceName+'-'+viewport.width+'x'+viewport.height+'.png';await page.screenshot({path});assert(fs.statSync(path).size>1000);console.log('PASS PAY02 visual viewport and reachable actions',evidenceName,viewport.width+'x'+viewport.height,JSON.stringify(geometry),path);}
  }
 }finally{await page.setViewportSize(initial)}
}
(async()=>{
 for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{for(const role of ['host','cohost','member']){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'}),fixture=createFixture();fixture.state.role=role;fixture.state.invitationsEnabled=true;
  const game=settled[0],other='launch-player-1',third='launch-player-2',writes=[];
  const timeline=paymentHistoryFixture({roomId:room.id,gameId:game.id,transferId:'paid',viewerId:user.id,viewerName:user.name,viewerRole:role,at:game.scheduled_at+60});
  const record=(id,from,to,status)=>({id,game_id:game.id,from,to,from_name:from===user.id?'Alex Morgan':'Jordan Lee',to_name:to===user.id?'Alex Morgan':'Jordan Lee',status,amount:2500,paid_at:status==='paid'?game.scheduled_at+3600:null});
  const transfers=[record('out',user.id,other,'owed'),record('in',other,user.id,'payer_claimed'),record('paid',other,user.id,'paid'),record('foreign',third,other,'owed')];
  const secondGame={...game,id:'batch3-second-saved',location:'Second saved session',results_token:'batch3-second-results',scheduled_at:game.scheduled_at-86400};
  const oldGame={...game,id:'batch3-historical-saved',location:'Historical session',results_token:'batch3-old-results',historical_import:true,payment_history:'unverified'};
  const secondTransfer={...record('second-out',user.id,other,'owed'),game_id:secondGame.id,amount:9000};
  let includeSecond=false,includeHistorical=false,auditTracking=false;
  const auditReads=[];
  await context.addInitScript(storage=>Object.entries(storage).forEach(([k,v])=>localStorage.setItem(k,v)),initialStorage);
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method(),p=url.pathname;
   if(url.origin===BASE)return route.continue();if(url.origin!==API)return route.abort();
   try{
    let value;
    const history=method==='GET'?timeline.resolve(url):null;
    if(history)return route.fulfill({status:history.status,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},body:JSON.stringify(history.body)});
    if(method==='GET'&&p==='/events/'+room.id+'/settlement-ledger')value={games:[game,...(includeSecond?[secondGame]:[]),...(includeHistorical?[oldGame]:[])],transfers:[...transfers,...(includeSecond?[secondTransfer]:[])]};
    else if(method==='GET'&&[game.id,secondGame.id].some(id=>p==='/games/'+id+'/settlement-control'))value={game_id:p.split('/')[2],enabled:true};
    else if(method==='GET'&&auditTracking&&p==='/events/'+room.id+'/games'&&url.searchParams.get('status')==='settled')value=[game,secondGame];
    else if(method==='GET'&&auditTracking&&p==='/games/'+game.id){auditReads.push(game.id);value=fixture.resolve(url,method,req.postData());}
    else if(method==='GET'&&auditTracking&&p==='/games/'+secondGame.id){
     auditReads.push(secondGame.id);const originalURL=new URL(url);originalURL.pathname='/games/'+game.id;const original=fixture.resolve(originalURL,method,req.postData());
     value={...original,...secondGame,players:original.players.map(player=>({...player,game_id:secondGame.id})),transfers:original.transfers.map(t=>({...t,id:'audit-second-'+t.id,game_id:secondGame.id}))};
    }
    else if(method==='GET'||method==='OPTIONS'||p==='/auth/device-session/start')value=fixture.resolve(url,method,req.postData());
    else {writes.push({method,p});throw Error('No writes allowed in navigation and cancel test');}
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},body:JSON.stringify(value)});
   }catch(e){return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:e.message})});}
  });
  const errors=[];let page=await context.newPage();const monitor=()=>{page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(17000)};monitor();
  await page.goto(BASE+'/payments?room='+room.id,{waitUntil:'domcontentloaded'});await page.locator('.hub-records').waitFor();
  const row=id=>page.locator('[data-payment-record="'+game.id+':'+id+'"]');
  const section=name=>page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name,exact:true});
  await row('out').waitFor();assert.equal(await row('foreign').count(),0);
   const tabGeometry=await page.locator('.hub-tabs').evaluate(nav=>{
    const b=nav.getBoundingClientRect(),head=document.querySelector('.pkr-primary-mobile-utility').getBoundingClientRect(),footer=document.querySelector('.pkr-primary-bottom-nav').getBoundingClientRect();
    return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,header:head.bottom,footer:footer.top,width:innerWidth,buttons:[...nav.querySelectorAll('button')].map(el=>{const x=el.getBoundingClientRect();return {inside:x.left>=b.left-1&&x.right<=b.right+1,hit:el.contains(document.elementFromPoint(x.left+x.width/2,x.top+x.height/2)),height:x.height}})};
   });
   assert(tabGeometry.top>=tabGeometry.header-1&&tabGeometry.bottom<=tabGeometry.footer+1&&tabGeometry.buttons.every(b=>b.inside&&b.hit&&b.height>=44),'Mobile tabs must be reachable before scrolling: '+JSON.stringify(tabGeometry));
  await row('out').getByRole('button',{name:'Mark as sent',exact:true}).click();await checkPaymentDialog(page);await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(writes.length,0);
  await page.getByRole('button',{name:'View underlying records: Awaiting confirmation',exact:true}).click();await row('in').waitFor();assert.equal(await row('out').count(),0);
  await row('in').getByRole('button',{name:'Confirm received',exact:true}).waitFor();
  await section('History').click();await row('paid').waitFor();assert.equal(await row('foreign').count(),0);
  await assertRecordedTimeline(row('paid'),timeline,evidenceDir+'/'+engine.name()+'-'+role+'-payment-history.png');assert.deepEqual(writes,[]);
  await page.getByRole('button',{name:'View ledger →',exact:true}).click();await row('out').waitFor();assert.equal(await row('foreign').count(),0);
   // Actual payment -> saved game -> authorised return preserves the filtered ledger.
   const paymentOrigin=new URL(page.url());
   await row('out').getByRole('button',{name:/View game/}).click();
   await page.waitForURL(u=>u.pathname==='/games/'+game.id&&u.searchParams.get('from')==='payments');
   const backToPayments=page.getByRole('button',{name:'Back to Payments',exact:true});
   await backToPayments.waitFor();await backToPayments.click();await row('out').waitFor();
   assert.equal(new URL(page.url()).searchParams.get('paymentSection'),paymentOrigin.searchParams.get('paymentSection'));
   assert.equal(await row('foreign').count(),0);
   const exact='/payments?room='+encodeURIComponent(room.id)+'&paymentGame='+encodeURIComponent(game.id)+'&paymentsScope=mine&paymentSection=history&paymentStatus=all&paymentTransfer=';
   await page.goto(new URL(exact+'out',paymentOrigin).href,{waitUntil:'domcontentloaded'});await row('out').waitFor();
   assert.equal(await row('foreign').count(),0);
   await page.goto(new URL(exact+'foreign',paymentOrigin).href,{waitUntil:'domcontentloaded'});await page.getByText('Selected transfer is not available in your authorised records.').waitFor();
   assert.equal(await row('foreign').count(),0);assert.equal(await row('out').count(),0);
   await page.goto(new URL('/payments?room='+encodeURIComponent(room.id)+'&paymentTransfer=out',paymentOrigin).href,{waitUntil:'domcontentloaded'});
   await page.getByRole('region',{name:'Transfer payment filter'}).waitFor();await page.locator('.hub-records').waitFor();
   assert.equal(await page.locator('[data-payment-record]').count(),0);
   assert.equal(await page.getByRole('region',{name:'Payment summary'}).locator('.hub-summary-title strong').innerText(),'—');
   await page.getByRole('button',{name:'Clear transfer filter',exact:true}).click();await row('out').waitFor();
   await page.goto(new URL('/payments?room='+encodeURIComponent(room.id)+'&paymentGame=unavailable-game',paymentOrigin).href,{waitUntil:'domcontentloaded'});
   await page.getByText('Selected game is not available in your authorised records.').waitFor();
   assert.equal(await page.locator('[data-payment-record]').count(),0);
   assert.equal(await page.getByRole('region',{name:'Payment summary'}).locator('.hub-summary-title strong').innerText(),'—');
   await page.goto(paymentOrigin.href,{waitUntil:'domcontentloaded'});await row('out').waitFor();
  if(role!=='member'){
   await page.getByRole('button',{name:'Club payments',exact:true}).click();await row('foreign').waitFor();await section('History').click();await page.locator('.hub-filters').getByLabel('Status',{exact:true}).selectOption('all');await row('foreign').waitFor();await row('foreign').getByRole('button',{name:'Record paid',exact:true}).click();await checkPaymentDialog(page,engine.name()+'-'+role+'-history-record-paid');await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(writes.length,0);await row('foreign').getByRole('button',{name:'Record paid',exact:true}).click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(writes.length,0);console.log('PASS PAY02 History Record paid cancel and close without mutation',engine.name(),role);await section('Reconciliation').click();await page.locator('.hub-reconciliation').waitFor();
   await row('foreign').waitFor();
   // Select an exact status via native history on both supported runtime
   // implementations. The visible ledger must update without a reload.
   const status=page.locator('.hub-filters').getByLabel('Status',{exact:true});
   const ids=async expected=>{
    await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('.hub-records [data-payment-record]')].map(el=>el.getAttribute('data-payment-record')).sort())===JSON.stringify(expected),expected.slice().sort());
   };
   await status.selectOption('paid');await page.waitForURL(url=>url.searchParams.get('paymentStatus')==='paid');
   await ids([game.id+':paid']);assert.equal(await status.inputValue(),'paid');
   await status.selectOption('owed');await page.waitForURL(url=>url.searchParams.get('paymentStatus')==='owed');
   await ids([game.id+':out',game.id+':foreign']);assert.equal(await status.inputValue(),'owed');
   await page.reload({waitUntil:'domcontentloaded'});await page.locator('.hub-records').waitFor();
   await ids([game.id+':out',game.id+':foreign']);assert.equal(await status.inputValue(),'owed');
   await row('foreign').locator('input[type=checkbox]').check();
   assert.equal(await page.getByTestId('payment-selection-count').innerText(),'1 selected');
   assert(await page.locator('.hub-select-visible input').evaluate(el=>el.indeterminate),'Partial selection must be mixed');
   await page.locator('.hub-select-visible input').check();assert.equal(await page.getByTestId('payment-selection-count').innerText(),'2 selected');
   await status.selectOption('paid');await ids([game.id+':paid']);
   assert.equal(await page.getByTestId('payment-selection-count').innerText(),'0 selected');
   assert(await page.getByRole('button',{name:'Record selected paid',exact:true}).isDisabled());
   await status.selectOption('owed');await ids([game.id+':out',game.id+':foreign']);
   assert.equal(await page.getByTestId('payment-selection-count').innerText(),'0 selected');
   await row('foreign').locator('input[type=checkbox]').check();
   await page.getByRole('button',{name:'Record selected paid',exact:true}).click();
   const bulkDialog=page.getByRole('dialog');await bulkDialog.waitFor();
   assert((await bulkDialog.innerText()).includes('1 original record will change'));
   assert.equal(await bulkDialog.locator('li').count(),1);
   await checkPaymentDialog(page,engine.name()+'-'+role+'-bulk-reviewed');
   await bulkDialog.getByRole('button',{name:'Cancel',exact:true}).click();await bulkDialog.waitFor({state:'hidden'});
   await page.getByRole('button',{name:'My payments',exact:true}).click();await page.getByRole('button',{name:'My payments',exact:true,pressed:true}).waitFor();await row('foreign').waitFor({state:'detached'});await row('out').waitFor();
   assert.equal(await page.locator('.hub-bulk').count(),0);assert.equal(await row('foreign').count(),0);
   assert.equal(await row('out').locator('.hub-record-amount').getAttribute('data-payment-tone'),'loss');
  }else{
   assert.equal(await page.getByRole('button',{name:'Club payments',exact:true}).count(),0);
   await page.goto(BASE+'/payments?room='+room.id+'&paymentSection=reconciliation&paymentsScope=club');await page.locator('.hub-records').waitFor();assert.equal(await page.locator('.hub-reconciliation').count(),0);assert.equal(await row('foreign').count(),0);
  }
  // Production regression: preserve all-club totals and original obligations
  // while a saved-game destination remains precisely scoped. No fixture writes.
  includeSecond=true;
  // Repeated WebKit orientation changes previously exhausted navigation time.
  // Keep the same isolated role, storage, network fixture, writes and error log,
  // but use a fresh page for the independent saved-record journey.
  await page.close();page=await context.newPage();monitor();
  const selectedURL=new URL('/payments?room='+encodeURIComponent(room.id)+'&paymentsScope=mine&paymentSection=history&paymentStatus=all&paymentGame='+encodeURIComponent(game.id),paymentOrigin);
  const metricAmount=label=>page.getByRole('button',{name:'View underlying records: '+label,exact:true}).locator('strong');
  const cents=value=>{assert.match(value,/^\$(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?$/,'Expected a valid saved AUD display: '+value);return Math.round(Number(value.replace(/[$,]/g,''))*100)};
  const metricCents=async label=>cents(await metricAmount(label).innerText());
  const otherRow=page.locator('[data-payment-record="'+secondGame.id+':second-out"]');
  await page.goto(role==='member'?BASE+'/games/'+encodeURIComponent(game.id)+'/share?type=payments':selectedURL.href,{waitUntil:'domcontentloaded'});await page.waitForURL(u=>u.pathname==='/payments'&&u.searchParams.get('paymentGame')===game.id&&u.searchParams.get('paymentsScope')==='mine');await row('out').waitFor();
  assert.equal(await metricCents('To pay'),2500);
  assert.equal(await metricCents('Awaiting confirmation'),2500);
  assert.equal(await otherRow.count(),0);assert.equal(await row('foreign').count(),0);
  await page.getByRole('button',{name:'Show all club games',exact:true}).click();await otherRow.waitFor();
  assert.equal(await metricCents('To pay'),11500);
  if(role!=='member'){
   const managerURL=new URL(selectedURL);managerURL.searchParams.set('paymentsScope','club');managerURL.searchParams.set('paymentSection','reconciliation');
   await page.goto(BASE+'/games/'+encodeURIComponent(game.id)+'/share?type=settlements',{waitUntil:'domcontentloaded'});await page.waitForURL(u=>u.pathname===managerURL.pathname&&u.searchParams.get('paymentGame')===game.id&&u.searchParams.get('paymentsScope')==='club'&&u.searchParams.get('paymentSection')==='reconciliation');await row('foreign').waitFor();
   assert.equal(await metricCents('Awaiting payment'),5000);assert.equal(await otherRow.count(),0);
   await page.getByRole('button',{name:'Player balances',exact:true}).click();
   assert(await page.locator('.hub-person-row').count()>0);
   const participantAmounts=await page.locator('.hub-person-row').evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll('span')].map(s=>s.textContent)));
   const bucket=prefix=>participantAmounts.map(fields=>fields.find(v=>v.startsWith(prefix))).map(v=>cents(v.slice(prefix.length))).sort((a,b)=>a-b);
   assert.deepEqual(bucket('To pay '),[0,2500,2500],'Selected game preserves original payer obligations');
   assert.deepEqual(bucket('To receive '),[0,0,5000],'Selected game preserves original recipient obligations');
   const reviewButton=page.getByRole('button',{name:'Saved game integrity review',exact:true}),audit=page.getByTestId('pkr-finance-integrity');
   assert.equal(await audit.count(),0,'Original audit must not be mounted until requested');
   if(role==='host'){
    auditTracking=true;await reviewButton.click();await audit.waitFor();
    await audit.getByText('1 / 1',{exact:true}).waitFor();
    assert.deepEqual([...new Set(auditReads)],[game.id],'Selected game reads must stay within the original club and game');
    await reviewButton.click();await audit.waitFor({state:'detached'});
    auditReads.length=0;
    await page.getByRole('button',{name:'Show all club games',exact:true}).click();await otherRow.waitFor();
    await reviewButton.click();await audit.getByText('2 / 2',{exact:true}).waitFor();
    assert.deepEqual([...new Set(auditReads)].sort(),[game.id,secondGame.id].sort(),'Original all-club review remains available');
    await reviewButton.click();await audit.waitFor({state:'detached'});auditTracking=false;
   }else assert.equal(await reviewButton.count(),0,'Host-only integrity review must not be exposed to a co-host');
  }
  includeHistorical=true;
  await page.goto(selectedURL.href,{waitUntil:'domcontentloaded'});await row('out').waitFor();
  assert.equal(await metricCents('To pay'),2500);
  assert.equal(await page.getByText('Some historical or game records need review.',{exact:true}).count(),0,'Unrelated imported history cannot withhold selected verified game totals');
  const historicalURL=new URL(selectedURL);historicalURL.searchParams.set('paymentGame',oldGame.id);
  await page.goto(historicalURL.href,{waitUntil:'domcontentloaded'});await page.getByText('Some historical or game records need review.',{exact:true}).waitFor();
  assert.equal(await metricAmount('To pay').innerText(),'—');assert.equal(await page.locator('[data-payment-record]').count(),0);
  await page.getByRole('button',{name:'Show all club games',exact:true}).click();await otherRow.waitFor();
  assert.equal(await metricAmount('To pay').innerText(),'—','All-club incomplete history still withholds totals');
  assert.equal(await page.locator('.pkr-vnext-insights').count(),0);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  await context.close();console.log('PASS unified payment navigation, visual viewport and cancellation: '+engine.name()+' '+role);
 }}finally{await browser.close();}}
})().catch(e=>{console.error(e);process.exitCode=1});
