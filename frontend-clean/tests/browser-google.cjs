const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',api='http://127.0.0.1:8787',out='artifacts',intentKey='pkr-clean-google-intent-v1',code='550e8400-e29b-41d4-a716-446655440000',token='fixture-google-session',invite='/invitations/accept/'+'a'.repeat(64),guest='/invited-games/fixture-guest-game';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch();try{
 for(const mode of ['dashboard','invite','guest','unsolicited','mismatched','denied','expired','existing','duplicate','invalid-account','unsafe-return','midflight-account']){
  const context=await browser.newContext({viewport:{width:mode==='dashboard'?390:1440,height:900},serviceWorkers:'block'});try{
   const page=await context.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
   const user={id:'original-google-player',name:'Original Google Player',email:'original@example.invalid',avatar_url:null,plan:'lifetime',is_active:true};
   let consumed=false,callback='/dashboard';
   const expectedTarget=mode==='invite'?invite:mode==='guest'?guest:'/';
   await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method(),path=u.pathname;
    if(u.origin===origin)return route.continue();
    if(u.origin!==api)return route.abort();
    const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':'authorization,content-type','cache-control':'no-store'};
    const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
    if(method==='OPTIONS')return route.fulfill({status:204,headers});
    if(path==='/auth/google'&&method==='GET'){
     requests.push('begin');assert.equal(u.searchParams.get('returnTo'),mode==='invite'?invite:null);assert(!u.searchParams.has('redirect_uri'));
     callback=mode==='invite'?invite:'/dashboard';
     if(mode==='mismatched')callback=invite;
     if(mode==='denied')return route.fulfill({status:302,headers:{location:origin+'/?error=oauth_denied&reason=private-provider-detail'}});
     if(mode==='midflight-account')return route.fulfill({status:302,headers:{location:origin+callback+'?code='+code}});
     return route.fulfill({status:302,headers:{location:origin+callback+'?code='+code+(mode==='duplicate'?'&code='+code:'')}});
    }
    if(path==='/auth/token'&&method==='GET'){
     requests.push('exchange');assert.equal(u.searchParams.get('code'),code);assert(!req.headers().authorization);assert(!req.headers().referer);
     if(consumed)return reply({error:'Invalid or expired code'},404);consumed=true;
     if(mode==='midflight-account')await page.evaluate(()=>localStorage.setItem('pkr_token','other-existing-account'));
     return reply({token});
    }
    if(path==='/auth/me'&&method==='GET'){
     requests.push('identity');
     if(req.headers().authorization==='Bearer '+token)return mode==='invalid-account'?reply({...user,email:''}):reply(user);
     return reply({error:'Sign in required'},401);
    }
    return reply({error:'Unexpected read'},404);
   });
   if(['unsolicited','expired','existing'].includes(mode)){
    await page.goto(origin+'/install');
    if(mode!=='unsolicited')await page.evaluate(({intentKey,origin,api,mode})=>{sessionStorage.setItem(intentKey,JSON.stringify({started:Date.now()-(mode==='expired'?660000:0),origin,apiOrigin:api,callbackPath:'/dashboard',target:'/'}));if(mode==='existing')localStorage.setItem('pkr_token','original-saved-account')},{intentKey,origin,api,mode});
    await page.goto(origin+'/dashboard?code='+code);
   }else{
    const target=mode==='unsafe-return'?'https://example.invalid/redirect':expectedTarget;
    await page.goto(origin+'/mobile-login?returnTo='+encodeURIComponent(target));
    const button=page.getByRole('button',{name:'Continue with Google',exact:true});await button.waitFor();assert.equal(await button.isDisabled(),false);
    await button.click();
   }
   if(['dashboard','invite','guest','unsafe-return'].includes(mode)){
    await page.getByRole('heading',{name:'Google account verified',exact:true}).waitFor();
    assert.deepEqual(requests,['begin','exchange','identity']);assert.equal(await page.getByRole('link',{name:'Continue to PKR',exact:true}).getAttribute('href'),expectedTarget);
    assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),token);
    assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_approved_device_refresh_v1')),null);
    if(mode==='dashboard')await page.screenshot({path:out+'/google-return-390.png'});
   }else{
    await page.getByRole('heading',{name:'Google sign-in unavailable',exact:true}).waitFor();
    const body=await page.locator('body').innerText();assert(!body.includes(code)&&!body.includes('private-provider-detail'));
    const expected=mode==='invalid-account'?['begin','exchange','identity']:mode==='midflight-account'?['begin','exchange']:['mismatched','denied','duplicate'].includes(mode)?['begin']:[];
    assert.deepEqual(requests,expected);
    const saved=await page.evaluate(()=>localStorage.getItem('pkr_token'));assert.equal(saved,mode==='existing'?'original-saved-account':mode==='midflight-account'?'other-existing-account':null);
   }
   assert(!new URL(page.url()).search);assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),intentKey),null);assert.deepEqual(errors,[]);
   // A replay in the same browser must not make a second exchange.
   if(mode==='dashboard'){await page.goto(origin+'/dashboard?code='+code);await page.getByRole('heading',{name:'Google sign-in unavailable',exact:true}).waitFor();assert.deepEqual(requests,['begin','exchange','identity']);assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),token)}
   console.log('PASS Google return',mode);
  }finally{await context.close()}
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
