import {describe,it,expect} from 'vitest';
import {reviewedTournamentPositions,setupReady,entryReady,type TournamentSnapshot} from './reviewed-tournament';
function fixture():TournamentSnapshot{
 const players=['A','B','C'].map((name,i)=>({user_id:'u'+i,display_name:name,seat_number:i+1,buy_ins:1,buy_in_total:1000,cashout:null,net:null,settled_at:null}));
 return {game_id:'g',event_id:'r',status:'active',seats:9,results_token:null,state:{status:'paused',current_level:1,starting_chips:1000,buy_in_amount:1000,rebuy_allowed:1,rebuy_levels:1,addon_allowed:1,addon_chips:500,payout_structure:'[{"place":1,"pct":60},{"place":2,"pct":40}]',total_chips_in_play:4500,started_at:1,level_started_at:1,paused_elapsed:10},levels:[{level_num:1,small_blind:25,big_blind:50,ante:0,duration_secs:900,is_break:0}],players,rebuys:[{id:'r1',player_name:'B',type:'rebuy',chips:1000,amount_paid:1000},{id:'a1',player_name:'C',type:'addon',chips:500,amount_paid:501}],eliminations:[{id:'e1',player_name:'C',finishing_position:3},{id:'e2',player_name:'B',finishing_position:2}],hands:3,open_hands:0,historical:0,settlements:0,transfers:0,carryover:0,reopened:0};
}
describe('reviewed recorded tournament closure',()=>{
 it('reconciles saved receipts exactly once, with integer cents and existing identities',()=>{
  const s=fixture(),r=reviewedTournamentPositions(s);
  expect(r.total_buyins).toBe(4501);expect(r.total_cashouts).toBe(4501);expect(r.variance).toBe(0);
  expect(r.positions.map(p=>[p.user_id,p.place,p.buy_in_total,p.cashout])).toEqual([['u0',1,1000,2701],['u1',2,2000,1800],['u2',3,1501,0]]);
  s.players[1].buy_ins=2;s.players[1].buy_in_total=2000;
  expect(reviewedTournamentPositions(s).positions).toEqual(r.positions)
 });
 it('refuses ambiguous money, names, unfinished hands, clock or placements and historical/reopened records',()=>{
  const mutations:Array<(s:TournamentSnapshot)=>void>=[s=>{s.players[1].buy_in_total=2000},s=>{s.players[1].display_name='b'},s=>{s.eliminations[0].finishing_position=2},s=>{s.eliminations.pop()},s=>{s.open_hands=1},s=>{s.state!.status='running'},s=>{s.state!.total_chips_in_play=9999},s=>{s.players[0].cashout=1},s=>{s.carryover=1},s=>{s.historical=1},s=>{s.reopened=1}];
  for(const mutate of mutations){const s=fixture();mutate(s);expect(()=>reviewedTournamentPositions(s)).toThrow()}
 });
 it('allows a saved configuration only before confirmed entries and locks entry records once the clock starts',()=>{
  const s=fixture();s.state!.status='setup';s.state!.started_at=null;s.hands=0;s.rebuys=[];s.eliminations=[];
  expect(()=>setupReady(s)).toThrow();expect(()=>entryReady(s)).not.toThrow();
  s.players.forEach(p=>{p.buy_ins=0;p.buy_in_total=0});expect(()=>setupReady(s)).not.toThrow();
  s.state!.status='running';expect(()=>entryReady(s)).toThrow()
 });
});
