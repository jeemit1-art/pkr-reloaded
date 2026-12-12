import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordedPlayer,recordedBank,verifyClock,clockRemaining,clockText,accessRejected} from '../src/lib/saved-view-records.ts';
const p={display_name:'Fixture Player',seat_number:1,buy_ins:6,buy_in_total:17500,cashout:20000,net:null};
test('recorded mixed buy-ins use cents not counts',()=>{
 assert.equal(recordedPlayer(p,2500).invested,17500);assert.equal(recordedPlayer(p,2500).net,2500);
 assert.equal(recordedPlayer({...p,cashout:0},2500).net,-17500);
 assert.equal(recordedPlayer({...p,cashout:null},2500).net,null);
 assert.equal(recordedPlayer({...p,net:123},2500).net,123);
 assert.deepEqual(recordedBank([p],2500),{invested:17500,cashed:20000,bank:-2500,legacy:false});
});
test('missing totals never create a false net or bank',()=>{
 const old={...p,buy_in_total:null};
 assert.equal(recordedPlayer(old).invested,null);assert.equal(recordedPlayer(old,2500).invested,15000);
 assert.equal(recordedPlayer(old,2500).net,null);assert.equal(recordedBank([old]).bank,null);
 assert.throws(()=>recordedPlayer({...p,buy_in_total:-10}));
});
const level={level_num:4,small_blind:100,big_blind:200,ante:0,duration_secs:1200,is_break:0};
const state={status:'paused',current_level:4,paused_elapsed:420,level_started_at:1000};
test('paused and running clocks come from saved server state',()=>{
 const d=verifyClock({state,levels:[level]});
 assert.equal(clockText(clockRemaining(d,10000000)),'13:00');
 assert.equal(clockRemaining(d,100000000),780);
 assert.equal(clockRemaining(verifyClock({state:{...state,status:'setup'},levels:[level]}),10000000),1200);
 assert.equal(clockRemaining(verifyClock({state:{...state,status:'running'},levels:[level]}),1420000),780);
 assert.equal(clockRemaining(verifyClock({state:{...state,status:'running'},levels:[level]}),99999999),0);
 assert.equal(clockRemaining(verifyClock({state:{...state,status:'completed'},levels:[level]}),99999999),null);
 assert.throws(()=>verifyClock({state:{...state,paused_elapsed:-1},levels:[level]}));
});
test('clear on explicit access rejection, retain on temporary failure',()=>{
 for(const e of ['Forbidden','Group membership required','Your PKR session expired.','Not found'])assert(accessRejected(Error(e)));
 for(const e of ['Request failed','PKR could not verify your saved sign-in.','HTTP 503','NetworkError'])assert(!accessRejected(Error(e)));
});
