import {validatedTournamentPreset,type TournamentPresetConfig,type LevelPreset} from './club-extras-utils';
import {calculateTournamentPayouts} from './tournament-payouts';
import {prepareSettlementPositions} from './settle';
// Read a single canonical, ordered snapshot. The same SQL is used as a
// transaction precondition: no optimistic write can silently overwrite it.
export const tournamentSnapshotSQL=`SELECT json_object(
 'game_id',g.id,'event_id',g.event_id,'status',g.status,'seats',g.seats,'results_token',g.results_token,
 'state',json((SELECT json_object('status',t.status,'current_level',t.current_level,'starting_chips',t.starting_chips,'buy_in_amount',t.buy_in_amount,'rebuy_allowed',t.rebuy_allowed,'rebuy_levels',t.rebuy_levels,'addon_allowed',t.addon_allowed,'addon_chips',t.addon_chips,'payout_structure',t.payout_structure,'total_chips_in_play',t.total_chips_in_play,'started_at',t.started_at,'level_started_at',t.level_started_at,'paused_elapsed',t.paused_elapsed) FROM tournament_state t WHERE t.game_id=g.id)),
 'levels',json((SELECT json_group_array(json(item)) FROM (SELECT json_object('level_num',l.level_num,'small_blind',l.small_blind,'big_blind',l.big_blind,'ante',l.ante,'duration_secs',l.duration_secs,'is_break',l.is_break) AS item FROM tournament_levels l WHERE l.game_id=g.id ORDER BY l.level_num LIMIT 101))),
 'players',json((SELECT json_group_array(json(item)) FROM (SELECT json_object('user_id',p.user_id,'display_name',p.display_name,'seat_number',p.seat_number,'buy_ins',p.buy_ins,'buy_in_total',p.buy_in_total,'cashout',p.cashout,'net',p.net,'settled_at',p.settled_at) AS item FROM game_players p WHERE p.game_id=g.id ORDER BY p.user_id LIMIT 101))),
 'rebuys',json((SELECT json_group_array(json(item)) FROM (SELECT json_object('id',r.id,'player_name',r.player_name,'type',r.type,'chips',r.chips,'amount_paid',r.amount_paid) AS item FROM tournament_rebuys r WHERE r.game_id=g.id ORDER BY r.id LIMIT 1001))),
 'eliminations',json((SELECT json_group_array(json(item)) FROM (SELECT json_object('id',e.id,'player_name',e.player_name,'finishing_position',e.finishing_position) AS item FROM tournament_eliminations e WHERE e.game_id=g.id ORDER BY e.finishing_position,e.id LIMIT 101))),
 'hands',(SELECT COUNT(*) FROM hands WHERE game_id=g.id),
 'open_hands',(SELECT COUNT(*) FROM hands h WHERE h.game_id=g.id AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id)),
 'historical',(SELECT COUNT(*) FROM pkr_historical_imports WHERE game_id=g.id),
 'settlements',(SELECT COUNT(*) FROM settlements WHERE game_id=g.id),
 'transfers',(SELECT COUNT(*) FROM settlement_transfers WHERE game_id=g.id),
 'carryover',(SELECT COUNT(*) FROM paid_carryover WHERE game_id=g.id),
 'reopened',(SELECT COUNT(*) FROM pkr_financial_actor_events WHERE game_id=g.id AND action='reopen_game')
) AS snapshot FROM games g WHERE g.id=?`;
export type TournamentSeat={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total:number;cashout:number|null;net:number|null;settled_at:number|null};
export type TournamentSnapshot={game_id:string;event_id:string;status:string;seats:number;results_token:string|null;state:null|{status:string;current_level:number;starting_chips:number;buy_in_amount:number;rebuy_allowed:number;rebuy_levels:number;addon_allowed:number;addon_chips:number;payout_structure:string;total_chips_in_play:number;started_at:number|null;level_started_at:number|null;paused_elapsed:number};levels:Array<Omit<LevelPreset,'is_break'>&{is_break:number}>;players:TournamentSeat[];rebuys:Array<{id:string;player_name:string;type:string;chips:number;amount_paid:number}>;eliminations:Array<{id:string;player_name:string;finishing_position:number}>;hands:number;open_hands:number;historical:number;settlements:number;transfers:number;carryover:number;reopened:number};
const money=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const text=(x:unknown,max=256):x is string=>typeof x==='string'&&x.length>0&&x.length<=max&&x.trim()===x;
const unique=(rows:string[])=>new Set(rows).size===rows.length;
export async function readTournamentSnapshot(db:D1Database,id:string){
 const row=await db.prepare(tournamentSnapshotSQL).bind(id).first<{snapshot:string}>();
 if(!row?.snapshot)return null;
 const s=JSON.parse(row.snapshot) as TournamentSnapshot;
 if(s.game_id!==id||!text(s.event_id)||!money(s.seats)||s.seats<2||s.seats>15||!s.state||
   !Array.isArray(s.players)||s.players.length>100||!Array.isArray(s.rebuys)||s.rebuys.length>1000||!Array.isArray(s.eliminations)||s.eliminations.length>100||
   !Array.isArray(s.levels)||s.levels.length>100)throw Error('Saved tournament is missing or exceeds review limits.');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.snapshot));
 const review_id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return {snapshot:s,raw:row.snapshot,review_id};
}
export function configOf(s:TournamentSnapshot):TournamentPresetConfig{
 const t=s.state;
 if(!t||![0,1].includes(t.rebuy_allowed)||![0,1].includes(t.addon_allowed)||s.levels.some(l=>![0,1].includes(l.is_break)))throw Error('Saved configuration needs review.');
 const config=validatedTournamentPreset({format:t.rebuy_allowed?'rebuy':'tournament',starting_chips:t.starting_chips,buy_in_amount:t.buy_in_amount,rebuy_allowed:!!t.rebuy_allowed,rebuy_levels:t.rebuy_levels,addon_allowed:!!t.addon_allowed,addon_chips:t.addon_chips,payout_structure:JSON.parse(t.payout_structure),levels:s.levels.map(l=>({...l,is_break:!!l.is_break}))});
 if(!config)throw Error('Saved tournament structure is invalid. Review the configuration.');
 return config;
}
function validRoster(s:TournamentSnapshot){
 if(s.players.length>100||!unique(s.players.map(p=>p.user_id))||!unique(s.players.map(p=>p.display_name.toLowerCase()))||
 !unique(s.players.filter(p=>p.seat_number!==null).map(p=>String(p.seat_number)))||
 s.players.some(p=>!text(p.user_id)||!text(p.display_name,120)||!money(p.buy_ins)||!money(p.buy_in_total)||
 (p.seat_number!==null&&(!money(p.seat_number)||p.seat_number<1||p.seat_number>s.seats))||
 (p.cashout!==null&&!money(p.cashout))||p.net!==null||p.settled_at!==null||
 (p.buy_ins===0&&(p.buy_in_total!==0||p.cashout!==null))))throw Error('Saved roster or financial records require review.');
}
function baseOpen(s:TournamentSnapshot){
 if(!['scheduled','lobby','active'].includes(s.status)||s.results_token!==null||s.historical||s.settlements||s.transfers||s.carryover||s.reopened)throw Error('Closed, imported or reopened records require the existing reviewed correction workflow.');
 validRoster(s);
}
export function setupReady(s:TournamentSnapshot){
 baseOpen(s);
 if(s.state?.status!=='setup'||s.hands||s.rebuys.length||s.eliminations.length||s.players.some(p=>p.buy_ins!==0||p.buy_in_total!==0||p.cashout!==null))throw Error('Change the structure before recording entries or starting the clock.');
}
export function entryReady(s:TournamentSnapshot){
 baseOpen(s);
 const c=configOf(s);
 if(s.status!=='active'||s.state?.status!=='setup'||s.hands||s.rebuys.length||s.eliminations.length||
 s.players.some(p=>p.cashout!==null||p.buy_ins>1||(p.buy_ins===1&&p.buy_in_total!==c.buy_in_amount)))throw Error('Record initial entries before starting the clock. Existing entries must match the saved fee.');
 return c;
}
export function reviewedTournamentPositions(s:TournamentSnapshot){
 baseOpen(s);
 const c=configOf(s),t=s.state!;
 if(s.status!=='active'||t.status!=='paused'||!money(t.started_at)||s.open_hands)throw Error('Pause the recorded clock and resolve every open hand before finalising.');
 const roster=s.players.filter(p=>p.buy_ins>0);
 if(roster.length<2||roster.some(p=>p.seat_number===null)||s.eliminations.length!==roster.length-1)throw Error('Complete the recorded finishing order for all registered players.');
 if(!unique(s.eliminations.map(e=>e.id))||!unique(s.eliminations.map(e=>e.player_name))||!unique(s.eliminations.map(e=>String(e.finishing_position)))||
 s.eliminations.some(e=>!text(e.id)||!roster.some(p=>p.display_name===e.player_name)||!money(e.finishing_position)||e.finishing_position<2||e.finishing_position>roster.length))throw Error('Finishing order contains an invalid or duplicate player or place.');
 if(!unique(s.rebuys.map(r=>r.id))||s.rebuys.some(r=>!text(r.id)||!roster.some(p=>p.display_name===r.player_name)||!['rebuy','addon'].includes(r.type)||!money(r.amount_paid)||!money(r.chips)||r.chips<=0||
 (r.type==='rebuy'&&(!c.rebuy_allowed||r.chips!==c.starting_chips))||(r.type==='addon'&&(!c.addon_allowed||r.chips!==c.addon_chips))))throw Error('Additional entry records do not match the reviewed tournament.');
 const chipTotal=roster.length*c.starting_chips+s.rebuys.reduce((n,r)=>n+r.chips,0);
 if(!money(chipTotal)||chipTotal!==t.total_chips_in_play)throw Error('Recorded chip totals do not reconcile.');
 const pool=calculateTournamentPayouts(roster.length,c.buy_in_amount,s.rebuys.map(r=>r.amount_paid),c.payout_structure);
 const results=roster.map(p=>{
  const extras=s.rebuys.filter(r=>r.player_name===p.display_name);
  const amount=c.buy_in_amount+extras.reduce((n,r)=>n+r.amount_paid,0),count=1+extras.length;
  // Support initial-entry-only records and exact already-aggregated records.
  // Never add recorded receipts twice or accept an ambiguous mixed balance.
  if(!money(amount)||!((p.buy_ins===1&&p.buy_in_total===c.buy_in_amount)||(p.buy_ins===count&&p.buy_in_total===amount)))throw Error('An entry amount is ambiguous or does not match its saved receipts.');
  const place=s.eliminations.find(e=>e.player_name===p.display_name)?.finishing_position??1;
  const cashout=pool.payouts.find(r=>r.place===place)?.amount??0;
  if(p.cashout!==null&&p.cashout!==cashout)throw Error('Existing cash-out differs from the recorded finishing order.');
  return {user_id:p.user_id,display_name:p.display_name,buy_ins:count,buy_in_total:amount,cashout,place};
 });
 const balanced=prepareSettlementPositions(results,0);
 if(balanced.total_buyins!==pool.prize_pool_cents||balanced.variance!==0)throw Error('Saved totals do not reconcile.');
 return {...balanced,positions:balanced.positions.map(p=>({...p,place:results.find(r=>r.user_id===p.user_id)!.place})).sort((a,b)=>a.place-b.place)};
}
export function reviewReadiness(s:TournamentSnapshot){
 let setup_reason='',entry_reason='',close_reason='',close:null|ReturnType<typeof reviewedTournamentPositions>=null;
 try{setupReady(s)}catch(e){setup_reason=e instanceof Error?e.message:'Setup unavailable.'}
 try{entryReady(s)}catch(e){entry_reason=e instanceof Error?e.message:'Entry unavailable.'}
 try{close=reviewedTournamentPositions(s)}catch(e){close_reason=e instanceof Error?e.message:'Final review unavailable.'}
 return {setup_allowed:!setup_reason,setup_reason,entry_allowed:!entry_reason,entry_reason,close,close_reason};
}
