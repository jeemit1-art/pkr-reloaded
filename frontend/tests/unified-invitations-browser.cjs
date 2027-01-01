'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const {BASE,API,room,upcoming,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const token='a'.repeat(64),game={id:upcoming.id,event_id:room.id,club:room.name,scheduled_at:Math.floor(Date.now()/1000)+7200,status:'scheduled',location:'Private game location',seats:9};
const out='artifacts/unified-invitations';fs.mkdirSync(out,{recursive:true});
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch({headless:true});try{for(const width of [390,1440]){
 const fixture=createFixture();fixture.state.role='host';let mine=null,accepted=false,requested=false,created=false,capabilityEnabled=true,guestView=false,creates=0,claims=0,decisions=0,rsvpWrites=0;const disabledReads=[];
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',locale:'en-AU'});
 await context.addInitScript(({stored,origin})=>{if(location.origin!==origin)return;Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club')},{stored:initialStorage,origin:BASE});
 await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
  const send=(body,status=200)=>route.fulfill({status,headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},contentType:'application/json',body:JSON.stringify(body)});
  if(req.method()==='OPTIONS')return send({});
  const p=url.pathname.replace(/^\/invitations\/v1/,'');const isInvite=url.pathname.startsWith('/invitations/v1/');
  if(isInvite){
   const item={id:'test-invite',event_id:room.id,game_id:game.id,club:room.name,scope:'game',role:'member',audience:'phone',recipient:'Fixture New Player',scheduled_at:game.scheduled_at,expires_at:game.scheduled_at,state:accepted?'accepted':'active',accepted:accepted?1:0,max_uses:1,share_count:0,created_at:game.scheduled_at-7200};
   if(p==='/capabilities')return send({enabled:capabilityEnabled});
   if(!capabilityEnabled){disabledReads.push(req.method()+' '+p);return send({error:'Invitation service disabled'},503);}
   if(p==='/clubs/'+room.id&&req.method()==='GET'){assert.equal(guestView,false);return send({event_id:room.id,club:room.name,items:created?[item]:[],members:[],games:[game],claims:requested?[{invitation_id:item.id,user_id:'fixture-guest',status:accepted?'accepted':'pending',player:'Fixture Guest',email:'fixture@example.invalid',scope:'game',game_id:game.id,recipient_name:'Fixture New Player'}]:[],activity:[],attendance:[],unlinked:[],guest_accounts:[],phone_claims:[]});}
   if(p==='/clubs/'+room.id&&req.method()==='POST'){const b=req.postDataJSON().invitations[0];assert.equal(b.scope,'game');assert.equal(b.game_id,game.id);assert.equal(b.audience,'phone');assert.equal(b.role,'member');assert.equal(guestView,false);assert.equal(b.recipient_name,'Fixture New Player');assert.equal(b.phone,'0412345678');assert.equal(typeof b.request_id,'string');created=true;creates++;const link='https://staging.mypkr.app/invitations/accept/'+token;return send({results:[{ok:true,request_id:b.request_id,invitation:item,url:link,message:'Private game invitation',whatsapp_url:'https://wa.me/?text='+encodeURIComponent(link)}]},201)}
   if(p==='/preview/'+token)return send({club:room.name,scope:'game',scheduled_at:game.scheduled_at,state:accepted?'accepted':'active',expires_at:game.scheduled_at,requires_sign_in:false,phone_claim_supported:true,approval_required:true});
   if(p==='/claim/'+token){assert.equal(guestView,true);assert.equal(created,true);if(req.method()==='POST'){assert.deepEqual(req.postDataJSON().review,{viewer_id:'fixture-guest',invitation_id:item.id});requested=true;claims++;}const access=accepted?{event_id:room.id,game_id:game.id,game_access:true,club_access:false,role:'guest',destination:'game'}:null;return send({status:accepted?'accepted':requested?'pending':'not_requested',viewer_id:'fixture-guest',invitation:item,existing_access:access,access})}
   if(p==='/clubs/'+room.id+'/'+item.id+'/decide'&&req.method()==='POST'){assert.equal(guestView,false);assert(requested&&!accepted);assert.deepEqual(req.postDataJSON(),{user_id:'fixture-guest',approve:true});decisions++;accepted=true;return send({ok:true,status:'accepted'});}
   if(p==='/games/'+game.id+'/rsvp'){assert(guestView&&accepted,'Guest RSVP requires approved game access');const b=req.postDataJSON();assert.equal(b.arrival_option,'19:00');assert.equal(b.seat_number,2);mine={id:'saved-rsvp',display_name:'Fixture Guest',status:'yes',arrival_option:'19:00',seat_number:2};rsvpWrites++;return route.abort()}
   if(p==='/games/'+game.id){if(!guestView||!accepted)return send({error:'No game access'},404);return send({game,club_access:false,choices:[{value:'19:00',label:'19:00',status:'yes'},{value:'not-coming',label:'Not coming',status:'no'}],mine,available:7,occupied:[1],waitlist:null,result:null,transfers:[]});}
   if(p==='/my-games')return send({viewer_id:guestView?'fixture-guest':fixture.resolve(new URL(API+'/auth/me'),'GET',null).id,games:[]});if(p==='/my-invitations')return send({items:[]});
   return send({error:'Unsupported invitation fixture'},404);
  }
  // Keep the original host fixture identity during the club page.
  if(url.pathname==='/auth/me'&&guestView)return send({id:'fixture-guest',name:'Fixture Guest',email:'fixture@example.invalid'});
  if(url.pathname==='/events/'+room.id+'/approval-queue'&&!guestView){const at=Math.floor(Date.now()/1000),requests=requested&&!accepted?[{id:'account:test-invite:fixture-guest',source:'account',event_id:room.id,request_id:'fixture-guest',invitation_id:'test-invite',account_id:'fixture-guest',contact_id:null,name:'Fixture Guest',expected_member:'Fixture New Player',phone:null,scope:'game',game_id:game.id,role:'member',requested_at:game.scheduled_at-7200,recovery:false,rejoin:false,expires_at:game.scheduled_at,state:'pending'}]:[];return send({event_id:room.id,viewer_id:fixture.resolve(new URL(API+'/auth/me'),'GET',null).id,checked_at:at,sources:{legacy_phone:true,unified:capabilityEnabled},requests,count:requests.length});}
  try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=members&view=invite',{waitUntil:'domcontentloaded'});
  const centre=page.getByTestId('unified-invitation-centre');await centre.waitFor();
  await centre.getByRole('button',{name:/One game only/}).click();await centre.getByLabel('Recipient type').selectOption('phone');
  await centre.getByLabel('Player name').fill('Fixture New Player');await centre.getByLabel('WhatsApp mobile').fill('0412345678');
  page.once('dialog',async d=>{assert.match(d.message(),/Review invitation:.*One selected game/);await d.dismiss()});await centre.getByRole('button',{name:'Create invitation',exact:true}).click();assert.equal(creates,0,'Cancelled review must not create an invitation');assert.equal(await centre.getByLabel('Invitation link').count(),0);
  page.once('dialog',d=>d.accept());await centre.getByRole('button',{name:'Create invitation',exact:true}).click();await centre.getByLabel('Invitation link').waitFor();assert.equal(creates,1);
  await centre.getByRole('button',{name:'QR code',exact:true}).click();await centre.getByRole('img',{name:'Scan private invitation link'}).waitFor();
  assert(created);await page.screenshot({path:out+'/'+engine.name()+'-'+width+'-host.png',fullPage:true});
  guestView=true;await page.goto(BASE+'/invitations/accept/'+token,{waitUntil:'domcontentloaded'});
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Request approval',exact:true}).click();
  await page.getByText('Awaiting host approval',{exact:true}).waitFor();assert.equal(claims,1);assert.equal(accepted,false);assert.equal(await page.getByRole('button',{name:'Open game & RSVP',exact:true}).count(),0);
  guestView=false;await page.goto(BASE+'/events/'+room.id+'?tab=members&view=requests',{waitUntil:'domcontentloaded'});
  const queue=page.getByTestId('member-approvals');await queue.getByText('Fixture Guest',{exact:true}).waitFor();await queue.getByText(/This game only \(no club membership\)/).waitFor();
  page.once('dialog',d=>d.accept());await queue.getByRole('button',{name:'Approve',exact:true}).click();await page.getByText(/Approval recorded\. The recipient can reopen/).waitFor();assert.equal(decisions,1);assert.equal(accepted,true);await queue.waitFor({state:'hidden'});
  guestView=true;await page.goto(BASE+'/invitations/accept/'+token,{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Open game & RSVP',exact:true}).click();
  const guest=page.getByTestId('invited-game');await guest.getByText('Private game location').waitFor();
  await guest.getByRole('button',{name:'19:00',exact:true}).click();assert(await guest.getByRole('button',{name:'1',exact:true}).isDisabled());
  await guest.getByRole('button',{name:'2',exact:true}).click();await guest.getByRole('button',{name:'Save RSVP',exact:true}).click();
  await guest.getByText('Your RSVP is saved to your PKR account.').waitFor();assert.equal(rsvpWrites,1);
  await guest.getByRole('button',{name:'Save RSVP',exact:true}).click();await guest.getByText('Your RSVP is saved to your PKR account.').waitFor();assert.equal(rsvpWrites,1,'Rechecking saved RSVP must not send another write');
  const oldViewport=page.viewportSize();for(const viewport of [{width:320,height:568},{width:768,height:1024},{width:1024,height:768}]){await page.setViewportSize(viewport);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert(await guest.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Invited game fits '+viewport.width);await guest.getByRole('button',{name:'Save RSVP',exact:true}).click({trial:true});await guest.getByRole('button',{name:'Refresh game',exact:true}).click({trial:true});}await page.setViewportSize(oldViewport);
  assert.equal(await guest.getByRole('link',{name:'Open full club game'}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=4),true);assert.deepEqual(errors,[]);
  await page.screenshot({path:out+'/'+engine.name()+'-'+width+'-guest.png',fullPage:true});
  // A disabled feature must not fetch protected lists or expose a stale draft.
  await page.goto('about:blank');accepted=false;requested=false;guestView=false;capabilityEnabled=false;
  await page.goto(BASE+'/events/'+room.id+'?tab=members&view=invite',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'New player invitation',exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.getByTestId('unified-invitation-centre').count(),0);
  assert.deepEqual(disabledReads,[],'Disabled invitation capability must prevent protected service reads');
  assert.deepEqual(errors,[]);
  console.log('PASS host review, cancelled creation, pending phone-link account claim, host decision and guest-only RSVP',engine.name(),width);
 }catch(e){console.error('Invitation diagnostic',await page.locator('body').innerText().catch(()=>''));throw e}finally{await context.close()}
}}finally{await browser.close()}}console.log('PASS unified invitation host, QR, acceptance, guest-only RSVP and responsive browser flow')})().catch(e=>{console.error(e);process.exitCode=1});
