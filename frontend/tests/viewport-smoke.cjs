// Staging-only visual regression smoke: all API responses are intercepted with synthetic data.
// Never contact a real database or use real player records.
const { chromium } = require('playwright');
const assert=require('node:assert/strict');
const {reviewAndSaveLayout}=require('./shared-layout-browser-journey.cjs');
const fs = require('node:fs');
const path = require('node:path');
const BASE = 'http://127.0.0.1:3000';
const API = 'https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const output = path.resolve(__dirname, '../../artifacts/viewport-smoke');
fs.mkdirSync(output,{recursive:true});
const future=Math.floor(Date.now()/1000)+86400;
const past=Math.floor(Date.now()/1000)-86400;
const room={id:'test-room',name:'Friday Night Poker',description:'Private game room',status:'active',role:'host',host_id:'test-user',member_count:4,game_count:2,buy_in:5000,created_at:past};
const archivedRoom={id:'synthetic-ended-room',name:'Sunday Social Room',description:'Archived test room',status:'ended',role:'host',host_id:'test-user',member_count:1,game_count:1,buy_in:2500,created_at:past-9000};
const upcoming={id:'test-game',event_id:room.id,scheduled_at:future,status:'scheduled',location:'Private home game',notes:'',seats:8,created_at:past,player_count:2,results_token:null,live_token:null};
const finished={...upcoming,id:'test-finished',status:'settled',scheduled_at:past,player_count:4,results_token:'synthetic-results'};
const oldUnfinished={...upcoming,id:'test-old-unfinished',status:'active',scheduled_at:past-90*86400,created_at:past-90*86400,player_count:0};
const syntheticMemberAvatar='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#2d292b"/><circle cx="32" cy="25" r="13" fill="#f0a18c"/><path d="M10 64c0-30 44-30 44 0" fill="#f0a18c"/></svg>');
const members=[{id:'test-user',name:'Alex Morgan',role:'host',email:'test@invalid.example',avatar_url:syntheticMemberAvatar,joined_at:past},{id:'member-2',name:'Jordan Lee',role:'member',email:'demo@invalid.example',avatar_url:null,joined_at:past}];
const leaders=[{user_id:'test-user',display_name:'Alex Morgan',games_played:1,games_won:1,total_net:7500,biggest_win:7500,biggest_loss:0,last_played:past},{user_id:'member-2',display_name:'Jordan Lee',games_played:1,games_won:0,total_net:-7500,biggest_win:0,biggest_loss:-7500,last_played:past},...Array.from({length:12},(_,i)=>({user_id:'synthetic-'+(i+3),display_name:['Sam Patel','Taylor Reed','Chris Martin','Riley Chen','Casey Brooks','Morgan Price','Jamie Wilson','Drew Foster','Avery James','Blake Smith','Harper Quinn','Cameron Scott'][i],games_played:2,games_won:0,total_net:-9000-i*500,biggest_win:0,biggest_loss:-9000-i*500,last_played:past}))];
const results={game:finished,event:{name:room.name},players:[],transfers:[{id:'synthetic-transfer',from:'member-2',from_name:'Jordan Lee',to:'test-user',to_name:'Alex Morgan',amount:7500,status:'owed',paid_at:null,payment_revision:null},{id:'synthetic-owner-paid-historical',from:'historical-payer',from_name:'Historical Player A',to:'historical-recipient',to_name:'Historical Player B',amount:7605900,status:'paid',paid_at:past,payment_revision:null}]};
const correctionReason='Synthetic verified receipt for viewport test';
let correctionWrites=0;
const user={id:'test-user',name:'Alex Morgan',email:'test@invalid.example',avatar_url:null,plan:'pro',is_active:true,trial_active:false,trial_days_left:0};
let savedPreviewLayout='command',layoutWrites=0,archivedRoomStatus='ended';
const fixture=(pathname,method,body)=>{
  if(pathname==='/events/test-room/dashboard-layout'&&method==='PUT'){
    const input=JSON.parse(body||'{}');
    if(!['command','live'].includes(input.layout)||Object.keys(input).length!==1)
      return {error:'Invalid saved preview choice'};
    savedPreviewLayout=input.layout;layoutWrites++;
    return {event_id:'test-room',layout:savedPreviewLayout,updated_at:future};
  }
  if(pathname==='/auth/device-session/start'&&method==='POST')
    return {refresh_token:'a'.repeat(64),expires_in:45*86400}; // synthetic approved account
  if(method==='OPTIONS')return {};
  if(method==='GET'&&pathname==='/invitations/v1/capabilities')return {enabled:false};
  if(method==='GET'&&pathname==='/notifications')return {available:false,items:[],unread:0};
  if(method==='GET'&&pathname==='/notifications/preferences')return {available:false,preferences:[]};
  if(method==='GET'&&pathname==='/notifications/quiet-hours')return {available:false,quiet:null};
  if(pathname==='/auth/me')return user;
  if(pathname==='/events')return [room,{...archivedRoom,status:archivedRoomStatus}];
  if(pathname==='/events/'+archivedRoom.id+'/reopen'&&method==='POST'){
    if(archivedRoomStatus!=='ended')return {error:'Synthetic room is not archived'};
    archivedRoomStatus='active';return {ok:true};
  }
  if(pathname==='/events/'+archivedRoom.id)return {...archivedRoom,status:archivedRoomStatus,members:[members[0]]};
  if(['/games','/history','/leaderboard'].some(s=>pathname==='/events/'+archivedRoom.id+s))return [];
  if(pathname==='/events/'+archivedRoom.id+'/join-requests')return {requests:[]};
  if(pathname==='/events/'+archivedRoom.id+'/dashboard-layout')return {event_id:archivedRoom.id,layout:'command',updated_at:null};
  if(pathname==='/events/'+room.id)return {...room,members};
  if(pathname==='/events/'+room.id+'/profiles')return {profiles:[]};
  if(pathname==='/events/'+room.id+'/players')return [];
  if(pathname==='/events/'+room.id+'/games')return [upcoming,finished,oldUnfinished];
  if(pathname==='/events/'+room.id+'/dashboard-layout')return {event_id:room.id,layout:savedPreviewLayout,updated_at:null};
  if(pathname==='/events/'+room.id+'/leaderboard')return leaders;
  if(pathname==='/events/'+room.id+'/history')return [{
    ...finished,top_players:[
      {display_name:'Alex Morgan',net:7500},
      {display_name:'Jordan Lee',net:-7500},
    ],
  }];
  if(pathname==='/events/'+room.id+'/join-requests')return {requests:[]};
  if(pathname==='/events/'+room.id+'/push-registrations')return {
    members:[{user_id:'test-user',device_count:2},{user_id:'member-2',device_count:0}],
    definition:'registered_devices_not_delivery_confirmation'
  };
  if(pathname==='/events/'+room.id+'/phone-contacts')return {contacts:[]};
  if(pathname==='/games/'+upcoming.id)return {...upcoming,players:[],rsvps:[]};
  if(pathname==='/games/'+finished.id)return {...finished,players:[],rsvps:[]};
  if(pathname==='/games/results/synthetic-results')return results;
  if(pathname==='/events/'+room.id+'/settlement-ledger')return {games:[finished],transfers:results.transfers.map(t=>({...t,game_id:finished.id}))};
  if(pathname==='/games/test-finished/transfers/synthetic-transfer/status'&&method==='PUT'){
    const input=JSON.parse(body||'{}'),t=results.transfers[0];
    assert.equal(t.status,'owed');assert.equal(input.status,'paid');assert.equal(input.reason,correctionReason);
    assert.deepEqual(input.review,{game_id:finished.id,event_id:room.id,results_token:finished.results_token,transfer_id:t.id,from:t.from,to:t.to,amount:t.amount,status:t.status,paid_at:null,revision:t.payment_revision});
    t.status='paid';t.paid_at=past+60;t.payment_revision='fixture-paid-revision';correctionWrites++;
    return {ok:true,status:'paid'};
  }
  if(pathname==='/games/'+upcoming.id+'/rsvp-board')return {event:room,game:upcoming,players:[],guests:[],options:['19:00','20:00'],
    responses:[{value:'late',label:'Running late',status:'yes'},
      {value:'maybe',label:'May not come',status:'maybe'},
      {value:'not-coming',label:'Out',status:'no'},
      {value:'custom-abc12345',label:'Coming after work',status:'yes'}]};
  if(pathname==='/push/vapid-key')return {key:'test-not-a-real-vapid-key'};
  return {error:'Synthetic fixture not provided: '+pathname};
};
const sizes=[
 {name:'small-phone',width:320,height:700},
 {name:'phone',width:390,height:844},
 {name:'landscape-phone',width:844,height:390},
 {name:'tablet',width:768,height:1024},
 {name:'tablet-landscape',width:1024,height:768},
 {name:'desktop',width:1440,height:900},
];
async function chooseSavedLayout(page,mode){
 await page.goto(BASE+'/account#settings-club',{waitUntil:'domcontentloaded'});
 const setting=page.getByTestId('pkr-room-appearance');
 const previousWrites=layoutWrites;
 assert.equal(await reviewAndSaveLayout(setting,mode),true);
 assert.equal(layoutWrites,previousWrites+1);
 await page.locator('[data-testid="pkr-room-appearance"][data-layout="'+mode+'"]').waitFor({state:'visible'});
 await page.goto(BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
 await page.locator('[data-testid="dual-dashboard"][data-layout="'+mode+'"]').waitFor({state:'visible'});
}
async function test(){
 const browser=await chromium.launch({headless:true});
 const errors=[];
 try{
  for(const size of sizes){
   // Check the public landing page before adding the synthetic logged-in token.
    const guestContext=await browser.newContext({viewport:{width:size.width,height:size.height},deviceScaleFactor:1});
    const guestPage=await guestContext.newPage();
    try{
      await guestPage.goto(BASE+'/',{waitUntil:'domcontentloaded',timeout:40000});
      await guestPage.locator('.pkr-l2-hero').waitFor({state:'visible',timeout:25000});
      // The launch page shows real screenshots of the current app, using fictional data.
      await guestPage.locator('.pkr-hero-desktop img').evaluate(async image=>{
        if(image instanceof HTMLImageElement){image.loading='eager';await image.decode().catch(()=>{});}
      });
      const landing=await guestPage.evaluate(()=>{
        const hero=document.querySelector('.pkr-hero-desktop img');
        return {
          scrollWidth:document.documentElement.scrollWidth,
          viewportWidth:document.documentElement.clientWidth,
          imageReady:hero instanceof HTMLImageElement&&hero.complete&&hero.naturalWidth>0,
        };
      });
      if(landing.scrollWidth>landing.viewportWidth+5)
        errors.push(size.name+' landing horizontal overflow '+landing.scrollWidth+' > '+landing.viewportWidth);
      if(!landing.imageReady)errors.push(size.name+' genuine PKR hero screenshot failed to load');
      if(await guestPage.locator('.pkr-l2-hero-art').count())
        errors.push(size.name+' redundant legacy illustrated hero still rendered');
      const closer=await guestPage.locator('.pkr-l2-closing-art').evaluate(async image=>{
        if(!(image instanceof HTMLImageElement))return {ok:false};
        image.loading='eager';await image.decode().catch(()=>{});
        return {ok:image.complete&&image.naturalWidth>500&&getComputedStyle(image).display!=='none',
                src:image.getAttribute('src')};
      });
      if(!closer.ok||closer.src!=='/demo/production-v2/desktop-live-table.webp')
        errors.push(size.name+' launch closing lacks the current real poker-table screenshot');
      const landingCTA=await guestPage.locator('.pkr-l2-btn-gold').first().evaluate(el=>{
        const style=getComputedStyle(el);
        return {image:style.backgroundImage,ink:style.color,height:el.getBoundingClientRect().height};
      });
      if(landingCTA.image!=='none'||landingCTA.ink!=='rgb(11, 13, 20)'||landingCTA.height<42)
        errors.push(size.name+' PKR citron CTA must use flat solid backing and readable ink: '+JSON.stringify(landingCTA));
      if(await guestPage.locator('.pkr-l2-step').count()!==4)
        errors.push(size.name+' launch planning, invitations, game and records explanation is incomplete');
      // A new SVG must finish loading before validating its intrinsic width.
      await guestPage.locator('.pkr-no-marketing-logo').first().evaluate(async image=>{
        if(image instanceof HTMLImageElement)await image.decode().catch(()=>{});
      });
      const theme=await guestPage.evaluate(()=>{
        const root=getComputedStyle(document.querySelector('.pkr-launch'));
        const price=document.querySelector('.pkr-l2-price');
        const pro=document.querySelector('.pkr-l2-plan-featured');
        return {
          background:root.backgroundColor,
          primary:root.getPropertyValue('--launch-coral').trim(),
          ink:root.getPropertyValue('--launch-ink').trim(),
          priceFont:price?getComputedStyle(price).fontFamily:'',
          priceColor:price?getComputedStyle(price).color:'',
          proBorder:pro?getComputedStyle(pro).borderTopColor:'',
          logo:[...document.querySelectorAll('.pkr-no-marketing-logo')].some(img=>img.getAttribute('src')==='/brand/pkr-night-logo.svg'&&img.naturalWidth>0),
          font:getComputedStyle(document.querySelector('.pkr-l2-hero h1')).fontFamily,
        };
      });
      if(theme.background!=='rgb(11, 13, 20)'||theme.primary.toLowerCase()!=='#c7ff3a'||theme.ink.toLowerCase()!=='#f5f5ef')
        errors.push(size.name+' PKR ink/blue/citron palette mismatch: '+JSON.stringify(theme));
      if(theme.proBorder!=='rgb(199, 255, 58)')
        errors.push(size.name+' Pro plan must use citron border: '+theme.proBorder);
      if(theme.priceColor!=='rgb(245, 245, 239)'||!/(bodyfont|inter)/i.test(theme.priceFont))
        errors.push(size.name+' Plans must be readable in bundled Inter: '+JSON.stringify(theme));
      if(!theme.logo)errors.push(size.name+' approved PKR logo failed to load');
      if(!/(bodyfont|inter)/i.test(theme.font))
        errors.push(size.name+' landing headings need the sharp bundled UI font: '+theme.font);
      const planText=await guestPage.locator('.pkr-l2-plan-grid').innerText();
      if(!planText.includes('$9.99')||!planText.includes('$19.99'))
        errors.push(size.name+' Theme A must preserve Starter and Pro prices');

      // Marketing must show AUTHENTIC app screenshots, not an illustrated placeholder.
      const actualHero=guestPage.locator('.pkr-hero-desktop img');
      await actualHero.waitFor({state:'visible',timeout:10000});
      await actualHero.evaluate(async img=>{
        if(img instanceof HTMLImageElement)await img.decode().catch(()=>{});
      });
      const actualHeroOk=await actualHero.evaluate(img=>img instanceof HTMLImageElement&&img.complete&&img.naturalWidth>1000);
      if(!actualHeroOk)errors.push(size.name+' real live-table hero screenshot missing');
      if(await guestPage.locator('.pkr-proof-card img').count()!==3)
        errors.push(size.name+' product screenshot proof cards missing');
      if(await guestPage.locator('.pkr-mobile-device img').count()!==3)
        errors.push(size.name+' authentic mobile screenshot gallery missing');
      const tabs=guestPage.getByRole('tablist',{name:'PKR app features'});
      if(await tabs.getByRole('tab').count()!==8)
        errors.push(size.name+' product tour must show all eight current app feature groups');
      // Selection, keyboard focus and the decoded picture are separate browser
      // observations. React may commit the selected state after click/press
      // returns. Wait for that real state rather than sampling an old attribute.
      const selectedTourTab=async(name,focused=false)=>{
        const target=tabs.getByRole('tab',{name,exact:true});
        await target.and(guestPage.locator('[aria-selected="true"]')).waitFor({state:'visible',timeout:10000});
        assert.equal(await target.getAttribute('tabindex'),'0',size.name+' selected tour tab must be keyboard reachable');
        assert.equal(await tabs.locator('[role="tab"][aria-selected="true"]').count(),1,size.name+' exactly one tour tab selected');
        if(focused)await target.and(guestPage.locator(':focus')).waitFor({state:'visible',timeout:10000});
        return target;
      };
      await tabs.getByRole('tab',{name:'Payments',exact:true}).click();
      await selectedTourTab('Payments');
      const insightsImage=guestPage.locator('#pkr-tour-panel picture img');
      await insightsImage.waitFor({state:'visible',timeout:10000});
      const selectedImage=await insightsImage.evaluate(async img=>{await img.decode();return new URL(img.currentSrc).pathname});
      if(selectedImage!=='/demo/production-v2/mobile-payments.webp')
        errors.push(size.name+' interactive product tour did not switch to the current Payments screen');
      await tabs.getByRole('tab',{name:'Live poker table',exact:true}).click();
      await selectedTourTab('Live poker table');
      if(await guestPage.locator('#pkr-tour-panel picture img').evaluate(async img=>{await img.decode();return new URL(img.currentSrc).pathname})!=='/demo/production-v2/'+(size.width<=620?'mobile-live-table.webp':'desktop-live-table.webp'))
        errors.push(size.name+' interactive product tour did not switch back to live table');
      await guestPage.getByRole('button',{name:'Enlarge screenshot: Live poker table',exact:true}).click();
      const preview=guestPage.getByRole('dialog',{name:'Live poker table',exact:true});
      await preview.waitFor({state:'visible'});
      const previewImage=preview.locator('.pkr-launch-preview-image img');
      await previewImage.evaluate(async image=>{if(image instanceof HTMLImageElement)await image.decode();});
      if(!(await previewImage.evaluate(image=>image instanceof HTMLImageElement&&image.naturalWidth>0)))
        errors.push(size.name+' enlarged current app screenshot failed to load');
      await preview.getByRole('button',{name:'Close screenshot',exact:true}).click();
      await preview.waitFor({state:'hidden',timeout:10000});
      assert.equal(await preview.count(),0,size.name+' screenshot preview did not close');
      const enlarge=guestPage.getByRole('button',{name:'Enlarge screenshot: Live poker table',exact:true});
      await enlarge.and(guestPage.locator(':focus')).waitFor({state:'visible',timeout:10000});
      const liveTab=await selectedTourTab('Live poker table');
      await liveTab.focus();
      await selectedTourTab('Live poker table',true);
      await guestPage.keyboard.press('End');
      // This also proves the key handler moved focus; do not refocus the
      // destination artificially or substitute a click for keyboard input.
      await selectedTourTab('Your setup',true);
      await guestPage.keyboard.press('Home');
      await selectedTourTab('Home',true);
      const homeImage=await guestPage.locator('#pkr-tour-panel picture img').evaluate(async img=>{await img.decode();return new URL(img.currentSrc).pathname});
      assert.equal(homeImage,'/demo/production-v2/'+(size.width<=620?'mobile-home.webp':'desktop-home.webp'),size.name+' Home key must select the decoded viewport-specific Home image');
      const productWidth=await guestPage.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
      if(productWidth.scroll>productWidth.viewport+5)
        errors.push(size.name+' product screenshot gallery introduces horizontal overflow');
      if(size.name==='desktop'){
        // Production social artwork is generated as a branded PNG — old gold
        // share imagery must not be advertised in OpenGraph metadata.
        const share=await guestPage.request.get(BASE+'/opengraph-image');
        if(!share.ok()||!(share.headers()['content-type']||'').includes('image/png')||
           (await share.body()).length<5000)
          errors.push('Theme A 1200×630 share artwork unavailable as PNG');
        const social=await guestPage.locator('meta[property="og:image"]').getAttribute('content');
        if(!social?.includes('/opengraph-image'))
          errors.push('Theme A social share metadata still points to legacy gold image');
        for(const name of ['desktop-home','mobile-home','desktop-live-table','mobile-live-table','mobile-rsvp','mobile-tournament','mobile-players','mobile-results','mobile-payments','mobile-records','mobile-account','mobile-appearance','desktop-command-centre','desktop-live-dashboard']){
          const asset='/demo/production-v2/'+name+'.webp';
          const response=await guestPage.request.get(BASE+asset);
          if(!response.ok()||(await response.body()).length<10000)
            errors.push('Real product screenshot not available: '+asset);
        }
      }

      await guestPage.getByRole('button',{name:/Host sign in/i}).first().click();
      await guestPage.getByRole('dialog',{name:'Host sign in'}).waitFor({state:'visible'});
      await guestPage.keyboard.press('Escape');
      if(await guestPage.getByRole('dialog',{name:'Host sign in'}).count())
        errors.push(size.name+' landing host sign-in dialog did not close');
      await guestPage.screenshot({path:path.join(output,size.name+'-landing-v2.png'),fullPage:(size.name==='desktop'||size.name==='phone')});
      if(size.name==='phone'||size.name==='desktop'){
        for(const route of ['/pricing','/home-poker-game-tracker','/poker-tournament-manager','/home-poker-settlement']){
          await guestPage.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:40000});
          await guestPage.locator('.pkr-marketing-hero h1').waitFor({state:'visible',timeout:25000});
          const measured=await guestPage.evaluate(()=>({
            width:document.documentElement.scrollWidth,
            viewport:document.documentElement.clientWidth,
            canonical:document.querySelector('link[rel=canonical]')?.getAttribute('href')||''
          }));
          if(measured.width>measured.viewport+5)errors.push(size.name+' marketing '+route+' horizontal overflow');
          if(!measured.canonical.endsWith(route))errors.push(size.name+' marketing '+route+' canonical missing');
        }
        await guestPage.goto(BASE+'/pricing',{waitUntil:'domcontentloaded'});
        await guestPage.getByRole('link',{name:/Choose Starter/i}).click();
        await guestPage.getByRole('dialog',{name:'Host sign in'}).waitFor({state:'visible',timeout:5000});
        if(!(await guestPage.getByRole('dialog',{name:'Host sign in'}).textContent())?.includes('Starter'))
          errors.push(size.name+' Starter selection not preserved through marketing sign-in');
      }
      if(size.name==='desktop'){
        const map=await guestPage.request.get(BASE+'/sitemap.xml');
        if(!map.ok()||!(await map.text()).includes('/poker-tournament-manager'))
          errors.push('Public marketing sitemap missing tournament manager');
        const proof=await guestPage.request.get(BASE+'/release-proof.json');
        const release=await proof.json();
        if(!proof.ok()||release.environment!=='staging'||release.api_origin!==API)
          errors.push('Viewport smoke requires the exact isolated staging build');
        const robots=await guestPage.request.get(BASE+'/robots.txt');
        const robotsText=await robots.text();
        if(!robots.ok()||!/^User-agent:\s*\*\s*$/im.test(robotsText)||!/^Disallow:\s*\/\s*$/im.test(robotsText)||/^(?:Sitemap|Allow|Host):/im.test(robotsText))
          errors.push('Staging robots.txt must disallow all indexing and not advertise a sitemap');
      }
    }catch(e){errors.push(size.name+' landing: '+(e?.message||e));}
    finally{await guestContext.close();}

    const context=await browser.newContext({viewport:{width:size.width,height:size.height},deviceScaleFactor:1});
   savedPreviewLayout='command';layoutWrites=0;archivedRoomStatus='ended';correctionWrites=0;
   Object.assign(results.transfers[0],{status:'owed',paid_at:null,payment_revision:null});
   await context.addInitScript(()=>{localStorage.setItem('pkr_token','synthetic-viewport-test-only');localStorage.setItem('pkr_personal_visual_style_v1','standard');});
   const page=await context.newPage();
   let delayedResults=null;
   function holdResultsResponse(){
     let release;
     const wait=new Promise(resolve=>{release=resolve;});
     const requested=page.waitForRequest(request=>request.method()==='GET'&&
       new URL(request.url()).pathname==='/events/'+room.id+'/leaderboard',{timeout:12000});
     const gate={wait,requested,release:()=>{if(delayedResults===gate)delayedResults=null;release();}};
     delayedResults=gate;
     return gate;
   }
   page.on('pageerror',e=>errors.push(size.name+' runtime exception: '+(e.stack||e.message)));
   page.on('request',request=>{if(request.url().includes('pkr-reloaded-worker.jeemit1.workers.dev'))errors.push('PRODUCTION API REQUEST BLOCKED: '+request.url());});
   await page.route('**/*.workers.dev/**',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==API){errors.push('Unexpected Worker origin: '+url.origin);return route.abort();}
    if(delayedResults&&url.pathname==='/events/'+room.id+'/leaderboard'&&route.request().method()==='GET')
      await delayedResults.wait;
    const response=fixture(url.pathname,route.request().method(),route.request().postData());
    const status=response?.error?404:200;
    await route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'},body:JSON.stringify(response)});
   });
   for(const item of [{id:'dashboard',url:'/dashboard?home=night',ready:'[data-testid="dual-dashboard"]'},{id:'insights',url:'/insights',ready:'.pkr-vnext-insights'},{id:'schedule',url:'/schedule',ready:'.pkr-schedule-page'},{id:'room',url:'/events/test-room',ready:'[data-testid="private-club-games"]'},{id:'game-detail',url:'/games/test-game',ready:'.pkr-game-detail'},{id:'rsvp',url:'/games/test-game/rsvp',ready:'.pkr-guest'},{id:'live-table',url:'/games/test-game/play',ready:'#gameScreen'},{id:'install',url:'/install?group=test-room',ready:'.pkr-install-vnext'}]){
    try{
     await page.goto(BASE+item.url,{waitUntil:'domcontentloaded',timeout:40000});
     if(item.id==='dashboard'){
       await page.getByTestId('private-club-host-home').waitFor({state:'visible'});
       const brand=await page.evaluate(()=>{
        const hero=document.querySelector('[data-workspace="host-home"] [data-pkr-workspace-heading]'),pass=document.querySelector('[data-workspace="host-home"] [data-pkr-workspace-feature]'),action=pass?.querySelector('[data-pkr-workspace-action="primary"]');
        return {blue:hero?getComputedStyle(hero).backgroundColor:null,title:hero?.querySelector('h1')?.textContent||'',
         action:action?getComputedStyle(action).backgroundColor:null,ink:action?getComputedStyle(action).color:null,
         pass:!!pass&&pass.getBoundingClientRect().height>=44,mark:pass?.querySelector('img')?.getAttribute('src'),
         payments:!!document.querySelector('[data-workspace="host-home"] button[aria-label="View underlying records: Outstanding payments"]')};
       });
       if(brand.blue!=='rgba(0, 0, 0, 0)'||brand.title.trim()!=='Game night'||brand.action!=='rgb(199, 255, 58)'||
          brand.ink!=='rgb(11, 13, 20)'||!brand.pass||brand.mark||!brand.payments)
         errors.push(size.name+' PKR host banner, game pass and functional record cards regressed: '+JSON.stringify(brand));
       await page.goto(BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
     }
     await page.locator(item.ready).waitFor({state:'visible',timeout:25000});
     await page.waitForTimeout(350);
     // One shared header; bottom navigation on phones, top navigation at larger widths.
     if(item.id==='dashboard'||item.id==='room'){
       const nav=await page.evaluate(()=>{
         const visible=node=>!!node&&getComputedStyle(node).display!=='none'&&node.getBoundingClientRect().height>0;
         return {header:visible(document.querySelector('.pkr-primary-mobile-utility')),desktop:visible(document.querySelector('.pkr-primary-sidebar nav')),mobile:visible(document.querySelector('.pkr-primary-bottom-nav')),legacy:visible(document.querySelector('.pkr-app.pkr-dashboard > .nav.pkr-topbar')),roomBar:visible(document.querySelector('.pkr-app.pkr-event > .pkr-topbar')),roomActions:visible(document.querySelector('[data-workspace="games"] [data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]')),width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth};
       });
       if(nav.scroll>nav.width+4||nav.legacy||(size.width<=800?(!nav.header||!nav.mobile||nav.desktop):(nav.header||!nav.desktop||nav.mobile)))errors.push(size.name+' '+item.id+' navigation mismatch '+JSON.stringify(nav));
       if(item.id==='room'&&((size.width<=800&&nav.roomBar)||!nav.roomActions))errors.push(size.name+' room duplicate header or lost action '+JSON.stringify(nav));
       if(item.id==='room'&&!await page.getByRole('navigation',{name:'Games sections',exact:true}).getByRole('button',{name:'RSVPs & Sharing',exact:true}).isVisible())errors.push(size.name+' room missing accessible RSVP and sharing action');
     }
     // The approved Host Home is checked for brand and data-bound controls above.
     // Publish dashboard before mutation tests (which reopen an archived room).
     if(item.id==='dashboard'){
       await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
       await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='command');
       await page.locator('.pkr-home-priority-grid').first().waitFor({state:'visible'});
       await page.locator('.pkr-dual-hero-command').waitFor({state:'visible'});
       await page.locator('.pkr-dual-root .pkr-room-outstanding-total').waitFor({state:'visible'});
       if(await page.locator('.pkr-pro-hero').count())
         errors.push(size.name+' old dashboard hero still rendered');
       await page.screenshot({path:path.join(output,size.name+'-dashboard-command.png'),fullPage:false});
       // Approval contract: unified hierarchy removes duplicate branding and appearance bars.
       // These are computed-style assertions, not just existence/overflow checks.
       const visualContract=await page.evaluate(()=>{
         const payment=document.querySelector('.pkr-dual-command .pkr-room-outstanding');
         const hero=document.querySelector('.pkr-dual-hero-command');
         const oldTopbar=document.querySelector('.pkr-app.pkr-dashboard > .pkr-topbar');
         return {
           duplicateToolbar:!!document.querySelector('.pkr-dual-toolbar'),
           duplicateAppearanceBar:!!document.querySelector('.pkr-dual-switcher'),
           settingsAvailable:!!document.querySelector('.pkr-home-room-settings'),
           priorityGrid:!!document.querySelector('.pkr-home-priority-grid'),
           oldTopbarHidden:!oldTopbar||getComputedStyle(oldTopbar).display==='none',
           paymentBackground:payment?getComputedStyle(payment).backgroundColor:'',
           paymentText:payment?getComputedStyle(payment).color:'',
           heroArtwork:hero?getComputedStyle(hero,'::before').backgroundImage:'',
           heroSurface:hero?getComputedStyle(hero).backgroundColor:'',
           heroGradient:hero?getComputedStyle(hero).backgroundImage:'',
           heroHeading:hero?.querySelector('h3')?getComputedStyle(hero.querySelector('h3')).color:'',
           heroOverlays:hero?['::before','::after'].map(p=>{const s=getComputedStyle(hero,p);return {content:s.content,display:s.display,background:s.backgroundImage};}):[],
         };
       });
       if(visualContract.duplicateToolbar||visualContract.duplicateAppearanceBar||!visualContract.oldTopbarHidden||!visualContract.settingsAvailable||!visualContract.priorityGrid)
         errors.push(size.name+' unified Home must remove duplicated bars and retain Room settings: '+JSON.stringify(visualContract));
       if(visualContract.paymentBackground!=='rgba(0, 0, 0, 0)')
         errors.push(size.name+' Full dashboard records must sit flush on the app canvas: '+JSON.stringify(visualContract));
       if(visualContract.heroSurface!=='rgb(21, 29, 46)'||visualContract.heroGradient!=='none'||
          visualContract.heroHeading!=='rgb(255, 255, 255)'||visualContract.heroArtwork!=='none'||
          !visualContract.heroOverlays.every(p=>p.content==='none'&&p.display==='none'&&p.background==='none'))
         errors.push(size.name+' Dashboard should use solid slate and no abstract imagery: '+JSON.stringify(visualContract));
       // Host layout remains changeable in Account > Room settings on every device.
       await chooseSavedLayout(page,'live');
       {
         if(size.name==='small-phone'||size.name==='desktop'){
           await page.goto(BASE+'/results?room=test-room',{waitUntil:'domcontentloaded'});
           await page.locator('[data-testid="private-club-results"]').waitFor({state:'visible'});
           await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='live');
           await page.locator('[data-pkr-results-player]').first().waitFor({state:'visible',timeout:15000});
           if(await page.locator('[data-pkr-results-player]').count()!==Math.min(5,leaders.length))errors.push(size.name+' Live Poker overview lost leading players');
           await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Standings',exact:true}).click();
           if(await page.locator('[data-pkr-results-player]').count()!==leaders.length)
             errors.push(size.name+' Live Poker lost ranked players');
           if(await page.getByRole('region',{name:'Club leaderboard',exact:true}).count()!==1)
             errors.push(size.name+' Live Poker must render one unified player ledger');
           const rankList=page.locator('[aria-label="Ranked player ledger"] [data-pkr-results-player]');
           if(await rankList.count()!==leaders.length||!await rankList.first().isVisible())
             errors.push(size.name+' Results must show all saved ranked players');
           if(await page.locator('[data-testid="private-club-results"] .pkr-pc-results-rank').count()!==0)
             errors.push(size.name+' Duplicate results podium returned');
           const livePaint=await page.locator('[data-testid="private-club-results"]').evaluate(node=>{
             const title=getComputedStyle(node.querySelector('h1')),paint=getComputedStyle(node);
             return {surface:paint.backgroundColor,ink:title.color,weight:Number(title.fontWeight),font:title.fontFamily};
           });
           if(livePaint.surface!=='rgba(0, 0, 0, 0)'||livePaint.ink!=='rgb(245, 245, 239)'||livePaint.weight<650||!/(bodyfont|inter)/i.test(livePaint.font))
             errors.push(size.name+' Live results header should be PKR slate and paper: '+JSON.stringify(livePaint));
           await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'History'}).click();
           await page.locator('.pkr-results-history-card').first().waitFor({state:'visible'});
           if(!await page.locator('.pkr-results-history-view .pkr-results-section-head').isVisible())
             errors.push(size.name+' Live Poker History lost shared section heading');
           if(!await page.locator('.pkr-results-history-marker').first().isVisible())
             errors.push(size.name+' Live Poker History lost poker-themed session marker');
           await page.screenshot({path:path.join(output,size.name+'-results-live-history.png'),fullPage:false});
           await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Insights'}).click();
           await page.locator('.pkr-results-net-row').first().waitFor({state:'visible'});
           if(!await page.locator('.pkr-results-insights-layout').isVisible()||
             await page.locator('.pkr-results-insight-kpi').count()!==3)
             errors.push(size.name+' Live Poker Insights is missing redesigned analytics cards');
           await page.screenshot({path:path.join(output,size.name+'-results-live-insights.png'),fullPage:false});
           await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Standings'}).click();
           await page.locator('[data-pkr-results-player]').first().waitFor({state:'visible'});
           const photo=await page.locator('[data-testid="private-club-results"]').evaluate(node=>
             getComputedStyle(node).backgroundImage);
           if(photo!=='none')errors.push(size.name+' Results should never include abstract image gradients: '+photo);
            await page.screenshot({path:path.join(output,size.name+'-results-live-first-screen.png'),fullPage:false});
            await page.screenshot({path:path.join(output,size.name+'-results-live.png'),fullPage:true});
           await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});
           await page.goto(BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
           await page.locator('[data-testid="dual-dashboard"][data-layout="live"]').waitFor();
         }
         // The layout attribute is set before the asynchronous game list and
         // saved layout have finished loading. Await the actual rendered table
         // and its complete fixture seating rather than counting an interim DOM.
         // Keep the exact eight-seat requirement; a missing seat still fails.
         const livePanel=page.locator('[data-testid="dual-dashboard"][data-layout="live"] .pkr-dual-table-panel');
         await livePanel.waitFor({state:'visible',timeout:15000});
         await page.waitForFunction(()=>document.querySelectorAll('[data-testid="dual-dashboard"][data-layout="live"] .pkr-dual-felt-stage .pkr-dual-table-seat').length===8,null,{timeout:15000});
         const liveSeatCount=await livePanel.locator('.pkr-dual-felt-stage .pkr-dual-table-seat').count();
         if(liveSeatCount!==8) errors.push(size.name+' approved perimeter seating count '+liveSeatCount+' !== 8');
         if(!await page.locator('.pkr-dual-stage-note').isVisible())
           errors.push(size.name+' missing read-only pot/chip-stack disclaimer');
         if(!await page.locator('.pkr-dual-table-panel').isVisible())
           errors.push(size.name+' live table preview missing');
         const geometry=await page.evaluate(()=>({
           scroll:document.documentElement.scrollWidth,
           width:document.documentElement.clientWidth,
           controls:[...document.querySelectorAll('.pkr-dual-switch-actions button')].map(b=>{
             const r=b.getBoundingClientRect();return {left:r.left,right:r.right,w:r.width}
           })
         }));
         if(geometry.scroll>geometry.width+5)
           errors.push(size.name+' live dashboard horizontal overflow '+JSON.stringify(geometry));
         if(geometry.controls.some(q=>q.w<70||q.left<0||q.right>geometry.width+1))
           errors.push(size.name+' live dashboard switch controls clipped '+JSON.stringify(geometry));
         await page.screenshot({path:path.join(output,size.name+'-dashboard-live.png'),fullPage:false});
         await chooseSavedLayout(page,'command');
         await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
         await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='command');
         if(layoutWrites!==2)errors.push(size.name+' layout toggle should save exactly two preferences');
       }
     }

     if(item.id==='dashboard' && size.width<=700){
      // On iPhones, the fixed nav must never cover a confirmation dialog.
      const open=page.getByRole('button',{name:'End poker room Friday Night Poker'});
      if(await open.count()){
       await open.click();
       const modal=page.locator('.pkr-app .modal-overlay').filter({hasText:'End Event?'});
       await modal.waitFor({state:'visible',timeout:6000});
       const geo=await modal.evaluate(root=>{
        const buttons=[...root.querySelectorAll('button')];
        const action=buttons.find(b=>b.textContent?.trim()==='End Event');
        const cancel=buttons.find(b=>b.textContent?.trim()==='Cancel');
        const r=action?.getBoundingClientRect(),c=cancel?.getBoundingClientRect();
        const hit=r?document.elementFromPoint(r.left+r.width/2,r.top+r.height/2):null;
        const nav=document.querySelector('.pkr-universal-bottom-nav');
        return {
         bottom:r?.bottom,top:r?.top,cancelBottom:c?.bottom,viewport:innerHeight,
         actionTopmost:!!action&&!!hit&&(action===hit||action.contains(hit)),
         navVisibility:nav?getComputedStyle(nav).visibility:'none'
        };
       });
       if(!geo.actionTopmost||!Number.isFinite(geo.bottom)||geo.bottom>geo.viewport-5
          ||!Number.isFinite(geo.cancelBottom)||geo.cancelBottom>geo.viewport-5)
        errors.push(size.name+' End Event dialog buttons obstructed: '+JSON.stringify(geo));
       if(geo.navVisibility!=='hidden')
        errors.push(size.name+' mobile bottom nav not inert behind dialog: '+JSON.stringify(geo));
       await page.screenshot({path:path.join(output,size.name+'-end-event-dialog.png'),fullPage:false});
       await modal.getByRole('button',{name:'Cancel'}).click();
       await modal.waitFor({state:'hidden',timeout:5000});
      }
     }

     const x=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
     if(x.scroll>x.viewport+5)errors.push(size.name+' '+item.id+' horizontal overflow '+x.scroll+' > '+x.viewport);

     if(item.id==='live-table'){
       // Approved game chrome: six viewport checks without touching real games.
       const visual=await page.evaluate(async()=>{
         const outer=document.querySelector('#gameScreen');
         const head=document.querySelector('.pkr-approved-topbar');
         const bank=document.getElementById('bankBar');
         const dock=document.querySelector('.pkr-approved-game-dock');
         const table=document.getElementById('tableFelt');
         const chips=bank?.querySelector('.bank-icon img');
         const legacyTableRestored=!outer?.querySelector('.v5-host-title,.v5-host-tabs,.v5-host-felt-copy,.v5-live-console,.v5-live-controls');
         const bankQuick=bank?.querySelector('#bbBankQuick');
         const amountRange=document.createRange();if(bankQuick)amountRange.selectNodeContents(bankQuick);
         const amountLines=bankQuick?new Set([...amountRange.getClientRects()].map(r=>Math.round(r.top))).size:0;
         if(chips instanceof HTMLImageElement)await chips.decode().catch(()=>{});
         const bounds=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
         return {
           viewport:innerWidth,height:innerHeight,legacyTableRestored,amountLines,
           root:outer?bounds(outer):null,head:head?bounds(head):null,
           bank:bank?bounds(bank):null,dock:dock?bounds(dock):null,
           table:table?bounds(table):null,
           chipsLoaded:chips instanceof HTMLImageElement&&chips.complete&&chips.naturalWidth>0,
           theme:getComputedStyle(outer).getPropertyValue('--pkr-chrome-green').trim(),
           title:document.getElementById('topbarTitle')?.textContent,
           footerControls:[...document.querySelectorAll('.pkr-approved-game-dock .game-tab')].map(el=>el.id),
         };
       });
       if(!visual.legacyTableRestored)errors.push(size.name+' gameplay contains retired V5 presentation');
       if(size.width>=1200&&visual.amountLines>1)errors.push(size.name+' bank balance wraps on desktop: '+JSON.stringify(visual));
       if(!visual.head||!visual.bank||!visual.dock||!visual.table)
         errors.push(size.name+' missing approved game header/bank/dock/table');
       else{
         for(const [name,rect] of [['header',visual.head],['bank',visual.bank],['dock',visual.dock]]){
           if(rect.left < -1 || rect.right > size.width+1)
             errors.push(size.name+' gameplay '+name+' clipped: '+JSON.stringify(rect));
         }
         if(visual.head.bottom>visual.bank.top+2||visual.bank.bottom>visual.dock.top)
           errors.push(size.name+' gameplay chrome overlaps: '+JSON.stringify(visual));
         if(visual.theme.toLowerCase()!=='#4ade9a')errors.push(size.name+' gameplay chrome Chip Club win accent mismatch: '+visual.theme);
         if(!visual.chipsLoaded)errors.push(size.name+' real poker chips asset not loaded in bank summary');
         if(!visual.footerControls.includes('settleBtn')||!visual.footerControls.includes('endGameBtn'))
           errors.push(size.name+' gameplay settlement/end-game control missing');
       }
       const toolsButton=page.getByRole('button',{name:'Open table controls'});
       await toolsButton.click();
       const toolSheet=page.locator('.pkr-table-tools-dialog');
       await toolSheet.waitFor({state:'visible'});
       if(!await toolSheet.evaluate(el=>el.matches(':modal')))
         errors.push(size.name+' game controls must open in a top-layer dialog');
       if(!await toolSheet.getByRole('button',{name:/Add seat/i}).isVisible())
         errors.push(size.name+' seat controls inaccessible in game tools sheet');
       await toolSheet.getByRole('button',{name:'Close table controls'}).click();
       await toolSheet.waitFor({state:'detached'});
       await page.locator('#bankBar').click();
       if(!await page.locator('#bankPanel').evaluate(el=>el.classList.contains('open')))
         errors.push(size.name+' bank summary did not expand');
       await page.locator('#bankBar').click();
       await page.screenshot({path:path.join(output,size.name+'-approved-live-table.png'),fullPage:false});
     }

     // The old synthetic test missed a real regression: Insights/Schedule rendered
     // underneath the fixed desktop sidebar without causing horizontal overflow.
     if(size.width>800 && ['insights','schedule','room','install','game-detail'].includes(item.id)){
       const mainSelector=item.id==='room'?'.pkr-event':item.id==='install'?'.pkr-install-vnext':item.id==='game-detail'?'.pkr-game-detail':item.ready;
       const geometry=await page.evaluate(selector=>{
         const sidebar=document.querySelector('.pkr-primary-sidebar');
         const content=document.querySelector(selector);
         if(!sidebar||!content)return null;
         const side=sidebar.getBoundingClientRect(),main=content.getBoundingClientRect();
         return {sidebarRight:side.right,mainTop:main.top,mainLeft:main.left,mainRight:main.right,windowWidth:innerWidth};
       },mainSelector);
       if(!geometry)errors.push(size.name+' '+item.id+' missing sidebar/content for overlap test');
       else if(geometry.mainLeft<geometry.sidebarRight-3 || geometry.mainRight>geometry.windowWidth+1)
         errors.push(size.name+' '+item.id+' content clipped/overlaps fixed sidebar: '+JSON.stringify(geometry));
     }
     if(item.id==='room'){
       const state=await page.evaluate(()=>({
         hasGames:!!document.querySelector('[data-testid="private-club-games"]'),
         hasDuplicateDashboard:!!document.querySelector('.pkr-event .pkr-dual-root'),
         hasDuplicateTabs:!!document.querySelector('.pkr-event-tabs'),
         width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth
       }));
       if(!state.hasGames||state.hasDuplicateDashboard||state.hasDuplicateTabs)
         errors.push(size.name+' room navigation repeats Home: '+JSON.stringify(state));
       if(state.scrollWidth>state.width+6)errors.push(size.name+' room overflow: '+JSON.stringify(state));
     }
     if(item.id==='room'){
       // The redesigned game scheduler must expose the essentials immediately,
       // keep optional controls accessible, and never create a game just by opening.
       const openScheduler=page.locator('[data-workspace="games"] [data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]');
       if(!await openScheduler.isVisible())errors.push(size.name+' room create-game action unavailable');
       else{
         await openScheduler.click();
         const scheduler=page.getByRole('dialog',{name:'Schedule a game'});
         await scheduler.waitFor({state:'visible',timeout:5000});

          if(size.width<=700){
           const geo=await scheduler.evaluate(dialog=>{
            const r=dialog.getBoundingClientRect(),nav=document.querySelector('.pkr-universal-bottom-nav');
            return {top:r.top,bottom:r.bottom,viewport:innerHeight,
             navVisibility:nav?getComputedStyle(nav).visibility:'none',
             dialogOverflow:getComputedStyle(dialog.querySelector('.v5-schedule-drawer')||dialog).overflowY,drawerFits:!dialog.querySelector('.v5-schedule-drawer')||dialog.querySelector('.v5-schedule-drawer').scrollWidth<=dialog.querySelector('.v5-schedule-drawer').clientWidth+1};
           });
           if(geo.top < -1 || geo.bottom>geo.viewport+1 || geo.navVisibility!=='hidden'
              ||geo.dialogOverflow!=='auto'||!geo.drawerFits)
             errors.push(size.name+' scheduler obstructed on phone: '+JSON.stringify(geo));
          }

         const arrivalDetails=scheduler.locator('.pkr-create-game-details').first();
         if(await arrivalDetails.evaluate(node=>node.hasAttribute('open')))
           errors.push(size.name+' optional arrivals expanded before user request');
         await arrivalDetails.locator('summary').click();
         if(await scheduler.getByLabel('RSVP arrival time 1').count()!==1)
           errors.push(size.name+' editable RSVP arrival times missing');
         await scheduler.getByRole('button',{name:'Tournament',exact:true}).click();
         if(await scheduler.getByRole('button',{name:'Tournament',exact:true}).getAttribute('aria-pressed')!=='true')
           errors.push(size.name+' tournament format was not selected');
         await scheduler.getByRole('button',{name:'Close game scheduler'}).click();
         await scheduler.waitFor({state:'hidden',timeout:5000});
       }
     }
     // Verify the actual shared page canvas across the existing viewport matrix.
     const canvasSelectors={dashboard:'.pkr-app.pkr-dashboard',insights:'.pkr-vnext-insights',schedule:'.pkr-schedule-page',room:'.pkr-app.pkr-event','game-detail':'.pkr-app.pkr-game-detail',install:'.pkr-install-vnext'};
     if(canvasSelectors[item.id]){
       await page.locator('.pkr-primary-sidebar').waitFor({state:'attached'});
       const canvas=await page.locator(canvasSelectors[item.id]).first().evaluate(node=>{
         const s=getComputedStyle(node);
         return {colour:s.backgroundColor,image:s.backgroundImage,repeat:s.backgroundRepeat,attachment:s.backgroundAttachment,
          token:s.getPropertyValue('--pkr-private-flat-20261129-canvas').trim(),
          rootToken:getComputedStyle(document.documentElement).getPropertyValue('--pkr-private-flat-20261129-canvas').trim(),
          htmlMatches:document.documentElement.matches('html[data-pkr-personal-style="private-club"][data-pkr-personal-theme]:not(:has(#gameScreen))'),
          inline:node.getAttribute('style'),rootClass:document.documentElement.className,
          rootTheme:document.documentElement.dataset.pkrPersonalTheme};
       });
       if(canvas.colour!=='rgb(11, 13, 20)'||canvas.image!=='none')
         errors.push(size.name+' '+item.id+' must use PKR solid ink canvas: '+JSON.stringify(canvas));
     }
     if(item.id==='game-detail'){
       const summary=await page.locator('[data-pkr-v5-owned="game-detail"]').evaluate(el=>{
        const heading=el.querySelector('.page-head h1'),strip=el.querySelector('.summary-strip');
        const a=el.getBoundingClientRect(),h=heading.getBoundingClientRect(),b=strip.getBoundingClientRect(),s=getComputedStyle(heading);
        return {count:strip.children.length,heading:h.height,top:h.top,summary:b.top,width:a.width,scroll:el.scrollWidth,client:el.clientWidth,colour:s.color,font:s.fontFamily};
       });
       if(summary.count!==4||summary.heading<=0||summary.summary<summary.top||summary.scroll>summary.client+4||summary.colour!=='rgb(245, 245, 239)'||!/inter/i.test(summary.font))
         errors.push(size.name+' V5 game detail must preserve heading, four real summary records and viewport: '+JSON.stringify(summary));
     }
     if(item.id==='install'&&size.width>800){
       const card=await page.getByTestId('friendly-install-guide').locator('.pkr-setup-panel').first().boundingBox();
       const sidebar=await page.locator('.pkr-primary-sidebar').boundingBox();
       if(card&&sidebar&&card.x<sidebar.x+sidebar.width-1)errors.push(size.name+' install card hidden under sidebar');
     }
     if(['dashboard','insights'].includes(item.id)){
       const heroSelector=item.id==='dashboard'
         ?'.pkr-dual-hero':'.pkr-vnext-insights-top';
       const visual=await page.locator(heroSelector).evaluate(node=>{
         const s=getComputedStyle(node),r=node.getBoundingClientRect();
         return {width:r.width,height:r.height,background:s.backgroundImage,colour:s.backgroundColor,
           art:getComputedStyle(node,'::before').backgroundImage,border:s.borderTopColor,
           heading:node.querySelector('h3')?getComputedStyle(node.querySelector('h3')).color:'',
           overlays:['::before','::after'].map(p=>{const a=getComputedStyle(node,p);return {content:a.content,display:a.display,background:a.backgroundImage};})};
       });
       if(item.id==='insights'){
         if(visual.colour!=='rgb(21, 29, 46)'||visual.background!=='none')
           errors.push(size.name+' Insights must use solid Power Play navy header: '+JSON.stringify(visual));
         const insightsTheme=await page.locator('.pkr-vnext-insights').evaluate(node=>{
           const card=node.querySelector('.pkr-insights-kpi');
           return {background:getComputedStyle(node).backgroundColor,card:card?getComputedStyle(card).backgroundColor:null};
         });
         if(insightsTheme.background!=='rgb(11, 13, 20)'||insightsTheme.card!=='rgba(0, 0, 0, 0)')
           errors.push(size.name+' Insights rows must flow on a solid PKR ink canvas: '+JSON.stringify(insightsTheme));
       }else{
         if(visual.colour!=='rgb(21, 29, 46)'||visual.background!=='none'||
            visual.heading!=='rgb(255, 255, 255)'||visual.art!=='none'||
            !visual.overlays.every(p=>p.content==='none'&&p.display==='none'&&p.background==='none'))
           errors.push(size.name+' '+item.id+' hero or no-abstract-image contract regressed: '+JSON.stringify(visual));
       }
       if(visual.width<250||visual.height<140)
         errors.push(size.name+' '+item.id+' premium hero too small: '+JSON.stringify(visual));
     }
     if(['dashboard','room'].includes(item.id)){
        const props=page.locator('.pkr-casino-art-asset .pkr-casino-art-props');
        for(const prop of await props.all())if(await prop.isVisible())
         errors.push(size.name+' '+item.id+' old casino artwork is not allowed in the approved UI');
      }
      if(item.id==='dashboard'){
       const primary=await page.locator('.pkr-dual-hero .pkr-dual-gold-button').first().evaluate(el=>{
         const style=getComputedStyle(el),rect=el.getBoundingClientRect();
         return {image:style.backgroundImage,background:style.backgroundColor,color:style.color,height:rect.height,width:rect.width};
       });
       if(primary.image!=='none'||primary.background!=='rgb(199, 255, 58)'||primary.color!=='rgb(11, 13, 20)'||primary.height<44||primary.width<85)
         errors.push(size.name+' Full dashboard CTA should be sharp citron on ink: '+JSON.stringify(primary));
      }
     if(item.id==='dashboard'){
       const hostPhoto=page.locator('.pkr-dual-leader').filter({hasText:'Alex Morgan'}).locator('.pkr-dual-avatar img');
       const fallback=page.locator('.pkr-dual-leader').filter({hasText:'Jordan Lee'}).locator('.pkr-dual-avatar');
       if(await hostPhoto.count()!==1)errors.push(size.name+' dashboard missing room-member avatar_url');
       else {
         const details=await hostPhoto.evaluate(img=>({src:img.getAttribute('src'),fit:getComputedStyle(img).objectFit}));
         if(!details.src?.startsWith('data:image/svg+xml')||details.fit!=='cover')
           errors.push(size.name+' dashboard member avatar not displayed correctly: '+JSON.stringify(details));
       }
       if(await fallback.count()!==1 || (await fallback.textContent())?.trim()!=='JL'||await fallback.locator('img').count())
         errors.push(size.name+' dashboard member without an avatar lost its initials');
     }
     if(item.id==='dashboard'){
       const archivedToggle=page.getByRole('button',{name:'Show archived rooms (1)'});
       const archivedCard=page.locator('#pkr-archived-rooms .pkr-room-archived');
       if(await page.locator('#pkr-active-rooms .pkr-room-card').count()!==1)
         errors.push(size.name+' ended room appeared in the active list');
       if(await page.locator('#pkr-archived-rooms').count()!==0)
         errors.push(size.name+' archived section visible before opening');
       if(!await archivedToggle.isVisible())
         errors.push(size.name+' archived rooms toggle missing');
       else{
         await archivedToggle.click();
         if(await archivedCard.count()!==1 || !(await archivedCard.textContent())?.includes('Sunday Social Room'))
           errors.push(size.name+' archived room not available after expanding');
         if(size.width>800){
           // Reopening uses a mocked, host-authorised Worker route; no real D1 updates.
           const reopened=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/events/'+archivedRoom.id+'/reopen');
           await page.getByRole('button',{name:'Reopen poker room Sunday Social Room'}).click();
           const response=await reopened;
           if(!response.ok()||!(await response.json()).ok||archivedRoomStatus!=='active')
             throw Error(size.name+' synthetic reopen was not acknowledged');
           // Wait for React state instead of guessing network/render latency.
           // Require both active cards, the exact reopened room, and no archived section.
           await page.waitForFunction(()=>{
             const active=document.querySelector('#pkr-active-rooms');
             return active?.querySelectorAll('.pkr-room-card').length===2&&
               active.textContent.includes('Sunday Social Room')&&!document.querySelector('#pkr-archived-rooms');
           },null,{timeout:12000});
           if(await page.locator('#pkr-active-rooms .pkr-room-card').count()!==2 ||
              await page.locator('#pkr-archived-rooms').count()!==0)
             errors.push(size.name+' reopened room did not return to active list');
         }else{
           await page.getByRole('button',{name:'Hide archived rooms'}).click();
           if(await page.locator('#pkr-archived-rooms').count()!==0 ||
              await page.locator('#pkr-active-rooms .pkr-room-card').count()!==1)
             errors.push(size.name+' hiding archived rooms changed active list');
         }
       }
     }
     if(item.id==='dashboard'&&size.width<=700){
       const feature=page.locator('.pkr-mobile-featured');
       if(await feature.count() && !(await feature.isVisible()))errors.push(size.name+' mobile next-game feature hidden');
     }
     if(item.id==='insights'){

       if(size.width<=700){
        const top=await page.locator('.pkr-vnext-insights-top').evaluate(el=>{
         const header=document.querySelector('.pkr-primary-mobile-utility');
         const context=header;
         return {top:el.getBoundingClientRect().top,headerBottom:header?.getBoundingClientRect().bottom??null,contextBottom:context?.getBoundingClientRect().bottom??null,
           padding:getComputedStyle(document.querySelector('.pkr-insights-refresh')).paddingTop};
        });
        // Keep content close to the single header, including its safe-area inset.
        if(top.headerBottom===null||top.contextBottom===null||top.contextBottom<top.headerBottom||top.top<top.contextBottom-1||top.top>top.contextBottom+32)
          errors.push(size.name+' Insights heading overlaps the header or leaves an unexpected gap: '+JSON.stringify(top));
       }

       await page.locator('#pkr-insights-room').waitFor({state:'visible'});
       await page.locator('.pkr-insights-settle-tabs').waitFor({state:'visible'});
       if(await page.locator('.pkr-insights-kpis .pkr-insights-kpi').count()!==5)errors.push(size.name+' insights KPI count mismatch');
       // Owner-authorised paid historical transfers must count as paid, not as
       // an outstanding balance. No obsolete warning remains after the audit.
       // The summary and status controls arrive from independent synthetic API
       // calls. Inspect them after they have settled, not during a viewport change.
       await page.waitForFunction(()=>{
         const total=document.querySelector('[data-testid="current-outstanding"]')?.textContent?.trim();
         return total==='$75'&&document.querySelectorAll('.pkr-payment-status-select').length===2;
       },null,{timeout:10000}).catch(()=>{});
       const current=await page.getByTestId('current-outstanding').textContent();
       if(current?.trim()!=='$75')
        errors.push(size.name+' recorded paid history incorrectly included in outstanding: '+current);
       if(await page.getByTestId('legacy-settlement-notice').count())
        errors.push(size.name+' obsolete historical warning still visible');
       if(await page.locator('.pkr-payment-status-select').count()!==2)
        errors.push(size.name+' two synthetic payments should be available with recorded statuses');
       if(await page.getByLabel('Payment status for Historical Player A to Historical Player B').inputValue()!=='paid')
        errors.push(size.name+' owner-recorded paid historical transfer not shown as paid');
       if((await page.locator('.pkr-insights-payment-summary').count())&&
          (await page.locator('.pkr-insights-payment-summary').textContent())?.includes('Legacy'))
        errors.push(size.name+' old historical disclaimer still appears');

        // Regression: both sections must show ALL 14 synthetic players, not the first 8/10.
        await page.locator('.pkr-vnext-performance-row').first().waitFor({state:'visible',timeout:10000});
        if(await page.locator('.pkr-vnext-performance-row').count()!==leaders.length)
          errors.push(size.name+' net results truncated to fewer than '+leaders.length+' players');
        if(size.width<=700){
          if(await page.locator('.pkr-insights-player-mobile-row').count()!==leaders.length)
            errors.push(size.name+' mobile player performance truncated to fewer than '+leaders.length+' players');
          const first=page.locator('.pkr-insights-player-mobile-row').first();
          if(!await first.isVisible())errors.push(size.name+' mobile player performance invisible');
        }else{
          if(await page.locator('.pkr-insights-players tbody tr').count()!==leaders.length)
            errors.push(size.name+' desktop player performance truncated to fewer than '+leaders.length+' players');
        }
       await page.getByRole('tab',{name:'Player Balances'}).click();
       if(!await page.getByRole('tab',{name:'Player Balances'}).getAttribute('aria-selected').then(v=>v==='true'))errors.push(size.name+' settlement balances tab did not activate');
       await page.getByRole('tab',{name:'Who Pays Who'}).click();
       const settlement=page.locator('#pkr-settlement');
       if(!await settlement.isVisible())errors.push(size.name+' settlement centre disappeared');
       const paymentSelect=page.getByLabel('Payment status for Jordan Lee to Alex Morgan',{exact:true});
       if(await paymentSelect.count()){
         const prompts=[];
         const confirmCorrection=async dialog=>{
           prompts.push(dialog.type());
           if(dialog.type()==='prompt'){assert.match(dialog.message(),/reason/i);await dialog.accept(correctionReason);}
           else if(dialog.type()==='confirm'){assert(dialog.message().includes(correctionReason));await dialog.accept();}
           else {await dialog.dismiss();throw Error('Unexpected correction dialog');}
         };
         page.on('dialog',confirmCorrection);
         try{
           await paymentSelect.selectOption('paid');
           await settlement.getByText('Verified saved administrative correction.',{exact:true}).waitFor({state:'visible',timeout:12000});
           assert.equal(await paymentSelect.inputValue(),'paid');
           assert.deepEqual(prompts,['prompt','confirm']);
           assert.equal(correctionWrites,1);assert.equal(results.transfers[0].paid_at,past+60);
         }finally{page.off('dialog',confirmCorrection);}
       }else errors.push(size.name+' host cannot select payment status in Insights');
       if(size.width>800){
         const nav=page.locator('.pkr-primary-sidebar nav button');
         const settle=nav.getByText('Settle',{exact:true});
         if(await settle.count()){
           await settle.click();
           await page.waitForTimeout(180);
           const active=page.locator('.pkr-primary-sidebar nav button.active');
           if(await active.count()!==1||!(await active.first().textContent())?.includes('Settle'))
             errors.push(size.name+' Insights and Settle are highlighted together');
         }
       }
     }
     if(item.id==='rsvp'){
       const arrival=page.locator('.pkr-guest-options button').first();
       if(await arrival.count()){
         await arrival.click();
         const seatMap=page.locator('[data-pkr-v5-owned="rsvp-response"] .v5-seatplan');
         if(!await seatMap.isVisible())errors.push(size.name+' Approved RSVP seating grid missing');
         else if(await seatMap.locator('button').count()!==8)errors.push(size.name+' RSVP seat count is not based on game');
       }
       const choices=page.locator('.pkr-guest-options');
       // A landscape RSVP can hydrate its custom options after the shell paints.
       await choices.getByRole('button',{name:/May not come/}).waitFor({state:'visible',timeout:12000}).catch(()=>{});
       const maybe=choices.getByRole('button',{name:/May not come/});
       const out=choices.getByRole('button',{name:/Out/});
       const coming=choices.getByRole('button',{name:/Coming after work/});
       const found={maybe:await maybe.count(),out:await out.count(),coming:await coming.count()};
       if(found.maybe!==1||found.out!==1||found.coming!==1)
         errors.push(size.name+' host-configured RSVP labels are missing: '+JSON.stringify({
           found,visible:await choices.locator('button').allTextContents()
         }));
       else{
         await maybe.click();
         if(await page.locator('[data-pkr-v5-owned="rsvp-response"] .v5-seatplan').isVisible())
           errors.push(size.name+' Maybe incorrectly offered a reserved seat');
         await out.click();
         if(await page.locator('[data-pkr-v5-owned="rsvp-response"] .v5-seatplan').isVisible())
           errors.push(size.name+' Out incorrectly offered a reserved seat');
         await coming.click();
         if(!await page.locator('[data-pkr-v5-owned="rsvp-response"] .v5-seatplan').isVisible())
           errors.push(size.name+' a custom confirmed RSVP cannot choose a seat');
       }
       const settings=page.locator('#pkr-rsvp-settings');
       await settings.waitFor({state:'visible',timeout:10000}).catch(()=>
         errors.push(size.name+' host RSVP settings are not accessible'));
       if(await settings.count()){
         if(!await settings.getByLabel('RSVP response label maybe').isVisible())
           errors.push(size.name+' RSVP free-text reply editor is missing');
         const layout=await settings.evaluate(card=>{
           const rect=card.getBoundingClientRect();
           return {width:rect.width,right:rect.right,viewport:document.documentElement.clientWidth};
         });
         if(layout.right>layout.viewport+4)
           errors.push(size.name+' RSVP settings editor overflows the screen: '+JSON.stringify(layout));
       }
     }
     if(item.id==='live-table'){
       // Gameplay uses the entire viewport, without the global desktop sidebar or mobile bottom navigation.
       const navCount=await page.locator('.pkr-primary-sidebar,.pkr-primary-mobile-utility,.pkr-primary-bottom-nav').count();
       if(navCount!==0)errors.push(size.name+' live table includes '+navCount+' global navigation elements');
       const geometry=await page.locator('#gameScreen').evaluate(node=>{
         const r=node.getBoundingClientRect();
         return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight};
       });
       if(Math.abs(geometry.left)>2||Math.abs(geometry.top)>2||
          Math.abs(geometry.right-geometry.width)>2||Math.abs(geometry.bottom-geometry.height)>2)
         errors.push(size.name+' live table is not full-viewport: '+JSON.stringify(geometry));
       if(!await page.locator('#gameScreen #backBtn').isVisible())
         errors.push(size.name+' gameplay back-to-room control unavailable');
       const liveCanvas=await page.evaluate(()=>({body:getComputedStyle(document.body).backgroundColor,image:getComputedStyle(document.body).backgroundImage}));
       if(liveCanvas.body!=='rgb(8, 19, 36)'||liveCanvas.image!=='none')
         errors.push(size.name+' live-game page canvas changed: '+JSON.stringify(liveCanvas));
       const chrome=await page.locator('#gameScreen .topbar').evaluate(node=>getComputedStyle(node).backgroundColor);
       if(chrome!=='rgb(8, 19, 36)')errors.push(size.name+' live table header should use the approved Power Play navy surface: '+chrome);
       const share=page.locator('#gameScreen #publishBtn');
       if(!await share.isVisible())errors.push(size.name+' live game Share action is hidden');
       const shareColour=await share.evaluate(el=>getComputedStyle(el).color);
       if(shareColour!=='rgb(198, 215, 222)')
         errors.push(size.name+' live game Share action must use readable neutral text: '+shareColour);
       if(!await page.locator('#gameScreen #settleBtn').isVisible())errors.push(size.name+' live game settle action hidden');
       const settleColour=await page.locator('#gameScreen #settleBtn').evaluate(el=>getComputedStyle(el).backgroundColor);
       if(settleColour!=='rgb(255, 197, 61)')errors.push(size.name+' live game settle action must use Chip Gold: '+settleColour);
       const feltTheme=await page.locator('#tableFelt').evaluate(node=>{
         const s=getComputedStyle(node);
         const rail=getComputedStyle(document.querySelector('#tableOuter'));
         return {felt:s.backgroundImage,rail:rail.backgroundImage,railColour:rail.backgroundColor,
                 moneyFont:getComputedStyle(document.querySelector('#gameScreen #bbIn')).fontFamily,
                 legacyBankFont:getComputedStyle(document.querySelector('.bank-pill b')).fontFamily,
                 numericMatches:document.querySelectorAll('#gameScreen .bank-pill b').length,
                 feltWidth:node.getBoundingClientRect().width};
       });
       // Restored green felt and gold-rail gradients are an explicit visual
       // requirement; this strict assertion replaces the retired slate rail.
       if(!feltTheme.felt.includes('16, 132, 102')||!feltTheme.felt.includes('7, 94, 74')||
           !feltTheme.rail.includes('190, 147, 67')||!feltTheme.rail.includes('210, 163, 75'))
         errors.push(size.name+' live felt/gold rail does not match the approved casino table: '+JSON.stringify(feltTheme));
       if(!feltTheme.moneyFont.toLowerCase().includes('jetbrains mono')){
         let diagnostic='';
         if(size.name==='small-phone')diagnostic=JSON.stringify(await page.evaluate(()=>{
           const el=document.querySelector('#gameScreen #bbIn'),root=document.documentElement,cs=el&&getComputedStyle(el);
           const matched=[];let checked=0;
           const visit=rules=>{for(const rule of rules){
             if(rule.selectorText&&rule.style?.fontFamily){
               checked++;
               try{if(el?.matches(rule.selectorText))matched.push({selector:rule.selectorText.slice(0,160),font:rule.style.fontFamily,important:rule.style.getPropertyPriority('font-family')});}catch{}
             }
             if(rule.cssRules)try{visit(rule.cssRules)}catch{}
           }};
           for(const sheet of document.styleSheets)try{visit(sheet.cssRules)}catch{}
           return {rootClass:root.className,rootMatches:root.matches('html.pkr-game-night.pkr-chip-club'),
             el:el?.outerHTML?.slice(0,250),bankBarClass:el?.closest('#bankBar')?.className,
             inline:el?.getAttribute('style'),font:cs?.fontFamily,variable:cs?.getPropertyValue('--font-num'),
             matches:matched.slice(-22),ruleCount:checked};
         }));
         errors.push(size.name+' bank amounts do not use the bundled JetBrains Mono font: '+feltTheme.moneyFont+' '+diagnostic);
       }

       if(size.width<=700){
         const clipped=await page.locator('#gameScreen .seat-label').evaluateAll(nodes=>
           nodes.filter(node=>{const r=node.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1;}).length
         );
         if(clipped)errors.push(size.name+' '+clipped+' live game seat labels clipped outside viewport');
       }
       if(size.width>800){
         await page.waitForFunction(()=>{
           const felt=document.querySelector('#tableFelt');
           return felt&&felt.getBoundingClientRect().width>100;
         },{timeout:10000});
         const table=await page.locator('#tableFelt').evaluate(node=>{
           const r=node.getBoundingClientRect();
           return {width:r.width,height:r.height,wide:document.querySelector('#gameScreen')?.classList.contains('pkr-wide-table')};
         });
         if(!table.wide||table.width<=table.height)errors.push(size.name+' live table did not change to wide oval: '+JSON.stringify(table));
       }
     }
     if(item.id==='schedule'){
       // Await the synthetic asynchronous game-list fetch before testing filters.
       await page.waitForFunction(()=>{
         const summary=document.querySelector('.pkr-schedule-counts')?.textContent||'';
         const loading=document.querySelector('.pkr-schedule-empty[role="status"]')?.textContent||'';
         return !loading.includes('Loading your poker nights') && summary.includes('1 unfinished');
       },null,{timeout:15000});
       const liveCount=await page.locator('.pkr-schedule-counts').textContent();
       if(liveCount&&!liveCount.includes('0 live now'))
         errors.push(size.name+' historical unfinished game counted as live');
       await page.getByLabel('Filter by game status').selectOption('unfinished');
       try {
         await page.getByText('Unfinished',{exact:true}).first().waitFor({state:'visible',timeout:5000});
       } catch {
         errors.push(size.name+' unfinished game not discoverable via Schedule');
       }
       await page.getByLabel('Filter by game status').selectOption('all');
     }
     if(item.id==='room'&&size.width<=700){
      if(await page.locator('.pkr-event-tabs').count())
        errors.push(size.name+' old sticky room tabs are still rendered');
     }
     if(item.id==='room'&&size.width<=800){
       const nav=page.getByRole('navigation',{name:/main navigation|Player navigation/});
       for(const label of ['Home','Games','Players','Results','Payments']){
         if(!await page.locator('.pkr-universal-bottom-nav').getByRole('button',{name:label,exact:true}).isVisible())
           errors.push(size.name+' '+label+' is hidden from the five-area mobile navigation');
       }
       if(await page.locator('.pkr-universal-bottom-nav').getByRole('button',{name:'More'}).count())
         errors.push(size.name+' core features remain hidden in More');
     }
     if(item.id==='room'){
       const nav=size.width>800?page.locator('.pkr-primary-sidebar nav'):page.locator('.pkr-primary-bottom-nav');
       await page.locator('[data-testid="private-club-games"]').waitFor({state:'visible'});
       if(size.width<=740){
        const geometry=await page.locator('[data-workspace="games"] [data-pkr-workspace-heading]').evaluate(stage=>{
          const copy=stage.firstElementChild,title=copy?.querySelector('h1');
          const filters=stage.parentElement.querySelectorAll('.pkr-ed-game-navigation button');
          const box=stage.getBoundingClientRect(),text=copy?.getBoundingClientRect();
          return {height:box.height,width:box.width,copyWidth:text?.width,copyRight:text?.right,
           stageRight:box.right,duplicates:stage.querySelectorAll('.pkr-cf-hero-metrics button').length,
           filters:filters.length,counts:[...filters].map(b=>b.querySelector('small')?.textContent),
           title:title?.textContent,fontSize:parseFloat(getComputedStyle(title).fontSize),
           blue:getComputedStyle(stage).backgroundColor};
        });
        if(!geometry||geometry.duplicates!==0||geometry.filters!==4||
           geometry.title!=='Games'||geometry.fontSize<(size.width<=360?28:29)||geometry.fontSize>48.1||
           geometry.blue!=='rgba(0, 0, 0, 0)'||geometry.width<220||geometry.height>260||geometry.copyWidth<90||
           geometry.copyRight>geometry.stageRight+3)
          errors.push(size.name+' Approved PKR Games hero/metric layout collapsed: '+JSON.stringify(geometry));
       }

       // The approved Games surface uses actual host tools on game tickets and a
       // visible RSVP/sharing shortcut, not the retired casino sub-tab ribbon.
       const schedule=page.locator('[data-workspace="games"] [data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]');
       if(!await schedule.isVisible())errors.push(size.name+' Game scheduler is not accessible from Games');
       const sharing=page.getByRole('navigation',{name:'Games sections',exact:true}).getByRole('button',{name:'RSVPs & Sharing',exact:true});
       if(!await sharing.isVisible())errors.push(size.name+' The approved Games screen hides RSVP/share workspace');
       else{
        await sharing.click();
        await page.getByTestId('game-night-hub').waitFor({state:'visible',timeout:10000});
        if(new URL(page.url()).searchParams.get('tab')!=='night')
         errors.push(size.name+' RSVP sharing workspace did not open');
        await page.getByRole('heading',{name:'Game invitation',exact:true})
         .waitFor({state:'visible',timeout:12000}).catch(()=>
          errors.push(size.name+' Current RSVP/WhatsApp sharing workspace did not render'));
       }
       await nav.getByRole('button',{name:'Players',exact:true}).click();
       await page.locator('[data-testid="private-club-players"]').waitFor({state:'visible'});
       if(size.width<=740){
        await page.getByTestId('member-roster').waitFor({state:'visible'});
        const playerHero=await page.locator('[data-testid="private-club-players"]').evaluate(stage=>{
         const title=stage.querySelector('h1'),roster=document.querySelector('[data-testid="member-roster"]'),count=roster?.querySelector('[data-pkr-members-count]');
         const r=stage.getBoundingClientRect();
         return {height:r.height,width:r.width,titleWidth:title?.getBoundingClientRect().width,
          titleRight:title?.getBoundingClientRect().right,stageRight:r.right,
          title:title?.textContent,fontSize:parseFloat(getComputedStyle(title).fontSize),memberCount:count?.textContent,rows:roster?.querySelectorAll('[data-pkr-member-row]').length};
        });
        if(!playerHero||playerHero.height>350||playerHero.width<220||
           !playerHero.memberCount?.match(/^\d+ profiles\b/)||Number.parseInt(playerHero.memberCount,10)!==playerHero.rows||playerHero.title!=='Players'||playerHero.fontSize<(size.width<=360?28:29)||playerHero.fontSize>48.1||playerHero.titleRight>playerHero.stageRight+3)
          errors.push(size.name+' Approved PKR Player hero collapsed: '+JSON.stringify(playerHero));
       }

       if(new URL(page.url()).searchParams.get('tab')!=='members')
         errors.push(size.name+' Players tab did not open the member roster');
       if(await page.getByLabel('Member notification registrations').count())
         errors.push(size.name+' settings are still in Players');
       const inviteChoice=page.getByRole('button',{name:'Invitations',exact:true});
       await inviteChoice.click();
       if(!await page.locator('[data-testid="member-invite"]').isVisible())
         errors.push(size.name+' private invitations missing from Players');
       if(await page.locator('[data-testid="member-roster"]').isVisible())
         errors.push(size.name+' invitation area did not hide the player roster');
       await page.getByRole('button',{name:'Directory',exact:true}).click();
       await page.locator('[data-testid="member-roster"]').waitFor({state:'visible'});
       if(size.width>800){
         await page.getByRole('button',{name:'+ Invite Member by Mobile'}).click();
         await page.getByLabel('WhatsApp mobile number').waitFor({state:'visible',timeout:5000});
         await page.getByRole('button',{name:'Close invitation'}).click();
         await page.getByRole('button',{name:'Directory',exact:true}).click();
         await page.locator('[data-testid="member-roster"]').waitFor({state:'visible'});
       }
       const search=page.locator('#pkr-member-search');
       if(await search.count()){
         await search.fill('Jordan');
         const roster=page.locator('[data-testid="member-roster"]');
         if(!await roster.getByText('Jordan Lee').isVisible())
           errors.push(size.name+' player search missing Jordan');
         await search.fill('');
       }
       const delayedInitialResults=size.name==='landscape-phone'?holdResultsResponse():null;
       try{
         await nav.getByRole('button',{name:'Results',exact:true}).click();
         await page.locator('[data-testid="private-club-results"]').waitFor({state:'visible',timeout:12000});
         if(delayedInitialResults){
           await delayedInitialResults.requested;
           await page.locator('.pkr-results-page[aria-busy="true"]').waitFor({state:'visible'});
           // Model browser restoration after the initial mount/paint while saved
           // results are still loading. No user input should cancel the reset.
           await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
             window.scrollTo({top:140,behavior:'instant'});resolve();
           }))));
           await page.waitForFunction(()=>window.scrollY>24,null,{timeout:3000});
         }
       }finally{delayedInitialResults?.release();}
       await page.locator('.pkr-results-page[aria-busy="false"]').waitFor({state:'visible',timeout:15000});
       await page.locator('[data-pkr-results-player]').first().waitFor({state:'visible',timeout:15000});
        await page.waitForTimeout(180);
        const resultsLanding=await page.evaluate(()=>{
          // Measure the visible heading: the legacy Results hero remains mounted but is hidden in the new theme.
          const heading=[...document.querySelectorAll('.pkr-results-page h1')].find(el=>{
            const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(el).visibility!=='hidden';
          });
          const utility=document.querySelector('.pkr-primary-mobile-utility');
          return {scrollY:window.scrollY,headingTop:heading?.getBoundingClientRect().top??null,
            headerBottom:utility&&getComputedStyle(utility).display!=='none'?utility.getBoundingClientRect().bottom:0};
        });
        if(resultsLanding.scrollY>24||resultsLanding.headingTop===null||
           resultsLanding.headingTop<resultsLanding.headerBottom-1)
          errors.push(size.name+' Results opened mid-page instead of at the header: '+JSON.stringify(resultsLanding));

        if(size.name==='landscape-phone'){
          // A deliberate user scroll during the same delayed load must win.
          const userScrolledResults=holdResultsResponse();
          try{
            await page.reload({waitUntil:'domcontentloaded'});
            await userScrolledResults.requested;
            await page.locator('.pkr-results-page[aria-busy="true"]').waitFor({state:'visible'});
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            await page.mouse.move(size.width/2,size.height/2);
            await page.mouse.wheel(0,140);
            await page.waitForFunction(()=>window.scrollY>24,null,{timeout:3000});
          }finally{userScrolledResults.release();}
          await page.locator('.pkr-results-page[aria-busy="false"]').waitFor({state:'visible',timeout:15000});
          await page.locator('[data-pkr-results-player]').first().waitFor({state:'visible',timeout:15000});
          await page.waitForTimeout(180);
          if(await page.evaluate(()=>window.scrollY)<=24)
            errors.push(size.name+' loaded Results overrode the user scroll');
          // Keep exercising the existing section action and its top reset.
          await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Standings'}).click();
          await page.waitForFunction(()=>window.scrollY<=24,null,{timeout:3000});
        }

        if(size.name!=='landscape-phone'){
          if(await page.locator('[data-pkr-results-player]').count()!==Math.min(5,leaders.length))errors.push(size.name+' Command Centre overview lost leading players');
          await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Standings',exact:true}).click();
        }
        if(await page.locator('[data-pkr-results-player]').count()!==leaders.length)
          errors.push(size.name+' Command Centre lost ledger players');
        const resultsPaint=await page.locator('[data-testid="private-club-results"]').evaluate(node=>{
         const title=node.querySelector('h1'),r=node.getBoundingClientRect();
         return {surface:getComputedStyle(node).backgroundColor,
          ink:title?getComputedStyle(title).color:null,
          width:r.width,height:r.height,headline:title?.textContent||'',
          podium:node.querySelectorAll('.pkr-pc-results-rank').length};
        });
        if(resultsPaint.surface!=='rgba(0, 0, 0, 0)'||
           resultsPaint.ink!=='rgb(245, 245, 239)'||
           resultsPaint.headline.trim()!=='Results'||resultsPaint.width<240||resultsPaint.podium!==0)
          errors.push(size.name+' Approved PKR Results hero lost its design: '+JSON.stringify(resultsPaint));

       if(await page.getByRole('region',{name:'Club leaderboard',exact:true}).count()!==1)
          errors.push(size.name+' Command Centre must render one unified player ledger');
         await page.screenshot({path:path.join(output,size.name+'-results-command-first-screen.png'),fullPage:false});
         await page.screenshot({path:path.join(output,size.name+'-results-command.png'),fullPage:true});
        if(size.width<=800){
          await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
          await page.waitForTimeout(120);
          const spacing=await page.evaluate(()=>{
            const nav=document.querySelector('.pkr-primary-bottom-nav');
            const last=document.querySelector('[data-pkr-results-player]:last-child');
            if(!nav||!last)return null;
            const nr=nav.getBoundingClientRect(),rr=last.getBoundingClientRect();
            return {navTop:nr.top,rowBottom:rr.bottom,
             scrollWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth};
          });
          if(!spacing||spacing.rowBottom>spacing.navTop-5)
            errors.push(size.name+' last Results row obscured by bottom tabs: '+JSON.stringify(spacing));
          if(spacing&&spacing.scrollWidth>spacing.viewportWidth+4)
            errors.push(size.name+' Results standings overflow horizontally');
           await page.screenshot({path:path.join(output,size.name+'-results-command-last-row.png'),fullPage:false});
        }
        if(!await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'History'}).isVisible())
         errors.push(size.name+' Results is missing History');
       await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'History'}).click();
       await page.locator('.pkr-results-history-card').first().waitFor({state:'visible'});
       if(!await page.locator('.pkr-results-history-view .pkr-results-section-head').isVisible())
         errors.push(size.name+' History uses a different heading structure');
       const sessionCards=await page.locator('.pkr-results-history-card').count();
       if(sessionCards!==1)errors.push(size.name+' settled session history cards missing: '+sessionCards);
       const historyCard=page.locator('.pkr-results-history-card').first();
       if(!await historyCard.getByRole('button',{name:/View results/}).isVisible())
         errors.push(size.name+' History lost saved results deep link');
       await historyCard.locator('summary').click();
       if(!await historyCard.getByRole('button',{name:/Share in WhatsApp/}).isVisible()||
          !await historyCard.getByRole('button',{name:'Results image'}).isVisible())
         errors.push(size.name+' History sharing and image actions not visible');
       const historyGeometry=await historyCard.evaluate(card=>{
         const r=card.getBoundingClientRect();
         return {left:r.left,right:r.right,scroll:document.documentElement.scrollWidth,
           viewport:document.documentElement.clientWidth};
       });
       if(historyGeometry.left<0||historyGeometry.right>historyGeometry.viewport+4||
          historyGeometry.scroll>historyGeometry.viewport+4)
         errors.push(size.name+' Results History card clipped: '+JSON.stringify(historyGeometry));
       await page.screenshot({path:path.join(output,size.name+'-results-command-history.png'),fullPage:false});
       await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Insights'}).click();
       await page.locator('.pkr-results-net-row').first().waitFor({state:'visible',timeout:10000});
       const bars=await page.locator('.pkr-results-net-row').count();
       if(!await page.locator('.pkr-results-insights-view .pkr-results-section-head').isVisible()||
          await page.locator('.pkr-results-insight-kpi').count()!==3||
          !await page.locator('.pkr-results-trend-panel').isVisible())
         errors.push(size.name+' Results Insights does not match shared dashboard');
       const zeroLine=await page.locator('.pkr-results-net-track').first().evaluate(node=>{
         const style=getComputedStyle(node,'::after');
         return {content:style.content,left:style.left};
       });
       if(zeroLine.content==='none'||!zeroLine.left)
         errors.push(size.name+' Insights graph lost the central zero axis');
       await page.screenshot({path:path.join(output,size.name+'-results-command-insights.png'),fullPage:false});
       const gains=await page.locator('.pkr-results-net-track i.gain').count();
       const losses=await page.locator('.pkr-results-net-track i.loss').count();
       if(bars!==leaders.length||!gains||!losses)
         errors.push(size.name+' Results Insights lost red/green player graphs: '+JSON.stringify({bars,gains,losses}));
       if(size.width<=800){
         const graph=await page.locator('.pkr-results-net-row').first().evaluate(row=>{
           const style=getComputedStyle(row),person=row.querySelector('.pkr-results-net-person')?.getBoundingClientRect(),
             track=row.querySelector('.pkr-results-net-track')?.getBoundingClientRect();
           return {display:style.display,nameWidth:person?.width,trackWidth:track?.width,
             scrollWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth};
         });
         if(!graph||graph.display!=='grid'||graph.nameWidth<70||graph.trackWidth<30||
             graph.scrollWidth>graph.viewportWidth+4)
           errors.push(size.name+' Results Insights bars not responsive: '+JSON.stringify(graph));
         await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
         const lastGraph=await page.locator('.pkr-results-net-row').last().evaluate(row=>{
           const nav=document.querySelector('.pkr-primary-bottom-nav');
           return {rowBottom:row.getBoundingClientRect().bottom,navTop:nav&&getComputedStyle(nav).display!=='none'?nav.getBoundingClientRect().top:innerHeight};
         });
         if(lastGraph.rowBottom>lastGraph.navTop-5)
           errors.push(size.name+' last Insights graph row hidden by navigation: '+JSON.stringify(lastGraph));
       }
       await nav.getByRole('button',{name:'Payments',exact:true}).click();
       await page.getByRole('button',{name:'Club payments',exact:true}).click();
       await page.getByRole('group',{name:'Payment scope'}).getByRole('button',{name:'Club payments',exact:true,pressed:true}).waitFor();
       const paymentSections=page.getByRole('navigation',{name:'Payment sections'});
       await paymentSections.getByRole('button',{name:'Reconciliation',exact:true}).click();
       await page.waitForURL(url=>url.pathname==='/payments'&&url.searchParams.get('paymentSection')==='reconciliation');
       await paymentSections.getByRole('button',{name:'Reconciliation',exact:true,pressed:true}).waitFor();
       const reconciliation=page.locator('[data-payment-section="reconciliation"] .hub-reconciliation');
       await reconciliation.waitFor({state:'visible'});
       await page.locator('#pkr-settlement').waitFor({state:'visible'});
       await reconciliation.getByRole('button',{name:/Send private reminders/}).waitFor({state:'visible'});
       await reconciliation.getByRole('button',{name:/Automatic 24-hour reminders/}).waitFor({state:'visible'});
       if(size.width<=740){
         const paymentStage=await page.locator('.pkr-payment-hub').evaluate(stage=>{
          const rect=stage.getBoundingClientRect(),summary=stage.querySelector('.hub-summary').getBoundingClientRect();
          const heading=stage.querySelector('.hub-heading').getBoundingClientRect();
          const tabs=[...stage.querySelectorAll('.hub-tabs button')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height}});
          return {width:rect.width,right:rect.right,heading:heading.width,summary:summary.width,scroll:stage.scrollWidth,client:stage.clientWidth,tabs};
         });
         if(paymentStage.heading<175||paymentStage.summary<175||paymentStage.scroll>paymentStage.client+4||
             paymentStage.tabs.some(t=>t.height<44||t.left<0||t.right>paymentStage.right+2))
           errors.push(size.name+' Payments workspace clipped: '+JSON.stringify(paymentStage));

       }
       await page.goto(BASE+'/account#settings-notifications',{waitUntil:'domcontentloaded'});
       await page.getByRole('heading',{name:'Device & club alerts'}).waitFor({state:'visible',timeout:12000});
       await page.getByRole('heading',{name:'Sounds & accessibility'}).waitFor();
     }
     // Preserve the legacy Standings link alongside the new Results area.
     if(item.id==='room'){
      await page.goto(BASE+'/events/test-room?tab=leaderboard',{waitUntil:'domcontentloaded'});
      await page.locator('[data-pkr-v5-owned="room-standings"]').waitFor({state:'visible',timeout:5000});
      if(await page.locator('[data-pkr-v5-owned="room-standings"] .leader-row').count()!==leaders.length)
        errors.push(size.name+' Standings did not show every synthetic player');
      const playerSearch=page.getByLabel('Search standings by player name');
      await playerSearch.fill('Jordan');
      if(await page.locator('[data-pkr-v5-owned="room-standings"] .leader-row').count()!==1)
        errors.push(size.name+' Standings search did not filter players');
      await playerSearch.fill('');
      await page.getByLabel('Sort player standings').selectOption('average');
      // Regression: player buttons must OPEN the profile, not just set internal state.
      await page.locator('[data-pkr-v5-owned="room-standings"] .leader-row').first().click();
      const profile=page.locator('[data-workspace="player-profile"]');
      await profile.getByRole('heading',{level:1}).waitFor({state:'visible',timeout:15000});
      if(!await profile.getByRole('heading',{name:'Alex Morgan',exact:true}).count())
        errors.push(size.name+' Standings player profile shows the wrong player');
      await profile.getByRole('button',{name:'Game history',exact:true}).click();
      await profile.getByRole('button',{name:/View underlying records: .*original game history/}).click();
      const dialog=page.locator('dialog.pkr-record-dialog[open]');await dialog.waitFor();
      await page.screenshot({path:path.join(output,size.name+'-player-history.png'),fullPage:false});
      await dialog.getByRole('button',{name:'Close record details'}).click();
      await dialog.waitFor({state:'detached'});
      await page.goto(BASE+'/events/test-room?tab=leaderboard',{waitUntil:'domcontentloaded'});
      await page.locator('[data-pkr-v5-owned="room-standings"] .leader-row').first().click();
      await profile.getByRole('heading',{level:1}).waitFor();
      await profile.getByRole('button',{name:'Game history',exact:true}).click();
      await profile.getByRole('button',{name:/View underlying records: .*original game history/}).click();
      await dialog.waitFor();
      await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
      await page.screenshot({path:path.join(output,size.name+'-standings.png'),fullPage:false});
     }
     // Interactions may scroll the page: capture consistently at its top.
     if(item.id!=='live-table')await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
     if(size.width>800&&['dashboard','insights','schedule','room','game-detail','install'].includes(item.id)){
       const number=await page.locator('.pkr-primary-sidebar nav button.active').count();
       if(number!==(item.id==='install'?0:1))errors.push(size.name+' '+item.id+' has '+number+' selected sidebar items');
     }
     if(item.id!=='dashboard') await page.screenshot({path:path.join(output,size.name+'-'+item.id+'.png'),fullPage:false});
    }catch(e){errors.push(size.name+' '+item.id+': '+(e?.message||e));}
   }
   await context.close();
  }
 }finally{await browser.close();}
 if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}
 else console.log('PKR public/PWA and synthetic-authenticated viewport checks passed for '+sizes.length+' device sizes.');
}
test().catch(e=>{console.error(e);process.exitCode=1});
