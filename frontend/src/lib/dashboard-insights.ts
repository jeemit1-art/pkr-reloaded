// D08-D15: read-only dashboard projections. No change to gameplay or
// recorded balances. All personal results are verified against saved identities.
import {homePaymentActionCounts,homeTaskList,verifyHomeAttendance,homeInboxCounts,countLabel,type HomePaymentActionCounts,type HomeAttendance,type HomeIdentity,type HomeRole} from './home-attention-contract';
import {homePaymentAmounts,type HomePaymentAmounts} from './payment-state';
import {readApprovedClubSummaries} from './cross-club-balances';
import {collectReportingPages,type ReportPage} from './batch4-report-pages';
export type DashboardClub={id:string;name:string;role?:string;status?:string};
export type DashboardGame={id:string;event_id:string;status:string;scheduled_at:number;location?:string|null;created_at?:number;player_count?:number;reporting_unused_player_ids?:string[];historical_import?:boolean;payment_history?:string};
export type DashboardLeader={user_id:string;games_played:number;games_won:number;total_net:number;identity_review_required?:boolean;source_game_players?:{game_id:string;user_id:string}[]};
export type DashboardPlayer={game_id:string;user_id:string;net:number|null;settled_at?:number|null;buy_ins?:number;buy_in_total?:number|null;cashout?:number|null};
export type DashboardDetail=DashboardGame&{players:DashboardPlayer[]};
export type DashboardTransfer={id?:string;game_id?:string;from:string;to:string;amount:number;status?:string;created_at?:number|null;paid_at?:number|null};
export type DashboardLedger={games:DashboardGame[];transfers:DashboardTransfer[]};
export type DashboardMember={id:string;role:string;joined_at?:number|null};
export type PersonalPerformance={net:number;count:number;latest:{gameId:string;net:number;scheduled_at:number}|null;period:'All time'};
export type Activity={id:string;roomId:string;kind:'game'|'payment'|'membership';title:string;detail:string;at:number;gameId?:string;transferId?:string};
export type ClubHomeRow={club:DashboardClub;next:DashboardGame|null|undefined;balances:HomePaymentAmounts|null;tasks:number|null};
export type DashboardIO={person:()=>Promise<{id:string}>;rooms:()=>Promise<DashboardClub[]>;games:(roomId:string)=>Promise<DashboardGame[]>;history:(roomId:string)=>Promise<DashboardGame[]>;leaders:(roomId:string)=>Promise<DashboardLeader[]>;detail:(id:string,signal?:AbortSignal)=>Promise<DashboardDetail>;reportPage?:(roomId:string,offset:number,version:string|null,signal?:AbortSignal)=>Promise<ReportPage>;ledger:(roomId:string)=>Promise<DashboardLedger>;members:(roomId:string)=>Promise<{id:string;members:DashboardMember[]}>;attendance:(roomId:string)=>Promise<unknown>;approvals:(roomId:string,memberId:string)=>Promise<number>;inbox:()=>Promise<unknown>};
export type DashboardInsights={performance:PersonalPerformance|null;activity:Activity[]|null;activityPartial:boolean;clubs:ClubHomeRow[]|null};
export const dashboardReadDeadlineMs=24000,dashboardSlowMs=8000;
// A dashboard is a summary, not a blocking financial audit. Bound the whole
// read, cancel further work on scope change, and never convert a timeout to 0.
export function readDashboardWithDeadline<T>(read:(signal:AbortSignal)=>Promise<T>,cancel:AbortSignal,timeoutMs=dashboardReadDeadlineMs):Promise<T>{
 return new Promise((resolve,reject)=>{
  const work=new AbortController();let done=false,timer:ReturnType<typeof setTimeout>|undefined;
  const finish=(action:()=>void)=>{if(done)return;done=true;if(timer!==undefined)clearTimeout(timer);cancel.removeEventListener('abort',stop);action()};
  const stop=()=>finish(()=>{work.abort();reject(new Error('Dashboard read cancelled.'))});
  if(cancel.aborted){stop();return}
  cancel.addEventListener('abort',stop,{once:true});
  timer=setTimeout(()=>finish(()=>{work.abort();reject(new Error('Saved records took too long to verify. Please retry.'))}),timeoutMs);
  void Promise.resolve().then(()=>{if(work.signal.aborted)throw Error('Dashboard read cancelled.');return read(work.signal)}).then(v=>finish(()=>resolve(v)),e=>finish(()=>reject(e)));
 });
}
// Retain the last completed read only for the same uninterrupted approved
// account/club/role. A -> B -> A is a new scope instance, not a cache hit.
// Completed failure or incomplete verification replaces the old snapshot.
export type DashboardScopeEpoch={scope:string;epoch:number};
export function dashboardScopeEpoch(previous:DashboardScopeEpoch,scope:HomeIdentity):DashboardScopeEpoch{
 const next=JSON.stringify([scope.roomId,scope.memberId,scope.role]);
 return next===previous.scope?previous:{scope:next,epoch:previous.epoch+1};
}
export type DashboardSnapshot<T>={owner:string;key:string;data:T|null;failed?:boolean};
export function selectDashboardSnapshot<T>(snapshot:DashboardSnapshot<T>|null,owner:string,key:string){
 const same=snapshot?.owner===owner?snapshot:null;
 const loading=same?.key!==key;
 return {data:same?.data??null,loading,loadFailed:!loading&&same?.failed===true};
}
export function dashboardPerformanceView(performance:PersonalPerformance|null|undefined,loading:boolean,slow:boolean,failed:boolean){
 if(loading&&performance)return {state:'refreshing',message:''};
 if(loading)return {state:slow?'slow':'loading',message:slow?'Still checking your saved results…':'Checking your saved results…'};
 if(failed)return {state:'failed',message:'Saved results could not be checked. Retry to verify your records.'};
 if(!performance)return {state:'review',message:'Complete personal results unavailable. No estimated total is shown.'};
 return {state:performance.count===0?'empty':'ready',message:performance.count===0?'No verified saved sessions for your account in this club.':''};
}
const id=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=256;
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x);
const natural=(x:unknown):x is number=>integer(x)&&x>=0;
const stamp=(x:unknown):x is number=>integer(x)&&x>0&&x<=253402300799;
const roles=['host','cohost','member'];
export {countLabel};
export function clubLabel(r:DashboardClub,all:readonly DashboardClub[]){return all.some(x=>x.id!==r.id&&x.name.trim().toLowerCase()===r.name.trim().toLowerCase())?r.name+' · '+r.id:r.name}
export function approvedClubs(raw:DashboardClub[]){
 if(!Array.isArray(raw)||raw.some(r=>!r||!id(r.id)||!id(r.name))||new Set(raw.map(r=>r.id)).size!==raw.length)throw Error('Approved club list unavailable.');
 return raw.filter(r=>r.status!=='ended'&&roles.includes(r.role||''));
}
export function dashboardGames(raw:DashboardGame[],roomId:string){
 if(!Array.isArray(raw)||raw.some(g=>!g||!id(g.id)||g.event_id!==roomId||!stamp(g.scheduled_at)||!['scheduled','lobby','active','settled','cancelled'].includes(g.status))||new Set(raw.map(g=>g.id)).size!==raw.length)throw Error('Saved game list unavailable.');
 return raw;
}
function sameHistory(games:DashboardGame[],history:DashboardGame[],roomId:string){
 const expected=dashboardGames(games,roomId).filter(g=>g.status==='settled'),saved=dashboardGames(history,roomId);
 if(saved.some(g=>g.status!=='settled')||expected.length!==saved.length||expected.some(g=>!saved.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at)))throw Error('Saved game lists do not reconcile.');
 return expected;
}
export function verifiedPersonalPerformance(roomId:string,memberId:string,games:DashboardGame[],history:DashboardGame[],leaders:DashboardLeader[],details:DashboardDetail[]):PersonalPerformance|null{
 try{
 const saved=sameHistory(games,history,roomId),byId=new Map(saved.map(g=>[g.id,g]));
 if(!Array.isArray(leaders)||!Array.isArray(details))return null;
 // Reconcile every recorded roster reference, including the existing server
 // approved unused-seat exclusions. Never match a player by display name.
 const expected=new Map<string,number>(),counts=new Map<string,number>(),unused=new Map<string,Set<string>>();
 for(const g of saved){
  const excluded=g.reporting_unused_player_ids??[],h=history.find(x=>x.id===g.id);
  if(!natural(g.player_count)||!Array.isArray(excluded)||excluded.some(x=>!id(x))||new Set(excluded).size!==excluded.length||JSON.stringify([...excluded].sort())!==JSON.stringify([...(h?.reporting_unused_player_ids??[])].sort())||excluded.length>=g.player_count)return null;
  expected.set(g.id,g.player_count-excluded.length);counts.set(g.id,0);unused.set(g.id,new Set(excluded));
 }
 const owners=new Set<string>(),seen=new Set<string>();let self:DashboardLeader|undefined;
 for(const l of leaders){
  if(!l||!id(l.user_id)||owners.has(l.user_id)||l.identity_review_required||!natural(l.games_played)||!natural(l.games_won)||l.games_won>l.games_played||!integer(l.total_net)||!Array.isArray(l.source_game_players)||l.source_game_players.length!==l.games_played)return null;
  owners.add(l.user_id);if(l.user_id===memberId)self=l;const ownGames=new Set<string>();
  for(const r of l.source_game_players){
   const key=JSON.stringify([r?.game_id,r?.user_id]);
   if(!r||!byId.has(r.game_id)||!id(r.user_id)||ownGames.has(r.game_id)||seen.has(key)||unused.get(r.game_id)?.has(r.user_id))return null;
   seen.add(key);ownGames.add(r.game_id);counts.set(r.game_id,counts.get(r.game_id)!+1);
  }
 }
 if(saved.some(g=>counts.get(g.id)!==expected.get(g.id)))return null;
 if(!self)return details.length===0?{net:0,count:0,latest:null,period:'All time'}:null;
 if(details.length!==self.games_played||new Set(details.map(d=>d.id)).size!==details.length)return null;
 let net=0,wins=0;const rows:NonNullable<PersonalPerformance['latest']>[]=[];
 for(const r of self.source_game_players!){
  const g=byId.get(r.game_id)!,d=details.find(x=>x.id===g.id);
  if(!d||d.event_id!==roomId||d.status!=='settled'||d.scheduled_at!==g.scheduled_at||!Array.isArray(d.players)||d.players.length!==g.player_count||new Set(d.players.map(p=>p.user_id)).size!==d.players.length)return null;
  const p=d.players.find(p=>p.user_id===r.user_id);
  if(!p||p.game_id!==g.id||!integer(p.net))return null;
  // Legacy sessions sometimes stored zero as an unknown buy-in total
  // despite positive recorded entries. Results already treats this as
  // unavailable buy-in evidence, not a real zero cash contribution.
  // Retain the saved net and verify it against the canonical source refs,
  // count and wins below; never estimate a buy-in or change any saved row.
  const legacyUnknownBuyin=p.buy_in_total===0&&natural(p.buy_ins)&&p.buy_ins!>0;
  if(natural(p.buy_in_total)&&natural(p.cashout)&&!legacyUnknownBuyin&&p.cashout-p.buy_in_total!==p.net)return null;
  if(!integer(net+p.net))return null;net+=p.net;if(p.net>0)wins++;
  rows.push({gameId:g.id,net:p.net,scheduled_at:g.scheduled_at});
 }
 if(net!==self.total_net||wins!==self.games_won)return null;
 rows.sort((a,b)=>b.scheduled_at-a.scheduled_at||a.gameId.localeCompare(b.gameId));
 return {net,count:rows.length,latest:rows[0]??null,period:'All time'};
 }catch{return null}
}
export function personalBalance(ledger:DashboardLedger,roomId:string,memberId:string,games:DashboardGame[],history:DashboardGame[]){
 const expected=sameHistory(games,history,roomId),list=dashboardGames(ledger.games,roomId);
 if(list.length!==expected.length||list.some(g=>g.status!=='settled'||!expected.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at))||!Array.isArray(ledger.transfers))throw Error('Saved payment history unavailable.');
 const seen=new Set<string>();for(const t of ledger.transfers){
  if(!t||!id(t.id)||seen.has(t.id)||!list.some(g=>g.id===t.game_id&&!g.historical_import&&g.payment_history!=='unverified')||!id(t.from)||!id(t.to)||t.from===t.to||!natural(t.amount)||!t.amount||!['owed','not_received','payer_claimed','paid','legacy'].includes(t.status||''))throw Error('Saved transfer unavailable.');
  seen.add(t.id);
 }
 if(list.some(g=>g.historical_import||g.payment_history==='unverified')||expected.some(g=>g.historical_import||g.payment_history==='unverified'))return null;
 return homePaymentAmounts(ledger.transfers,memberId);
}
export function recentActivity(roomId:string,memberId:string,games:DashboardGame[],ledger:DashboardLedger|null,members:DashboardMember[]|null,now=Math.floor(Date.now()/1000)){
 const result:Activity[]=[],gameIds=new Set(games.filter(g=>g.event_id===roomId).map(g=>g.id));let partial=!ledger||!members;
 const add=(v:Activity)=>{if(stamp(v.at)&&v.at<=now&&v.roomId===roomId)result.push(v);else partial=true};
 for(const g of games){
  if(g.event_id!==roomId||!id(g.id))continue;
  if(g.status==='cancelled')continue;
  if(g.status==='settled')add({id:'game:'+g.id,roomId,kind:'game',title:'Saved game result',detail:(g.location||'Game venue not recorded')+' · scheduled session date',at:g.scheduled_at,gameId:g.id});
  else if(stamp(g.created_at))add({id:'game:'+g.id,roomId,kind:'game',title:'Game scheduled',detail:g.location||'Game venue not recorded',at:g.created_at,gameId:g.id});
  else partial=true;
 }
 for(const t of ledger?.transfers||[]){
  if(t.from!==memberId&&t.to!==memberId)continue;
  if(!id(t.id)||!id(t.game_id)||!gameIds.has(t.game_id)){partial=true;continue}
  if(!natural(t.amount)||t.amount<=0||!['owed','not_received','payer_claimed','paid','legacy'].includes(t.status||'')){partial=true;continue}
  const direction=t.from===memberId?'Your payable':'Your receivable';
  if(stamp(t.created_at))add({id:'transfer:'+t.id+':created',roomId,kind:'payment',title:'Payment record created',detail:direction+' · original recorded obligation',at:t.created_at,gameId:t.game_id,transferId:t.id});
  else partial=true;
  if(t.status==='paid'){if(stamp(t.paid_at))add({id:'transfer:'+t.id+':paid',roomId,kind:'payment',title:'Payment marked received',detail:direction+' · saved confirmation',at:t.paid_at,gameId:t.game_id,transferId:t.id});else partial=true}
 }
 const own=members?.filter(m=>m.id===memberId);
 if(own?.length===1&&stamp(own[0].joined_at))add({id:'membership:'+memberId,roomId,kind:'membership',title:'Club membership joined',detail:'Your approved membership',at:own[0].joined_at});
 else partial=true;
 const unique=new Map<string,Activity>(),conflicts=new Set<string>();
 for(const e of result){const prev=unique.get(e.id);if(prev&&JSON.stringify(prev)!==JSON.stringify(e)){conflicts.add(e.id);partial=true}else unique.set(e.id,e)}
 return {rows:[...unique.values()].filter(e=>!conflicts.has(e.id)).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)).slice(0,8),partial};
}
export async function verifyDashboardScope(io:DashboardIO,s:HomeIdentity){
 const [person,rooms]=await Promise.all([io.person(),io.rooms()]);if(person.id!==s.memberId||!approvedClubs(rooms).some(r=>r.id===s.roomId&&r.role===s.role))throw Error('Selected account or club access changed.');
}
export async function readDashboardInsights(io:DashboardIO,scope:HomeIdentity,current:()=>boolean=()=>true,now=Math.floor(Date.now()/1000),signal?:AbortSignal):Promise<DashboardInsights>{
 await verifyDashboardScope(io,scope);
 const [games,history,leaders,ledger,roster]=await Promise.all([io.games(scope.roomId),io.history(scope.roomId).catch(()=>null),io.leaders(scope.roomId).catch(()=>null),io.ledger(scope.roomId).catch(()=>null),io.members(scope.roomId).catch(()=>null)]);
 dashboardGames(games,scope.roomId);if(!current())throw Error('Club changed.');
 let performance:PersonalPerformance|null=null;
 if(history&&leaders&&Array.isArray(leaders)){
  const self=leaders.filter(l=>l.user_id===scope.memberId),details:DashboardDetail[]=[];
  try{
   if(self.length>1)throw Error('Ambiguous account');
   const refs=self[0]?.source_game_players??[];
   if(!Array.isArray(refs)||refs.some(r=>!games.some(g=>g.id===r.game_id&&g.status==='settled')))throw Error('Missing linked game');
   const expected=sameHistory(games,history,scope.roomId);
   // Use the existing versioned saved-report read, which covers up to fifty
   // settled games per request. Its strict coverage checks run before the
   // unchanged personal reconciliation below. Fall back ONLY on the
   // existing explicit legacy-required/unavailable response.
   const projected=io.reportPage&&expected.length?await collectReportingPages(scope.roomId,expected,(offset,version)=>io.reportPage!(scope.roomId,offset,version,signal),()=>!current()||!!signal?.aborted):null;
   if(projected!==null){
    const wanted=new Set(refs.map(r=>r.game_id));
    details.push(...projected.filter(g=>wanted.has(g.id)));
   }else for(let i=0;i<refs.length;i+=4){
    if(!current()||signal?.aborted)throw Error('Club changed');
    details.push(...await Promise.all(refs.slice(i,i+4).map(r=>io.detail(r.game_id,signal))));
   }
   if(!current()||signal?.aborted)throw Error('Club changed');
   performance=verifiedPersonalPerformance(scope.roomId,scope.memberId,games,history,leaders,details);
  }catch{}
 }
 if(!current()||signal?.aborted)throw Error('Club changed');
 let validatedLedger:DashboardLedger|null=null;
 if(ledger&&history){try{personalBalance(ledger,scope.roomId,scope.memberId,games,history);validatedLedger=ledger}catch{}}
 const activity=recentActivity(scope.roomId,scope.memberId,games,validatedLedger,roster?.id===scope.roomId?roster.members:null,now);
 await verifyDashboardScope(io,scope);if(!current())throw Error('Club changed.');
 return {performance,activity:activity.rows,activityPartial:activity.partial,clubs:null};
}
export async function readDashboardClubs(io:DashboardIO,scope:HomeIdentity,current:()=>boolean=()=>true,now=Math.floor(Date.now()/1000)){
 await verifyDashboardScope(io,scope);
 let clubs:ClubHomeRow[]|null=null;
 try{
  const rawInbox=await io.inbox().catch(()=>null),inbox=homeInboxCounts(rawInbox,scope.memberId,now);
  const inboxRows=inbox?(rawInbox as {items:{event_id:string}[]}).items:null;
  const membership=async()=>{const [p,rs]=await Promise.all([io.person(),io.rooms()]);if(p.id!==scope.memberId)throw Error('Account changed');return approvedClubs(rs)};
  clubs=await readApprovedClubSummaries<DashboardClub,ClubHomeRow>(membership,async club=>{
   const s:HomeIdentity={roomId:club.id,memberId:scope.memberId,role:club.role as HomeRole};
   const [gs,hs,ls,attendance,approval]=await Promise.all([io.games(club.id),io.history(club.id).catch(()=>null),io.ledger(club.id).catch(()=>null),io.attendance(club.id).then(a=>verifyHomeAttendance(a,s)).catch(()=>null),s.role==='host'?io.approvals(club.id,scope.memberId).catch(()=>null):Promise.resolve(null)]);
   const next=dashboardGames(gs,club.id).filter(g=>['scheduled','lobby'].includes(g.status)&&g.scheduled_at>=now-86400).sort((a,b)=>a.scheduled_at-b.scheduled_at||a.id.localeCompare(b.id))[0]??null;
   let balances:HomePaymentAmounts|null=null,payments:HomePaymentActionCounts|null=null;
   if(hs&&ls){try{balances=personalBalance(ls,club.id,scope.memberId,gs,hs);payments=balances?homePaymentActionCounts(ls.transfers,scope.memberId):null}catch{}}
   const clubInbox=inboxRows?homeInboxCounts({viewer_id:scope.memberId,complete:true,items:inboxRows.filter(i=>i.event_id===club.id)},scope.memberId,now):null;
   const tasks=homeTaskList(s.role,attendance,payments,approval,clubInbox,now);
   return {club,next,balances,tasks:tasks.complete?tasks.tasks.length:null};
  },club=>({club,next:undefined,balances:null,tasks:null}),current);
 }catch{}
 await verifyDashboardScope(io,scope);if(!current())throw Error('Club changed.');return clubs;
}
// Recheck the destination on click. Removed records fall back to their
// authorised list, rather than following an arbitrary or stale URL.
export async function activityDestination(io:DashboardIO,scope:HomeIdentity,event:Activity):Promise<{kind:'game'|'games'|'payments'|'membership';gameId?:string}>{
 if(event.roomId!==scope.roomId)throw Error('Activity belongs to a different club.');
 await verifyDashboardScope(io,scope);
 if(event.kind==='membership')return {kind:'membership'};
 if(event.kind==='payment')return {kind:'payments'};
 const games=dashboardGames(await io.games(scope.roomId),scope.roomId);
 await verifyDashboardScope(io,scope);
 return event.gameId&&games.some(g=>g.id===event.gameId&&g.status!=='cancelled')?{kind:'game',gameId:event.gameId}:{kind:'games'};
}
