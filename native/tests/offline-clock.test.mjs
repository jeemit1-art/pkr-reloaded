
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareClock,readClock,projectClock,changeLocalClock,clockReconcileBody,sameClockBaseline} from '../src/offline-clock.ts';
const now=1000000;
const g={id:'g',event_id:'r',status:'active',format:'tournament',players:[{user_id:'a',seat_number:1,buy_ins:1,buy_in_total:1000,cashout:null},{user_id:'b',seat_number:2,buy_ins:1,buy_in_total:1000,cashout:null}]};
const t={state:{game_id:'g',status:'running',current_level:1,level_started_at:980,paused_elapsed:0},levels:[{level_num:1,small_blind:25,big_blind:50,ante:0,duration_secs:60,is_break:0},{level_num:2,small_blind:0,big_blind:0,duration_secs:60,is_break:1},{level_num:3,small_blind:50,big_blind:100,duration_secs:120,is_break:0}],rebuys:[],eliminations:[]};
test('clock continues across restart and advances through saved blind stages and break',()=>{
 const r=prepareClock(g,t,'host','scope',now);
 const recovered=readClock(JSON.stringify(r),'scope',now+45000);
 assert.deepEqual(projectClock(recovered,now+45000),{level:2,elapsed:5,status:'running',finished:false,remaining:55});
 const paused=changeLocalClock(r,'pause',now+45000);
 assert.equal(projectClock(paused,now+90000).elapsed,5);
 assert.deepEqual(clockReconcileBody(paused,now+90000).desired,[2,5]);
 const resumed=changeLocalClock(paused,'resume',now+90000);
 assert.equal(projectClock(resumed,now+150000).level,3);
 assert.equal(projectClock(resumed,now+400000).finished,true);
});
test('clock cannot synchronise while running, from another sign-in, after expiry or after backwards device time',()=>{
 const r=prepareClock(g,t,'host','scope',now);
 assert.throws(()=>clockReconcileBody(r,now));
 assert.throws(()=>readClock(JSON.stringify(r),'different',now));
 assert.throws(()=>projectClock(r,now-1));
 assert.throws(()=>projectClock(r,now+43200000));
 assert.equal(sameClockBaseline(r,g,t),true);
 assert.equal(sameClockBaseline(r,g,{...t,state:{...t.state,current_level:2}}),false);
 assert.equal(sameClockBaseline(r,{...g,players:[{...g.players[0],buy_in_total:2000},g.players[1]]},t),false);
});
