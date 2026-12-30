const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');fs.mkdirSync('artifacts',{recursive:true});
const origin='http://127.0.0.1:3000',api='http://127.0.0.1:8787';
(async()=>{const browser=await chromium.launch();try{
 for(const [role,width] of [['host',390],['member',1440]]){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const user={id:'fixture-user',name:'Fixture Player',email:'fixture@example.invalid',is_active:true,plan:'lifetime',avatar_url:null};
  const active={id:'active-club',name:'Active Fixture Club',host_id:role==='host'?user.id:'other-host',role,status:'active',member_count:1};
  const old={id:'old-club',name:'Archived Fixture Club',host_id:active.host_id,role,status:'ended',member_count:1};
  const clubs=[active,old],members=[{id:user.id,name:user.name,role}],writes=[];
  let blocked=true;const now=Math.floor(Date.now()/1000),saved={id:'saved-game',event_id:old.id,scheduled_at:now-86400,location:'Fixture historic session',status:'settled',player_count:1,seats:8,results_token:null};
  await ctx.addInitScript(()=>localStorage.setItem('pkr_token','fixture-only'));
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),method=req.method(),path=u.pathname;
   if(u.origin===origin)return route.continue();if(u.origin!==api)return route.abort();
   const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,POST','access-control-allow-headers':'authorization,content-type'};
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   const reply=(data,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(data)});
   const r=clubs.find(c=>path.startsWith('/events/'+c.id));const games=r?.id===old.id?[saved]:[];
   if(method==='GET'){
    if(path==='/auth/me')return reply(user);if(path==='/events')return reply(clubs);
    if(path==='/games/'+saved.id)return reply({...saved,players:[{game_id:saved.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:10000,cashout:10000,net:0}],transfers:[],rsvps:[]});
    if(r&&path==='/events/'+r.id)return reply({...r,members});
    if(r&&path.endsWith('/archive-status'))return role==='host'?reply({club_id:r.id,status:r.status,unfinished_games:r.id===active.id&&blocked?1:0,unresolved_transfers:r.id===active.id&&blocked?1:0}):reply({error:'Host only'},403);
    if(r&&(path.endsWith('/games')||path.endsWith('/history')))return reply(games);
    if(r&&path.endsWith('/leaderboard'))return reply([]);
    if(r&&path.endsWith('/dashboard-layout'))return reply({event_id:r.id,layout:'command'});
    if(r&&path.endsWith('/join-requests'))return reply({requests:[]});
    if(r&&path.endsWith('/profiles'))return reply({profiles:[]});
    return reply({error:'Unknown read'},404)
   }
   if(method==='POST'&&r&&role==='host'&&(path.endsWith('/end')||path.endsWith('/reopen'))){
    if(path.endsWith('/end')&&blocked)return reply({error:'Outstanding records'},409);
    writes.push(path);r.status=path.endsWith('/end')?'ended':'active';return reply({ok:true,status:r.status})
   }
   writes.push('unexpected:'+path);return reply({error:'Unexpected write'},403)
  });
  const page=await ctx.newPage();try{
   await page.goto(origin);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
   const switcher=page.locator(width<=820?'.mobile-club':'.sidebar .club');
   await switcher.click();const dialog=page.getByRole('dialog',{name:'Select club'});assert.equal(await dialog.getByRole('button',{name:'Select club Archived Fixture Club'}).count(),0);
   await dialog.getByRole('button',{name:'Archived clubs',exact:true}).click();
   const management=page.getByRole('region',{name:'Club management'});await management.waitFor();
   await management.getByText(old.name,{exact:true}).waitFor();
   await management.getByRole('button',{name:'View saved records'}).click();
   await management.getByText('Saved archive records',{exact:true}).waitFor();
   await management.getByRole('button',{name:/Fixture historic session/}).click();await management.getByText('Recorded net result',{exact:true}).waitFor();
   assert.deepEqual(writes,[]);
   if(role==='host'){
    await management.getByText('Finish or cancel saved unfinished games and review all outstanding or unverified transfers first.',{exact:true}).waitFor();
    assert.equal(await management.getByRole('button',{name:'Archive club',exact:true}).isDisabled(),true);
    blocked=false;await management.getByRole('button',{name:'Refresh club management'}).click();
    const archive=management.getByRole('button',{name:'Archive club',exact:true});await archive.click();
    const confirm=management.getByRole('button',{name:'Confirm archive',exact:true});assert(await confirm.isDisabled());
    await management.getByRole('checkbox',{name:'Confirm club status change'}).check();
    const savedChange=action=>page.waitForResponse(res=>new URL(res.url()).origin===api&&new URL(res.url()).pathname==='/events/'+active.id+'/'+action&&res.request().method()==='POST');
    const [archivedResponse]=await Promise.all([savedChange('end'),confirm.click()]);
    assert.equal(archivedResponse.status(),200);assert.deepEqual(await archivedResponse.json(),{ok:true,status:'ended'});
    assert.equal(active.status,'ended');assert.deepEqual(writes,['/events/active-club/end']);
    // Playwright evaluates has locators relative to each candidate row.
    // Do not include the outer Club management region in the inner locator.
    const row=management.locator('.row').filter({has:page.getByText(active.name,{exact:true})}).filter({has:page.getByRole('button',{name:'Reopen club',exact:true})});
    await row.getByRole('button',{name:'Reopen club',exact:true}).waitFor();
    await management.getByRole('heading',{name:'Archive '+active.name,exact:true}).waitFor({state:'hidden'});
    await switcher.click();await dialog.waitFor();
    assert.equal(await dialog.getByRole('button',{name:'Select club '+active.name,exact:true}).count(),0);
    await dialog.getByRole('button',{name:'Archived clubs',exact:true}).click();
    await row.getByRole('button',{name:'Reopen club',exact:true}).click();
    const reopen=management.getByRole('button',{name:'Confirm reopen'});assert(await reopen.isDisabled());await management.getByRole('checkbox',{name:'Confirm club status change'}).check();
    const [reopenedResponse]=await Promise.all([savedChange('reopen'),reopen.click()]);
    assert.equal(reopenedResponse.status(),200);assert.deepEqual(await reopenedResponse.json(),{ok:true,status:'active'});
    await management.getByRole('heading',{name:'Archive '+active.name,exact:true}).waitFor();assert.equal(active.status,'active');assert.deepEqual(writes,['/events/active-club/end','/events/active-club/reopen']);
    await row.waitFor({state:'hidden'});
    await switcher.click();await dialog.getByRole('button',{name:'Select club '+active.name,exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
   }else{assert.equal(await management.getByRole('button',{name:'Archive club',exact:true}).count(),0);assert.equal(await management.getByRole('button',{name:'Reopen club',exact:true}).count(),0);assert.deepEqual(writes,[])}
   console.log('PASS archived history, host-only closure checks and reopen',role,width)
  }catch(e){console.error('Archive fixture diagnostic',JSON.stringify({role,width,status:active.status,writes}));console.error(await page.locator('body').innerText().catch(()=>''));await page.screenshot({path:'artifacts/archive-failure-'+role+'-'+width+'.png',fullPage:true}).catch(()=>{});throw e}finally{await ctx.close()}
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
