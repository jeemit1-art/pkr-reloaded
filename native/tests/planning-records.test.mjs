import {test} from 'node:test';
import assert from 'node:assert/strict';
import {brisbaneTimestamp,pollInput,verifyPolls,verifyWaitlist,verifyRequests,seasonInput,verifySeasonResult,requestNote} from '../src/planning-records.ts';
const now=brisbaneTimestamp('2026-12-13 14:00');
test('Brisbane date polls validate real dates, unique future options and closing deadline',()=>{
 assert.equal(new Date(now*1000).toISOString(),'2026-12-13T04:00:00.000Z');
 assert.throws(()=>brisbaneTimestamp('2026-02-30 12:00'));
 const p=pollInput('Next game','2026-12-20 18:00\n2026-12-19 18:00','2026-12-14 12:00',now);
 assert.ok(p.options[0]<p.options[1]);
 assert.throws(()=>pollInput('Next game','2026-12-20 18:00\n2026-12-20 18:00','2026-12-14 12:00',now));
 assert.throws(()=>pollInput('Next game','2026-12-20 18:00\n2026-12-21 18:00','2026-12-22 12:00',now));
 const saved={...p,id:'poll',event_id:'room',status:'open',counts:[2,0],my_vote:0,selected_index:null};
 assert.equal(verifyPolls({polls:[saved]},'room').length,1);
 assert.throws(()=>verifyPolls({polls:[saved]},'other'));
 assert.throws(()=>verifyPolls({polls:[{...saved,counts:[2]}]},'room'));
});
test('waitlist respects actual capacity and never displays another account queue to members',()=>{
 const w={game_id:'game',open:true,seats:9,filled:9,available:0,waiting:1,my_status:'waiting',my_offer_expires_at:null};
 assert.equal(verifyWaitlist(w,'game',false),w);
 assert.throws(()=>verifyWaitlist({...w,available:1},'game',false));
 assert.throws(()=>verifyWaitlist(w,'different',true));
 const queue=[{user_id:'player',display_name:'Player',status:'waiting',created_at:now,expires_at:null}];
 assert.throws(()=>verifyWaitlist({...w,queue},'game',false));
 assert.equal(verifyWaitlist({...w,queue},'game',true).queue.length,1);
});
test('requests fail closed when account, game or returned manager permission differs',()=>{
 const q={id:'q',game_id:'g',user_id:'member',member_name:'Player',kind:'buyin',note:null,status:'pending',created_at:now,updated_at:now};
 const result={requests:[q],can_manage:false,game_status:'active'};
 assert.equal(verifyRequests(result,'g','member',false).requests.length,1);
 assert.throws(()=>verifyRequests(result,'g','other',false));
 assert.throws(()=>verifyRequests({...result,can_manage:true},'g','member',false));
 assert.throws(()=>verifyRequests(result,'different','member',true));
 assert.equal(requestNote('  note  '),'note');assert.throws(()=>requestNote('<unsafe>'));
});
test('season dates, points and standings must match saved club scope',()=>{
 const p=seasonInput('Season 1','2026-12-01 00:00','2027-01-01 00:00','10,7,5,1');
 assert.throws(()=>seasonInput('Season 1','2026-12-01 00:00','2027-01-01 00:00','1,7,5,10'));
 const season={id:'s',event_id:'r',name:p.name,starts_at:p.starts_at,ends_at:p.ends_at,points_first:10,points_second:7,points_third:5,points_other:1};
 const result={season,standings:[{user_id:'u',display_name:'Player',points:10,games_played:1,first_places:1,podiums:1,identity_review_required:false}],settled_games:1,basis:'saved'};
 assert.equal(verifySeasonResult(result,'r','s'),result);
 assert.throws(()=>verifySeasonResult(result,'other','s'));
 assert.throws(()=>verifySeasonResult({...result,standings:[...result.standings,...result.standings]},'r','s'));
});
