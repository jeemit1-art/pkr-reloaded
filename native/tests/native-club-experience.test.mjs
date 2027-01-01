import {test} from 'node:test';import assert from 'node:assert/strict';
import {activeClubs,verifyClubAccess,personalLedger,consolidatedPersonalClubBalance,expenseAmount,expenseShares,checkedExpenses,verifiedProposal,verifyProposalSaved,personalRows,recordGroups,personalCsv} from '../src/native-club-experience-records.ts';
const club={id:'club',name:'QA club',role:'host',status:'active'},member={id:'self',name:'QA account',role:'host'},other={id:'other',name:'QA player',role:'member'},roster={...club,members:[member,other]};
const g=(id,extra={})=>({id,event_id:'club',scheduled_at:1767225600,location:'Fixture',seats:9,status:'settled',results_token:null,...extra});
const t=(id,extra={})=>({id,game_id:'g',from:'self',to:'other',from_name:'Self',to_name:'Other',amount:1001,status:'owed',paid_at:null,...extra});
test('scope refuses wrong account, duplicate membership and privilege escalation',()=>{
 assert.equal(verifyClubAccess(roster,member,'club','self',true),'host');assert.equal(verifyClubAccess(roster,other,'club','other'),'member');
 assert.throws(()=>verifyClubAccess(roster,other,'club','other',true));assert.throws(()=>verifyClubAccess(roster,member,'club','other'));assert.throws(()=>verifyClubAccess({...roster,members:[member,member]},member,'club','self'));
 assert.deepEqual(activeClubs([club,{id:'archived',name:'Archived',role:'member',status:'ended'}]),[club]);assert.throws(()=>activeClubs([club,club]));
});
test('personal balances require complete same-club settled evidence, linked identity and exact cents',()=>{
 const games=[g('g')],leader={user_id:'self',display_name:'QA self',games_played:1,games_won:0,total_net:0,biggest_win:0,biggest_loss:0},ledger={games,transfers:[t('t'),t('u',{from:'other',to:'self',amount:901,status:'payer_claimed'}),t('v',{from:'other',to:'self',amount:120,status:'not_received'}),t('w',{from:'third',to:'other',amount:3000}),t('paid',{status:'paid',amount:888})]};
 const read=(h=games,a=games,l=ledger,leaders=[leader])=>personalLedger('club','self',h,a,l,leaders);
 assert.deepEqual(read(),{payable:1001,receivable:120,awaiting:901,confirmationPay:0,confirmationReceive:901,disputed:120,disputedCount:1});
 assert.throws(()=>read(games,games,{games:[],transfers:[]}));
 assert.throws(()=>read(games,games,{...ledger,transfers:[t('t'),t('t')]}));
 assert.equal(read(games,games,{games,transfers:[t('t',{status:'legacy'})]}),null);
 assert.equal(read([g('g',{historical_import:true})],[g('g',{historical_import:true})],{games:[g('g',{historical_import:true})],transfers:[]}),null);
 assert.throws(()=>read(games,games,{games:[g('g',{event_id:'foreign'})],transfers:[]}));
 assert.equal(read(games,games,ledger,[]),null);
 assert.equal(read(games,games,ledger,[leader,leader]),null);
 assert.equal(read(games,games,ledger,[{...leader,identity_review_required:true}]),null);
 assert.equal(read(games,games,ledger,[{...leader,source_game_players:[{game_id:'g',user_id:'old-alias'}]}]),null);
 assert.deepEqual(read([],[],{games:[],transfers:[]},[]),{payable:0,receivable:0,awaiting:0,confirmationPay:0,confirmationReceive:0,disputed:0,disputedCount:0});
});
test('combined club totals withhold incomplete or overflowing records and preserve confirmations',()=>{
 const a={payable:100,receivable:200,awaiting:300,confirmationPay:100,confirmationReceive:200,disputed:30,disputedCount:1},b={payable:4,receivable:5,awaiting:6,confirmationPay:2,confirmationReceive:4,disputed:0,disputedCount:0};
 assert.deepEqual(consolidatedPersonalClubBalance([a,b]),{payable:104,receivable:205,awaiting:306,confirmationPay:102,confirmationReceive:204,disputed:30,disputedCount:1});
 assert.equal(consolidatedPersonalClubBalance([a,null]),null);
 assert.equal(consolidatedPersonalClubBalance([]),null);
 assert.equal(consolidatedPersonalClubBalance([a,{...b,payable:Number.MAX_SAFE_INTEGER}]),null);
});
test('shared cost proposal and exact-cent saved allocation remain separate from poker records',()=>{
 const members=[{user_id:'self',display_name:'QA self'},{user_id:'other',display_name:'QA other'}],d={title:'QA meal',category:'food',amount_cents:1001,paid_by_user_id:'self',member_ids:['self','other']},shares=expenseShares(1001,d.member_ids);
 assert.equal(expenseAmount('10.01'),1001);assert.throws(()=>expenseAmount('1.001'));assert.deepEqual(shares,[{user_id:'other',share_cents:501},{user_id:'self',share_cents:500}]);assert.deepEqual(verifiedProposal(d,members),shares);
 assert.throws(()=>verifiedProposal({...d,member_ids:['other','foreign']},members));
 const e={id:'expense',event_id:'club',game_id:null,category:'food',title:d.title,notes:null,amount_cents:1001,paid_by_user_id:'self',created_by:'self',status:'proposed',created_at:1767225600,shares:shares.map(x=>({...x,status:'proposed',responded_at:null}))},value={members,expenses:[e],note:'Consent only'};
 assert(verifyProposalSaved(value,'club','self','expense',d));assert(!verifyProposalSaved(value,'club','other','expense',d));assert.throws(()=>checkedExpenses({...value,expenses:[{...e,shares:[{...e.shares[0],share_cents:500},e.shares[1]]}]},'club'));
});
test('personal annual and monthly records reconcile exact links and never export identifiers',()=>{
 const games=[g('g')],leader={user_id:'self',display_name:'QA self',games_played:1,games_won:1,total_net:2000,biggest_win:2000,biggest_loss:0,source_game_players:[{game_id:'g',user_id:'self'}]},p={game_id:'g',user_id:'self',display_name:'QA self',seat_number:1,buy_ins:1,buy_in_total:10000,cashout:12000,net:2000},details=[{...games[0],players:[p]}];
 const rows=personalRows('club','self',games,[leader],details);assert.equal(rows.length,1);assert.deepEqual(recordGroups(rows),{months:[{period:'2026-01',count:1,net:2000}],years:[{period:'2026',count:1,net:2000}]});const csv=personalCsv(rows);assert.match(csv,/2026-01-01,100\.00,120\.00,20\.00,no/);assert(!/QA self|self|club/.test(csv));
 assert.throws(()=>personalRows('club','self',games,[{...leader,total_net:2001}],details));assert.throws(()=>personalRows('club','self',games,[leader],[{...details[0],players:[{...p,cashout:12001}]}]));assert.throws(()=>personalRows('club','self',games,[leader],[]));
});
