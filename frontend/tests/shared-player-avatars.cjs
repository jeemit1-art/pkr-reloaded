'use strict';
// Browser regression: every PKR theme resolves the same room-bound saved avatars.
// Fictional fixtures only: no live user, room, database, payment or external service.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {BASE,API,room,members,leaders,createFixture,initialStorage}=require('../scripts/launch-fixture.cjs');
const ranked=[...leaders].sort((a,b)=>b.total_net-a.total_net||b.games_won-a.games_won);
const styles=['private-club','luxe','neon','vip','tournament','standard','noir','clubhouse','studio'];
const palette=[...fs.readFileSync(path.join(__dirname,'../src/lib/rank-chip-palette.ts'),'utf8').matchAll(/\['(#[A-Fa-f0-9]{6})','(#[A-Fa-f0-9]{6})','(#[A-Fa-f0-9]{6})'\]/g)].map(m=>m.slice(1,4));
assert.equal(palette.length,20,'Twenty ranked-player chip colours must exist');
assert.equal(new Set(palette.map(x=>x[0])).size,20,'Every rank 1-20 requires a unique chip background');
const saved={
 [ranked[0].user_id]:{type:'photo'},
 [ranked[1].user_id]:{type:'emoji',emoji:'🃏'},
 [ranked[2].user_id]:{type:'account'},
};
function contrast(a,b){
 const channels=s=>{const found=s.match(/[\d.]+/g)||[];return found.slice(0,3).map(Number)};
 const light=s=>{
  const c=channels(s).map(x=>{const v=x/255;return v<=0.04045?v/12.92:((v+.055)/1.055)**2.4;});
  return c[0]*.2126+c[1]*.7152+c[2]*.0722;
 };
 const x=light(a),y=light(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
const asRgb=hex=>'rgb('+hex.match(/[a-f0-9]{2}/gi).map(v=>parseInt(v,16)).join(', ')+')';
for(const [bg,,ink] of palette){
 assert(contrast(asRgb(bg),asRgb(ink))>=4.5,'Rank number fails contrast: '+bg);
}
async function checkReferenceRanks(page,selector,count,label,mode){
 const ranks=page.locator(selector);await ranks.first().waitFor({state:'visible'});
 const data=await ranks.evaluateAll(nodes=>nodes.map(el=>{const style=getComputedStyle(el);return {rank:el.textContent.trim(),bg:style.backgroundColor,ink:style.color,width:el.getBoundingClientRect().width,weight:style.fontWeight}}));
 assert.equal(data.length,count,label+' must show every ranked player');
 const expected=Array.from({length:count},(_,i)=>String(i+1).padStart(2,'0'));
 assert.deepEqual(data.map(x=>x.rank),expected,label+' saved rank order');
 const canvas=asRgb(mode==='light'?'#F5F3EC':'#0B0D14'),first=asRgb(mode==='light'?'#334155':'#C7FF3A'),others=asRgb(mode==='light'?'#596B85':'#8999B3');
 for(let i=0;i<count;i++){const row=data[i];assert.equal(row.bg,'rgba(0, 0, 0, 0)',label+' original plain rank');assert.equal(row.ink,i===0?first:others,label+' approved rank colour');assert(row.width>=19,label+' rank clipped');assert(contrast(canvas,row.ink)>=4.5,label+' unreadable rank');if(i===0)assert(Number(row.weight)>=700,'First rank emphasis');}
 return expected;
}
async function scenario(browser,style,mode,screen,kind){
 const fixture=createFixture();
 const ctx=await browser.newContext({viewport:screen,serviceWorkers:'block',colorScheme:mode,locale:'en-AU',timezoneId:'Australia/Brisbane',deviceScaleFactor:1});
 const photoCtx=await ctx.newPage();
 const dataPhoto=await photoCtx.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
  const pen=canvas.getContext('2d');pen.fillStyle='#9e3156';pen.fillRect(0,0,64,64);
  pen.fillStyle='#f7e5ba';pen.beginPath();pen.arc(32,24,14,0,Math.PI*2);pen.fill();
  return canvas.toDataURL('image/jpeg',.73);
 });
 await photoCtx.close();
 await ctx.addInitScript(({storage,style,mode})=>{
  Object.entries(storage).forEach(([key,value])=>localStorage.setItem(key,value));
  localStorage.setItem('pkr_personal_visual_style_v1',style);
  localStorage.setItem('pkr_personal_appearance_v1',mode);
 },{storage:initialStorage,style,mode});
 const failures=[];
 const page=await ctx.newPage();page.setDefaultTimeout(16000);
 page.on('pageerror',error=>failures.push(error.message));
 await ctx.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===BASE)return route.continue();
  if(url.origin!==API)return route.abort();
  try{
   let value;
   if(request.method()==='GET'&&url.pathname==='/events/'+room.id){
    const details=fixture.resolve(url,request.method(),request.postData());
    value={...details,members:details.members.map(m=>m.id===ranked[2].user_id?{...m,avatar_url:'/images/casino/real-poker-chips.webp'}:m)};
   }else if(request.method()==='GET'&&url.pathname==='/events/'+room.id+'/profiles'){
    value={profiles:[
     {profile_key:'member:'+ranked[0].user_id,screen_name:null,avatar_data:dataPhoto,avatar_emoji:null},
     {profile_key:'member:'+ranked[1].user_id,screen_name:null,avatar_data:null,avatar_emoji:'🃏'},
    ]};
   }else value=fixture.resolve(url,request.method(),request.postData());
   return route.fulfill({status:200,body:JSON.stringify(value),contentType:'application/json',headers:{
    'access-control-allow-origin':BASE,'access-control-allow-credentials':'true',
    'access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'
   }});
  }catch(e){failures.push(String(e));return route.fulfill({status:404,body:'{"error":"No fictional record"}',contentType:'application/json'});}
 });
 try{
  await page.goto(BASE+'/results?room='+room.id,{waitUntil:'domcontentloaded'});
  // Shared crest is the real asset in every saved appearance, not an image mockup.
  const brand=page.locator('.pkr-powerplay-lockup--mobile:visible').first();
  if(screen.width<=800){
   await brand.waitFor({state:'visible'});
   await brand.evaluate(async el=>{if(el instanceof HTMLImageElement)await el.decode();});
   const dims=await brand.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const img=el;
    const title=document.querySelector('.pkr-primary-club-name');
    const account=document.querySelector('.pkr-primary-mobile-utility .pkr-primary-account');
    const titleRect=title?.getBoundingClientRect(),accountRect=account?.getBoundingClientRect();
    return {w:rect.width,h:rect.height,natural:img.naturalWidth,asset:new URL(img.currentSrc,location.href).pathname,
      brandRight:rect.right,titleLeft:titleRect?.left,accountLeft:accountRect?.left};
   });
   assert(dims.natural>0,'Approved PKR SVG emblem must decode in '+style+'/'+mode);
   assert(Math.abs(dims.w-78)<=2&&Math.abs(dims.h-27)<=2&&dims.natural>=dims.w-2&&/^\/brand\/pkr-powerplay-wordmark-compact(?:-light)?\.svg$/.test(dims.asset),'Shared PKR logo must retain the approved mobile dimensions and resolution '+JSON.stringify(dims));
   assert(dims.accountLeft===undefined||dims.brandRight<=dims.accountLeft+2,'Logo must not overlap account controls '+JSON.stringify(dims));
  }

  // The approved Results overview shows the leading five; the full Standings tab must retain every original avatar and rank.
  const preview=page.locator('[data-pkr-results-player] [data-avatar-source]');await preview.first().waitFor({state:'visible'});
  assert.equal(await preview.count(),Math.min(5,ranked.length),'Overview retains the leading players and their avatars');
  await page.getByRole('button',{name:'Standings',exact:true}).click();
  const rankSelector='[data-pkr-results-player] [data-avatar-source]';
  const rank=page.locator(rankSelector);
  await rank.first().waitFor({state:'visible'});
  await page.waitForFunction(selector=>{
   const avatars=[...document.querySelectorAll(selector)];
   return avatars.length>=3&&avatars[0].getAttribute('data-avatar-source')==='profile-photo'&&
    avatars[1].getAttribute('data-avatar-source')==='profile-emoji'&&
    avatars[2].getAttribute('data-avatar-source')==='account-photo';
  },rankSelector);
  assert.equal(await rank.count(),ranked.length,'Every saved ranked player retains an avatar');
  assert(await rank.nth(0).locator('img').isVisible(),'Saved JPEG photo should render');
  assert.equal((await rank.nth(1).innerText()).trim(),'🃏','Saved emoji should render');
  assert(await rank.nth(2).locator('img').isVisible(),'Member account photo should render');
  assert.equal(await page.locator('.pkr-pc-results-podium').count(),0,'Duplicate header podium must not return');
  const fallback=page.locator('[data-pkr-results-player] [data-avatar-source="initials"]');
  await fallback.first().waitFor({state:'attached'});
  const score=await fallback.first().evaluate(el=>{
   const avatar=getComputedStyle(el),letters=getComputedStyle(el.querySelector('.pkr-shared-player-initials'));
   return {background:avatar.backgroundColor,foreground:letters.color,fill:letters.webkitTextFillColor,
    opacity:letters.opacity,width:el.getBoundingClientRect().width};
  });
  assert(contrast(score.background,score.foreground)>=4.5,'Default initials contrast should be accessible: '+JSON.stringify(score));
  assert(score.width>=29&&score.opacity==='1','Default initials must be clearly visible: '+JSON.stringify(score));
  const globalRanks=await checkReferenceRanks(page,'[data-pkr-results-rank]',ranked.length,'Results '+style+'/'+mode,mode);
  if(style==='private-club'||style==='standard'){
   await page.goto(BASE+'/events/'+room.id+'?tab=leaderboard',{waitUntil:'domcontentloaded'});
   const secondary=page.locator('[data-pkr-v5-owned="room-standings"] .leader-row [data-avatar-source]');
   await secondary.first().waitFor({state:'visible'});
   await page.waitForFunction(()=>{const avatars=[...document.querySelectorAll('[data-pkr-v5-owned="room-standings"] .leader-row [data-avatar-source]')];return avatars.length>=3&&avatars[0].getAttribute('data-avatar-source')==='profile-photo'&&avatars[1].getAttribute('data-avatar-source')==='profile-emoji'&&avatars[2].getAttribute('data-avatar-source')==='account-photo'});
   assert.equal(await secondary.count(),ranked.length,'Room standings retain all actual player avatars');
   assert(await secondary.nth(0).locator('img').isVisible());assert.equal((await secondary.nth(1).innerText()).trim(),'🃏');assert(await secondary.nth(2).locator('img').isVisible());
   assert.equal(await page.locator('.pkr-standings-podium-card').count(),0,'Approved reference uses one ranked list, not a duplicate podium');
   const roomRanks=await checkReferenceRanks(page,'[data-pkr-room-rank]',ranked.length,'Room standings',mode);
   assert.deepEqual(roomRanks,globalRanks,'Room and Results rank order');
   const search=page.getByRole('searchbox',{name:'Search standings by player name'});await search.fill(ranked[0].display_name);
   assert.equal(await secondary.count(),1,'Room standings filter must preserve real identity');
   await search.clear();assert.equal(await secondary.count(),ranked.length);

  }
  assert.deepEqual(failures,[],kind+' '+style+' '+mode+' browser/API failures');
  return kind+' '+style+' '+mode;
 }finally{await ctx.close()}
}
(async()=>{
 const outputs=[];
 const chromiumBrowser=await chromium.launch({headless:true});
 try{
  for(const style of styles){
   for(const mode of ['light','dark'])outputs.push(await scenario(chromiumBrowser,style,mode,{width:390,height:844},'chromium'));
  }
  outputs.push(await scenario(chromiumBrowser,'private-club','light',{width:1440,height:900},'chromium'));
 }finally{await chromiumBrowser.close()}
 const safari=await webkit.launch({headless:true});
 try{
  outputs.push(await scenario(safari,'private-club','light',{width:390,height:844},'webkit'));
  outputs.push(await scenario(safari,'private-club','dark',{width:390,height:844},'webkit'));
 }finally{await safari.close()}
 console.log('PASS universal player avatars, approved V5 ranks and legacy palette contrast: '+outputs.join(', '));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
