'use strict';
// P03: execute the actual production service-worker handlers in an isolated
// local VM with fictional NotificationEvent and WindowClient objects.
// This is not a physical-device or browser-installation acceptance test.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),{test}=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../public/sw.js'),'utf8');
const origin='https://mypkr.app',offer='/invited-games/game-A';
const fixture={title:'PKR seat available',body:'A place may be available. Open your invited game to confirm. Availability is not held.',data:{type:'waitlist_offer',eventId:'club-A',gameId:'game-A',url:offer}};
function setup(urls=[]){
 const handlers={},shown=[],nav=[],focus=[],opened=[],posts=[];
 const windows=urls.map(url=>({url:origin+url,navigate:async dest=>{nav.push([url,dest]);return {focus:async()=>{focus.push(dest)}}},focus:async()=>{focus.push(url)},postMessage:msg=>posts.push(msg)}));
 const clients={matchAll:async()=>windows,openWindow:async dest=>{opened.push(dest);return {url:origin+dest}},claim:async()=>{}};
 const self={location:{origin},clients,addEventListener:(type,fn)=>handlers[type]=fn,skipWaiting:()=>{},registration:{showNotification:async(title,opts)=>{shown.push({title,opts})}}};
 vm.runInNewContext(source,{self,clients,URL,Promise,Date});
 const push=async payload=>{let result;handlers.push({data:{json:()=>payload},waitUntil:p=>result=p});await result;return shown.at(-1).opts.data};
 const click=async(data,action='view')=>{let result,closed=0;handlers.notificationclick({action,notification:{data,close:()=>closed++},waitUntil:p=>result=p});await result;assert.equal(closed,1)};
 return {push,click,shown,nav,focus,opened,posts};
}
test('P03: original waitlist notification opens the offered game in an open app',async()=>{const f=setup(['/dashboard']);const data=await f.push(fixture);assert.equal(data.url,offer);assert.equal(f.posts[0].data.url,offer);await f.click(data);assert.deepEqual(f.nav,[['/dashboard',offer]]);assert.deepEqual(f.focus,[offer]);assert.deepEqual(f.opened,[])});
test('P03: original waitlist notification opens the offered game when app is closed',async()=>{const f=setup();await f.click(await f.push(fixture));assert.deepEqual(f.opened,[offer]);assert.deepEqual(f.nav,[])});
test('P03: scheduled alert still opens RSVP; active hand is never navigated',async()=>{const f=setup(['/games/live-A/play','/games/live-A/tv']);await f.click(await f.push({title:'Scheduled game',body:'RSVP',data:{type:'game_scheduled',eventId:'club-A',gameId:'game-B'}}));assert.deepEqual(f.opened,['/games/game-B/rsvp']);assert.deepEqual(f.nav,[]);await f.click(await f.push(fixture));assert.deepEqual(f.opened,['/games/game-B/rsvp',offer]);assert.deepEqual(f.nav,[])});
test('P03: malformed, mismatched and external invited-game links retain safe fallback',async()=>{const targets=[offer+'?room=club-B',offer+'#bad','/invited-games/game-B','https://other.invalid'+offer,offer+'/play','/invited-games/a%2fb'];for(const url of targets){const f=setup();await f.click(await f.push({...fixture,data:{...fixture.data,url}}));assert.deepEqual(f.opened,['/dashboard'])}const f=setup();await f.click({...fixture.data,type:'game_scheduled'});assert.deepEqual(f.opened,['/dashboard']);const dismissed=setup();await dismissed.click(await dismissed.push(fixture),'dismiss');assert.deepEqual(dismissed.opened,[])});
test('N03: new device alerts pass through verified gateway without replacing a live hand',async()=>{const f=setup(['/games/live-A/play']);const gateway='/account/notifications?open=1&kind=waitlist_offer&room=club-A&game=game-A&target=%2Finvited-games%2Fgame-A';const data=await f.push({...fixture,data:{...fixture.data,notificationOpenPath:gateway}});await f.click(data);assert.deepEqual(f.opened,[gateway]);assert.deepEqual(f.nav,[])});
test('N03: invalid gateway cannot navigate an external or arbitrary page',async()=>{for(const gateway of ['https://evil.invalid/account/notifications?open=1','/games/game-A/play','/account/notifications?open=1&kind=test#bad']){const f=setup();await f.click({...fixture.data,notificationOpenPath:gateway});assert.deepEqual(f.opened,['/account/notifications'])}});
