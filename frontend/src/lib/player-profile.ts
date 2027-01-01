import {api,type Game,type GamePlayer,type EventMember,type LeaderboardEntry,type Transfer} from './api';
import {loadRoomTransfers,type RoomTransferRecord} from './room-payment-schedule';
import {paymentProjection} from './payment-state';
import {verifiedPlayerAccess,playerSettlementProjection} from './player-financial-view';

/** Presentation-only read model. All amounts are integer cents from authenticated
 * settled games. A leaderboard identity is never joined by display name. */
export type ProfileRecord={game:Game;player:GamePlayer;net:number;buyIn:number|null;cashOut:number|null;derivedBuyIn:boolean;buyInCount:number|null};
export type PlayerProfileData={
 roomId:string;roomName:string;viewerId:string;playerId:string;name:string;member:EventMember|null;
 leader:LeaderboardEntry|null;rank:number|null;canReviewPayments:boolean;canExport:boolean;
 rows:ProfileRecord[];complete:boolean;missing:number;warning:string;games:Game[];
};
const cents=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const nonnegative=(n:unknown):n is number=>cents(n)&&n>=0;
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');};
export function profileHref(roomId:string,playerId:string,from:'players'|'results'='results'){
 return '/results/player/'+encodeURIComponent(playerId)+'?room='+encodeURIComponent(roomId)+'&from='+from;
}
export function profileRecord(game:Game,player:GamePlayer):ProfileRecord|null{
 if(game.id!==player.game_id||game.status!=='settled'||!cents(player.net))return null;
 const net=player.net,cashOut=nonnegative(player.cashout)?player.cashout:null;
 const stored=nonnegative(player.buy_in_total)?player.buy_in_total:null;
 const derived=stored===null&&cashOut!==null&&nonnegative(cashOut-net);
 let buyIn=stored??(derived?cashOut!-net:null);
 // Never present a contradictory pair as verified expenditure.
 if(cashOut!==null&&buyIn!==null&&cashOut-buyIn!==net)buyIn=null;
 return {game,player,net,buyIn,cashOut,derivedBuyIn:derived&&buyIn!==null,buyInCount:nonnegative(player.buy_ins)?player.buy_ins:null};
}
function sum(rows:ProfileRecord[],get:(row:ProfileRecord)=>number|null):number|null{
 let value=0;
 for(const row of rows){const n=get(row);if(n===null||!cents(n)||!cents(value+n))return null;value+=n;}
 return value;
}
export function profileTotals(rows:ProfileRecord[],complete:boolean){
 const net=complete?sum(rows,r=>r.net):null;
 const buyIn=complete?sum(rows,r=>r.buyIn):null,cashOut=complete?sum(rows,r=>r.cashOut):null;
 const buyInCount=complete?sum(rows,r=>r.buyInCount):null;
 const profitable=complete?rows.filter(r=>r.net>0).length:null;
 const losses=complete?rows.filter(r=>r.net<0).length:null;
 return {net,buyIn,cashOut,buyInCount,profitable,losses,even:complete?rows.filter(r=>r.net===0).length:null,
  average:net!==null&&rows.length?Math.round(net/rows.length):null,
  best:complete&&rows.some(r=>r.net>0)?Math.max(...rows.map(r=>r.net)):null,
  worst:complete&&rows.some(r=>r.net<0)?Math.min(...rows.map(r=>r.net)):null};
}
export async function loadPlayerProfile(roomId:string,requestedId:string,signal?:AbortSignal):Promise<PlayerProfileData>{
 if(!roomId||!requestedId)throw Error('Select a poker club and player.');
 const [viewer,rooms]=await Promise.all([api.auth.me(),api.events.list()]);check(signal);
 const room=rooms.find(x=>x.id===roomId);
 if(!viewer?.id||!room)throw Error('This club is not available to your account.');
 const playerId=requestedId==='me'?viewer.id:requestedId;
 const [details,leaders,all]=await Promise.all([api.events.get(roomId),api.events.leaderboard(roomId),api.games.list(roomId,'settled')]);check(signal);
 if(details.id!==roomId||!Array.isArray(details.members)||!Array.isArray(leaders)||!Array.isArray(all))throw Error('Club records could not be verified.');
 const member=details.members.find(m=>m.id===playerId)||null;
 const candidates=leaders.filter(p=>p.user_id===playerId);
 if(candidates.length>1)throw Error('This player identity needs host review before opening financial records.');
 const leader=candidates[0]||null;
 if(!member&&!leader)throw Error('No player with this identity exists in the selected club.');
 const name=member?.name||leader!.display_name;
 const games=all.filter(g=>g.event_id===roomId&&g.status==='settled');
 const host=room.role==='host'||room.role==='cohost';
 const canReviewPayments=host||viewer.id===playerId;
 const out:PlayerProfileData={roomId,roomName:room.name,viewerId:viewer.id,playerId,name,member,leader,
  rank:leader?[...leaders].sort((a,b)=>b.total_net-a.total_net||b.games_won-a.games_won||a.display_name.localeCompare(b.display_name)).findIndex(x=>x.user_id===playerId)+1:null,
  canReviewPayments,canExport:canReviewPayments,rows:[],complete:false,missing:0,warning:'',games};
 if(!leader){out.warning='No linked settled results for this account yet.';return out;}
 if(leader.identity_review_required||!Array.isArray(leader.source_game_players)){
  out.warning='Linked player history requires host verification. No ambiguous or name-only records have been combined.';return out;
 }
 const refs=new Map<string,Set<string>>();
 for(const row of leader.source_game_players){
  if(!row||typeof row.game_id!=='string'||!row.game_id||typeof row.user_id!=='string'||!row.user_id){out.missing++;continue;}
  const ids=refs.get(row.game_id)||new Set<string>();ids.add(row.user_id);refs.set(row.game_id,ids);
 }
 const byGame=new Map(games.map(g=>[g.id,g]));
 const wanted=[...refs.keys()];
 for(let offset=0;offset<wanted.length;offset+=4){
  check(signal);
  const part=wanted.slice(offset,offset+4);
  const loaded=await Promise.allSettled(part.map(async id=>{
   const game=byGame.get(id),ids=refs.get(id);
   if(!game||ids?.size!==1)throw Error('Linked game unavailable or ambiguous.');
   const saved=await api.games.get(id,{signal,cache:'no-store'});
   if(saved.id!==id||saved.event_id!==roomId||saved.status!=='settled'||!Array.isArray(saved.players))throw Error('Saved game not verified.');
   const matches=saved.players.filter(p=>ids.has(p.user_id));
   if(matches.length!==1)throw Error('Saved player identity not verified.');
   const row=profileRecord(saved,matches[0]);if(!row)throw Error('Saved net result unavailable.');
   return row;
  }));
  check(signal);
  for(const result of loaded){if(result.status==='fulfilled')out.rows.push(result.value);else out.missing++;}
 }
 out.rows.sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at);
 const totals=profileTotals(out.rows,true);
 out.complete=out.missing===0&&out.rows.length===leader.games_played&&totals.net===leader.total_net&&totals.profitable===leader.games_won;
 if(!out.complete)out.warning='Some linked records are missing, ambiguous or do not reconcile to the saved standings. Overall financial totals are withheld.';
 return out;
}
export type ProfilePayments={rows:RoomTransferRecord[];complete:boolean;warning:string};
export async function loadProfilePayments(profile:PlayerProfileData,signal?:AbortSignal):Promise<ProfilePayments>{
 // The server's existing room-ledger authorisation remains authoritative.
 // Do not even request the ledger for another ordinary member's profile.
 if(!profile.canReviewPayments)throw Error('Private settlement records are available to that player and authorised hosts only.');
 const access=async()=>verifiedPlayerAccess(profile.viewerId,profile.roomId,profile.playerId,await api.auth.me(),await api.events.list());
 const role=await access();const data=await loadRoomTransfers(profile.roomId,profile.games,signal);check(signal);if(await access()!==role)throw Error('Club access changed. Reopen this player.');check(signal);
 const rows=data.records.filter(({transfer})=>transfer.from===profile.playerId||transfer.to===profile.playerId)
  .sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at);
 // Alias history is deliberately not treated as a payment obligation for the
 // current account. Missing legacy payment evidence is not a paid balance.
 const alias=!!profile.leader?.source_game_players?.some(x=>x.user_id!==profile.playerId);
 const legacy=rows.some(({transfer})=>transfer.status==='legacy');
 const complete=data.unavailable.length===0&&!alias&&!legacy&&!profile.leader?.identity_review_required;
 const warning=[data.unavailable.length?data.unavailable.length+' club game(s) have unavailable or historical payment evidence.':null,
  alias?'Historical aliases are not combined into this account’s payment balance.':null,
  legacy?'Historical transfers without verified payment status are excluded from complete balances.':null,
  profile.leader?.identity_review_required?'Player identity requires host review.':null].filter(Boolean).join(' ');
 return {rows,complete,warning};
}
export function paymentTotals(data:ProfilePayments,playerId:string){
 const p=playerSettlementProjection(data.rows.map(r=>({...r.transfer,game_id:r.game.id})),playerId,data.complete);
 const verified=p&&!p.unverifiedCount?p:null;
 return {toPay:verified?.payable??null,toReceive:verified?.receivable??null,awaiting:verified?.confirmation??null,paid:verified?.paidOut??null,received:verified?.paidIn??null,disputed:verified?.disputed??null};
}
export function playerMonth(ts:number){return new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'short'}).format(ts*1000);}
export function profileMonths(rows:ProfileRecord[]){
 const groups=new Map<string,ProfileRecord[]>();
 for(const row of rows){const key=playerMonth(row.game.scheduled_at);groups.set(key,[...(groups.get(key)||[]),row]);}
 return [...groups].map(([label,items])=>({label,items,totals:profileTotals(items,true)}));
}
