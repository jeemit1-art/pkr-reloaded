const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const origin='http://127.0.0.1:3000',apiOrigin='http://127.0.0.1:8787',out='artifacts',prefix='/invitations/v1',token='b'.repeat(64);fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch();try{
 for(const width of [390,1440]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const now=Math.floor(Date.now()/1000),user={id:'fixture-guest',name:'Fixture Guest',email:'guest@example.invalid',avatar_url:null},game={id:'guest-game',event_id:'private-club',club:'Fixture Private Club',scheduled_at:now+86400,status:'scheduled',seats:9},preview={club:game.club,scope:'game',scheduled_at:game.scheduled_at,state:'active',expires_at:now+86400,approval_required:true,requires_sign_in:true};
 const invitation={id:'private-invite',event_id:game.event_id,game_id:game.id,club:game.club,scope:'game',role:'member',audience:'email',scheduled_at:game.scheduled_at,expires_at:preview.expires_at,state:'active',accepted:0,max_uses:1,share_count:0,created_at:now};
 let status='not_requested',mine=null,wrong=false,signedIn=true;const writes=[],unexpected=[];
 await context.addInitScript(()=>localStorage.setItem('pkr_token','fixture-only'));
 await context.route('**/*',async route=>{const r=route.request(),u=new URL(r.url()),m=r.method(),path=u.pathname;if(u.origin===origin)return route.continue();if(u.origin!==apiOrigin)return route.abort();const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,POST','access-control-allow-headers':'authorization,content-type'};if(m==='OPTIONS')return route.fulfill({status:204,headers});const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
 const claim={status,invitation,access:status==='accepted'?{event_id:game.event_id,game_id:game.id,club_access:false,game_access:true,role:'guest',destination:'game'}:null};
 if(path==='/auth/me'&&m==='GET')return signedIn?reply(user):reply({error:'Sign in'},401);
 if(path===prefix+'/capabilities')return reply({enabled:true});
 if(path===prefix+'/preview/'+token&&m==='GET')return reply(preview);
 if(path===prefix+'/claim/'+token){if(wrong)return reply({error:'This invitation belongs to a different account.'},403);if(m==='GET')return reply(claim);if(m==='POST'){writes.push(path);status='pending';return reply({status})}}
 if(path===prefix+'/games/'+game.id&&m==='GET')return status==='accepted'?reply({game,club_access:false,planning:{deadline_closed:false,deadline_at:null},choices:[{value:'19:00',label:'7 pm',status:'yes'}],occupied:[2],available:7,mine,waitlist:null,result:null,transfers:[]}):reply({error:'Game access unavailable'},403);
 if(path===prefix+'/games/'+game.id+'/rsvp'&&m==='POST'&&status==='accepted'){const body=r.postDataJSON();writes.push(path);mine={id:'guest-rsvp',display_name:user.name,status:'yes',arrival_option:body.arrival_option,seat_number:body.seat_number};return reply({ok:true,status:'yes'})}
 if(m==='GET'){unexpected.push(path);return reply({error:'Unexpected read'},404)}unexpected.push(path);return reply({error:'Unexpected write'},403);
 });
 const page=await context.newPage();try{
 await page.goto(origin+'/invitations/accept/'+token);await page.getByRole('heading',{name:game.club,exact:true}).waitFor();const accept=page.getByRole('button',{name:'Request approval',exact:true});await accept.waitFor();assert(await accept.isDisabled());await page.getByRole('checkbox',{name:'Confirm intended account'}).check();await accept.click();await page.getByText('Awaiting host approval',{exact:true}).waitFor();assert.equal(writes.length,1);
 status='accepted';await page.getByRole('button',{name:'Check approval now'}).click();await page.getByRole('link',{name:'Open game & RSVP'}).click();await page.getByRole('heading',{name:'Your RSVP',exact:true}).waitFor();await page.getByRole('button',{name:'7 pm',exact:true}).click();assert(await page.getByRole('button',{name:'Seat 2',exact:true}).isDisabled());await page.getByRole('button',{name:'Seat 3',exact:true}).click();await page.getByRole('button',{name:'Save RSVP',exact:true}).click();await page.getByText('RSVP saved and verified on your account.',{exact:true}).waitFor();assert.equal(mine.seat_number,3);assert.equal(await page.getByRole('link',{name:'Open club games',exact:true}).count(),0);await page.screenshot({path:out+'/guest-entry-'+width+'.png'});
 wrong=true;await page.goto(origin+'/invitations/accept/'+token);await page.getByRole('alert').getByText(/different account/).waitFor();assert.equal(await page.getByRole('button',{name:'Request approval',exact:true}).count(),0);assert.equal(writes.length,2);
 wrong=false;signedIn=false;await page.goto(origin+'/invitations/accept/'+token);await page.getByRole('link',{name:'Continue with approved sign-in'}).waitFor();assert.equal(writes.length,2);assert.deepEqual(unexpected,[]);console.log('PASS invitation entry and scoped guest RSVP',width);
 }catch(e){await page.screenshot({path:out+'/entry-failure-'+width+'.png',fullPage:true}).catch(()=>{});throw e}finally{await context.close()}
 }
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
