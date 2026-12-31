import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyHomeAttendance,homeInboxCounts,homePaymentActionCounts,homeTaskList,savedResponseLabel,gameCountdown,saveHomeRsvp,joinHomeWaitlist} from '../src/lib/home-attention-contract.ts';
const now=Date.parse('2026-12-31T13:59:00Z')/1000,scope={roomId:'a',memberId:'u',role:'member'};
const choices=[{value:'19:00',label:'7 pm',status:'yes'},{value:'maybe',label:'Maybe',status:'maybe'},{value:'not-coming',label:'Not coming',status:'no'}];
const game={id:'g',event_id:'a',scheduled_at:now+120,status:'scheduled',seats:9,available:7,choices,answer:null,registered:false,assigned_seat:null,waitlist:null,deadline_at:now+60,deadline_closed:false,attendance:{confirmed:1,unanswered:1,declined:1,tentative:1,waitlisted:1,total:5,reserved_seats:2,unlinked:0}};
const report=(g=game,role='member')=>({event_id:'a',viewer_id:'u',role,checked_at:now,complete:true,games:[g]});
const reply=(status,choice,seat_number=null)=>({id:'r',status,choice,seat_number});
test('D02 tasks use saved unanswered RSVPs and personal payable/receipt confirmations; zero hidden, host-only approvals',()=>{
 const payments=homePaymentActionCounts([{from:'u',to:'x',amount:100,status:'owed'},{from:'x',to:'u',amount:200,status:'not_received'},{from:'x',to:'u',amount:300,status:'payer_claimed'},{from:'u',to:'x',amount:400,status:'payer_claimed'},{from:'x',to:'y',amount:500,status:'owed'}],'u');
 assert.deepEqual(payments,{pay:1,confirm:1});
 assert.deepEqual(homeTaskList('member',report(),payments,99,{received:0,pending:0},now).tasks.map(t=>t.kind),['pay','confirm','rsvp']);
 const answered=report({...game,answer:reply('yes','19:00')});
 assert.deepEqual(homeTaskList('member',answered,{pay:0,confirm:0},0,{received:0,pending:0},now),{tasks:[],complete:true});
 assert.equal(homeTaskList('host',report({...game,answer:reply('yes','19:00')},'host'),{pay:0,confirm:0},1,{received:0,pending:0},now).tasks[0].title,'1 membership request');
 assert.equal(homeTaskList('cohost',answered,{pay:0,confirm:0},1,{received:0,pending:0},now).tasks.length,0);
 assert.equal(homeTaskList('member',null,null,0,null,now).complete,false);
 assert.equal(homePaymentActionCounts([{from:'u',to:'x',amount:100,status:'legacy'}],'u'),null);
});
test('D03 independent exact-account received and pending invitation counts',()=>{
 const row=(id,status,patch={})=>({id,event_id:'b',status,expires_at:now+999,revoked_at:null,link_state:'active',...patch});
 const input={viewer_id:'u',complete:true,items:[row('r','not_requested'),row('p','pending'),row('a','accepted',{link_state:'accepted'}),row('e','not_requested',{expires_at:now-1,link_state:'expired'})]};
 assert.deepEqual(homeInboxCounts(input,'u',now),{received:1,pending:1});
 assert.deepEqual(homeInboxCounts({...input,items:input.items.map(i=>i.id==='r'?{...i,status:'accepted',link_state:'accepted'}:i)},'u',now),{received:0,pending:1});
 assert.equal(homeInboxCounts(input,'different',now),null);
 assert.equal(homeInboxCounts({...input,items:[...input.items,input.items[0]]},'u',now),null);
 assert.equal(homeInboxCounts({...input,complete:false},'u',now),null);
});
test('D04 personal response and waitlist, wrong viewer and club denied; D07 exclusive groups with seats separate',()=>{
 for(const [status,choice,label] of [['yes','19:00','Confirmed'],['no','not-coming','Declined'],['maybe','maybe','Tentative']])assert(savedResponseLabel({...game,answer:reply(status,choice)},now).startsWith(label));
 assert.equal(savedResponseLabel(game,now),'Unanswered');
 assert.match(savedResponseLabel({...game,waitlist:{status:'waiting',expires_at:null}},now),/On waitlist/);
 assert.match(savedResponseLabel({...game,assigned_seat:2,registered:true},now),/Assigned seat 2/);
 assert.equal(verifyHomeAttendance(report(),scope).games[0].attendance.total,5);
 assert.throws(()=>verifyHomeAttendance(report(),{...scope,roomId:'b'}));
 assert.throws(()=>verifyHomeAttendance(report(),{...scope,memberId:'v'}));
 assert.throws(()=>verifyHomeAttendance(report({...game,attendance:{...game.attendance,confirmed:2}}),scope));
});
test('D05 exact preflight and readback, capacity race requires explicit waitlist, no automatic retry',async()=>{
 let current={...game},writes=0,joins=0;
 const io={read:async()=>current,respond:async(choice,seat)=>{writes++;current={...current,answer:reply('maybe',choice,seat)};return {ok:true}},join:async()=>{joins++;current={...current,waitlist:{status:'waiting',expires_at:null}};return {ok:true}},active:()=>true,now:()=>now};
 assert.equal((await saveHomeRsvp(game,'maybe',io)).outcome,'saved');assert.equal(writes,1);
 assert.equal((await saveHomeRsvp(current,'maybe',io)).outcome,'already_saved');assert.equal(writes,1);
 current={...game};io.respond=async()=>{writes++;current={...current,available:0};throw Error('GAME_FULL')};
 const result=await saveHomeRsvp(game,'19:00',io);assert.equal(result.outcome,'full');assert.equal(current.answer,null);assert.equal(writes,2);assert.equal(joins,0);
 assert.equal((await joinHomeWaitlist(result.game,io)).outcome,'waiting');assert.equal(joins,1);assert.equal(current.answer,null);
 current={...game,deadline_closed:true};await assert.rejects(saveHomeRsvp(game,'maybe',io));assert.equal(writes,2);
 current={...game};await assert.rejects(saveHomeRsvp(game,'maybe',{...io,active:()=>false}));assert.equal(writes,2);
});
test('D06 Brisbane midnight and scheduled start, live and cancelled',()=>{
 assert.equal(gameCountdown(game,now),'2m until scheduled start');
 assert.equal(gameCountdown(game,now+60),'1m until scheduled start');
 assert.match(gameCountdown(game,now+120),/Scheduled start reached/);
 assert.match(gameCountdown(game,now+400),/Scheduled start reached/);
 assert.equal(gameCountdown({...game,status:'active'},now+120),'Live now');
 assert.equal(gameCountdown({...game,status:'cancelled'},now+120),null);
});
