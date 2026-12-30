// Read-only proof: never change a saved roster, settlement or payment to
// repair a report. Missing results are not zero results.
const safe=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const nonnegative=(v:unknown):v is number=>safe(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
type EvidenceRow={id:string;results_token:string|null;players_json:string;settlements_json:string;transfers_json:string};
const sum=(xs:number[])=>{let n=0;for(const x of xs){n+=x;if(!safe(n))throw Error('Unsafe amount')}return n};
const objects=(v:unknown):Record<string,any>[]=>{if(!Array.isArray(v)||v.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Invalid evidence');return v};
const parse=(raw:string)=>objects(JSON.parse(raw));
const unique=(rows:Record<string,any>[])=>{const map=new Map<string,Record<string,any>>();for(const row of rows){if(!id(row.user_id)||map.has(row.user_id))throw Error('Invalid roster identity');map.set(row.user_id,row)}return map};

export function verifiedUnusedSeats(row:EvidenceRow):string[]{
 try{
  if(!id(row.id)||!id(row.results_token))return [];
  const players=parse(row.players_json),snapshots=parse(row.settlements_json),transfers=parse(row.transfers_json);
  if(snapshots.length!==1)return [];
  const entry=snapshots[0],s=JSON.parse(entry.payload_json);
  if(!s||s.game_id!==row.id||s.settlement_id!==entry.id||s.results_token!==row.results_token||!safe(s.settled_at)||s.settled_at<=0)return [];
  if(s.variance!==undefined&&s.variance!==0)return [];
  const byPlayer=unique(players),original=unique(objects(s.results));
  if(original.size<2||byPlayer.size<=original.size)return [];
  const blank:string[]=[];
  for(const [uid,p] of byPlayer){
   const settled=original.get(uid);
   if(!settled){
    if(p.buy_ins!==0||p.buy_in_total!==0||p.cashout!==null||p.net!==null||p.settled_at!==null||p.audit_exists!==0)return [];
    blank.push(uid);continue;
   }
   if(!nonnegative(p.buy_ins)||!nonnegative(p.buy_in_total)||!nonnegative(p.cashout)||!safe(p.net)||
      !safe(p.cashout-p.buy_in_total)||p.cashout-p.buy_in_total!==p.net||p.settled_at!==s.settled_at||
      !['buy_ins','buy_in_total','cashout','net'].every(k=>p[k]===settled[k]))return [];
  }
  if([...original.keys()].some(uid=>!byPlayer.has(uid))||sum([...original.keys()].map(uid=>byPlayer.get(uid)!.net))!==0)return [];
  const balance=new Map<string,number>([...original.keys()].map(uid=>[uid,0]));
  function transferKey(t:Record<string,any>,saved:boolean){
   const from=saved?t.from_user:t.from,to=saved?t.to_user:t.to;
   if(!id(from)||!id(to)||from===to||!original.has(from)||!original.has(to)||!safe(t.amount)||t.amount<=0)throw Error('Invalid transfer');
   if(saved){
    balance.set(from,sum([balance.get(from)!, -t.amount]));
    balance.set(to,sum([balance.get(to)!,t.amount]));
   }
   return JSON.stringify([from,to,t.amount]);
  }
  const actual=transfers.map(t=>transferKey(t,true)).sort(),expected=objects(s.transfers).map(t=>transferKey(t,false)).sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected)||[...balance].some(([uid,net])=>net!==byPlayer.get(uid)!.net))return [];
  return blank.sort();
 }catch{return []}
}

// A single scoped SELECT provides a consistent snapshot. Only settled cash
// sessions with null results qualify. Imported, tournament and hand-tracked
// records remain subject to manual review.
export const REPORTING_UNUSED_SQL = "SELECT g.id,g.results_token, "+
 "(SELECT json_group_array(json_object('user_id',p.user_id,'buy_ins',p.buy_ins,'buy_in_total',p.buy_in_total,'cashout',p.cashout,'net',p.net,'settled_at',p.settled_at,'audit_exists',EXISTS(SELECT 1 FROM game_financial_audit a WHERE a.game_id=p.game_id AND a.user_id=p.user_id))) FROM game_players p WHERE p.game_id=g.id) players_json, "+
 "(SELECT json_group_array(json_object('id',s.id,'payload_json',s.payload_json)) FROM settlements s WHERE s.game_id=g.id) settlements_json, "+
 "(SELECT json_group_array(json_object('from_user',t.from_user,'to_user',t.to_user,'amount',t.amount)) FROM settlement_transfers t WHERE t.game_id=g.id) transfers_json "+
 "FROM games g WHERE g.event_id=? AND (? IS NULL OR g.id=?) AND g.status='settled' "+
 "AND EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.net IS NULL) "+
 "AND NOT EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=g.id) "+
 "AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports h WHERE h.game_id=g.id) "+
 "AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=g.id)";

export async function reportingUnusedSeats(db:D1Database,eventId:string,gameId:string|null=null):Promise<Map<string,string[]>>{
 const verified=new Map<string,string[]>();
 try{
  const {results}=await db.prepare(REPORTING_UNUSED_SQL).bind(eventId,gameId,gameId).all<EvidenceRow>();
  for(const r of results){const excluded=verifiedUnusedSeats(r);if(excluded.length)verified.set(r.id,excluded)}
 }catch{console.warn('PKR unused-seat reporting evidence unavailable')}
 return verified;
}
export function reportingFields(excluded:string[]|undefined):{reporting_unused_player_ids?:string[]}{
 return excluded?.length?{reporting_unused_player_ids:excluded}:{};
}
