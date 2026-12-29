import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifiedPersonalClubs,verifiedPersonalClubBalance,consolidatedPersonalClubBalance} from '../src/records.ts';
const game={id:'game-a',event_id:'club-a',scheduled_at:1798502400,location:null,seats:9,status:'settled',results_token:null};
const transfer=(id,from,to,amount,status)=>({id,game_id:game.id,from,to,from_name:'Fixture',to_name:'Fixture',amount,status});
const leader={user_id:'self',display_name:'Fixture',games_played:1,games_won:0,total_net:0,biggest_win:0,biggest_loss:0};
const ledger={games:[game],transfers:[transfer('a','self','other',2500,'owed'),transfer('b','other','self',3000,'not_received'),transfer('c','self','other',1100,'payer_claimed'),transfer('d','other','third',9999,'owed'),transfer('e','other','self',700,'paid')]};
test('verified active membership only; duplicate and malformed membership records rejected',()=>{
 const active={id:'club-a',name:'Fixture A',role:'member',status:'active'};
 assert.deepEqual(verifiedPersonalClubs([active,{...active,id:'club-b',status:'ended'},{...active,id:'club-c',role:'guest'}]),[active]);
 assert.throws(()=>verifiedPersonalClubs([active,active]));
 assert.throws(()=>verifiedPersonalClubs([{...active,name:''}]));
});
test('personal balances exclude third-party and paid transfers; receipt confirmations separate',()=>{
 assert.deepEqual(verifiedPersonalClubBalance('club-a','self',[game],ledger,[leader]),{payable:2500,receivable:3000,awaiting:1100});
 assert.deepEqual(verifiedPersonalClubBalance('club-a','self',[],{games:[],transfers:[]},[]),{payable:0,receivable:0,awaiting:0});
});
test('scope, ledger coverage, legacy and linked identity uncertainty fail closed',()=>{
 assert.throws(()=>verifiedPersonalClubBalance('club-b','self',[game],ledger,[leader]));
 assert.throws(()=>verifiedPersonalClubBalance('club-a','self',[game],{games:[],transfers:[]},[leader]));
 assert.throws(()=>verifiedPersonalClubBalance('club-a','self',[game],{...ledger,transfers:[transfer('x','self','other',100,'legacy')]},[leader]));
 assert.throws(()=>verifiedPersonalClubBalance('club-a','self',[{...game,historical_import:true}],ledger,[leader]));
 assert.throws(()=>verifiedPersonalClubBalance('club-a','self',[game],ledger,[{...leader,identity_review_required:true}]));
 assert.throws(()=>verifiedPersonalClubBalance('club-a','self',[game],ledger,[{...leader,source_game_players:[{game_id:game.id,user_id:'old-alias'}]}]));
});
test('combined totals never estimate missing amounts, count partial data as zero or overflow',()=>{
 const a={payable:100,receivable:200,awaiting:300},b={payable:4,receivable:5,awaiting:6};
 assert.deepEqual(consolidatedPersonalClubBalance([a,b]),{payable:104,receivable:205,awaiting:306});
 assert.equal(consolidatedPersonalClubBalance([a,null]),null);
 assert.equal(consolidatedPersonalClubBalance([]),null);
 assert.equal(consolidatedPersonalClubBalance([a,{...b,payable:Number.MAX_SAFE_INTEGER}]),null);
});
test('native account mounts read-only projection and retains existing payment navigation',()=>{
 const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 const component=readFileSync(new URL('../src/AccountMultiClub.tsx',import.meta.url),'utf8');
 assert.match(app,/<AccountMultiClub key=/);
 assert.match(component,/membershipSignature\(verifiedPersonalClubs\(currentRooms\)\)!==membershipSignature\(clubs\)/);
 assert.match(component,/getSession\(\)!==session/);
 assert.doesNotMatch(component,/respondToPayment|recordManagerPaid|fetch\(|SecureStore/);
});
