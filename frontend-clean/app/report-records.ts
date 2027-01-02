// Read-only reporting. Never use names, current buy-in rates or transfer
// balances to manufacture historical player results.
import {api,type Game,type LeaderboardEntry} from '@domain/api';
import {collectReportingPages,type ReportDetail} from '@domain/batch4-report-pages';
import {verifyAccess} from './verified-actions';
import {withinReportPeriod,periodName,type CalendarPeriod,type DateRange} from '@domain/batch4-reporting';
export type Period=CalendarPeriod;
export type SavedPlayer={game:Game;sourceId:string;ownerId:string;name:string;net:number;buyin:number|null;cashout:number|null;buyinCount:number|null;historical:boolean};
export type Report={games:Game[];rows:SavedPlayer[];names:Map<string,string>;verified:boolean;reconciled:boolean;warnings:string[];incompleteGames:string[]};
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const nonnegative=(v:unknown):v is number=>cents(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const key=(g:string,u:string)=>JSON.stringify([g,u]);
function unusedIds(value:unknown):string[]|null{if(value===undefined)return [];if(!Array.isArray(value)||value.some(v=>!id(v))||new Set(value).size!==value.length)return null;return [...value].sort()}
const abort=(s?:AbortSignal)=>{if(s?.aborted)throw new DOMException('Cancelled','AbortError')};
function gameList(games:Game[],roomId:string){if(!Array.isArray(games))throw Error('Saved game list unavailable.');const seen=new Set<string>();for(const g of games){if(!g||!id(g.id)||g.event_id!==roomId||!nonnegative(g.scheduled_at)||seen.has(g.id))throw Error('Unexpected or duplicate saved game.');seen.add(g.id)}return games}
function sum(values:number[]):number|null{let n=0;for(const v of values){n+=v;if(!cents(n))return null}return n}
export const total=(rows:SavedPlayer[],field:'net'|'buyin'|'cashout'):number|null=>rows.some(r=>r[field]===null)?null:sum(rows.map(r=>r[field]!));
export function buildReport(games:Game[],details:ReportDetail[],leaders:LeaderboardEntry[]|null,unavailable:number):Report{
 const warnings:string[]=[],rows:SavedPlayer[]=[],names=new Map<string,string>(),source=new Map<string,{game:Game;player:ReportDetail['players'][number];historical:boolean}>(),used=new Set<string>(),seen=new Set<string>(),incomplete=new Set<string>();
 if(unavailable)warnings.push(unavailable+' settled game record(s) unavailable.');
 const returnedIds=new Set(details.map(d=>d.id)),listedById=new Map(games.map(g=>[g.id,g]));
 const failedIds=games.filter(g=>!returnedIds.has(g.id)).map(g=>g.id);
 if(details.length!==games.length&&!unavailable)warnings.push('Some saved games were omitted.');
 const detailIds=new Set<string>();
 if(listedById.size!==games.length)warnings.push('Duplicate saved game reference.');
 for(const g of details){
  if(!listedById.has(g.id)||detailIds.has(g.id)||g.status!=='settled'||!Array.isArray(g.players)){warnings.push('A saved game could not be verified.');continue}
  detailIds.add(g.id);
  const listed=listedById.get(g.id)!;
  if(listed.event_id!==g.event_id||listed.scheduled_at!==g.scheduled_at||listed.historical_import!==undefined&&!!listed.historical_import!==!!g.historical_import){warnings.push('Saved game scope or historical source changed.');incomplete.add(g.id);continue}
  if((nonnegative(listed.player_count)&&listed.player_count!==g.players.length)||(!g.players.length&&!nonnegative(listed.player_count))){warnings.push('A saved player roster is incomplete.');incomplete.add(g.id);}
  else if(!g.players.length)incomplete.add(g.id);
  const expectedUnused=unusedIds(listed.reporting_unused_player_ids),detailUnused=unusedIds(g.reporting_unused_player_ids);
  let excluded=new Set<string>();
  if(expectedUnused===null||detailUnused===null||JSON.stringify(expectedUnused)!==JSON.stringify(detailUnused))warnings.push('Saved settlement coverage changed. Refresh to verify unused seats.');
  else if(detailUnused.length){
   const proven=detailUnused.every(uid=>{const matches=g.players.filter(p=>p?.user_id===uid);const p=matches[0];return matches.length===1&&p.game_id===g.id&&p.buy_ins===0&&p.buy_in_total===0&&p.cashout===null&&p.net===null&&p.settled_at===null});
   if(!proven||detailUnused.length>=g.players.length)warnings.push('Saved unused-seat evidence is invalid.');
   else excluded=new Set(detailUnused);
  }
  for(const player of g.players){
   const k=key(g.id,player?.user_id);
   if(!player||player.game_id!==g.id||!id(player.user_id)||seen.has(k)){warnings.push('Missing, invalid or duplicate player result.');continue}
   seen.add(k);
   // Explicitly unsaved historical results are different from invalid API fields.
   // The server leaderboard contains non-null saved amounts. Verify every one
   // of those references and track incomplete sessions separately, never infer net.
   if(player.net===null){if(!excluded.has(player.user_id))incomplete.add(g.id);continue}
   if(!cents(player.net)){warnings.push('Missing, invalid or duplicate player result.');continue}
   source.set(k,{game:listed,player,historical:!!g.historical_import});
  }
 }
 if(!Array.isArray(leaders))warnings.push('Player identities and standings could not be verified.');
 for(const l of leaders||[]){
  if(!id(l?.user_id)||names.has(l.user_id)||l.identity_review_required||!id(l.display_name)||!nonnegative(l.games_played)||!nonnegative(l.games_won)||!cents(l.total_net)||!Array.isArray(l.source_game_players)||l.source_game_players.length!==l.games_played){warnings.push('One or more player identities require review.');continue}
  names.set(l.user_id,l.display_name);const group:SavedPlayer[]=[],seenGames=new Set<string>();
  for(const ref of l.source_game_players){
   if(!ref||!id(ref.game_id)||!id(ref.user_id)){warnings.push('Invalid saved player reference.');continue}
   const k=key(ref.game_id,ref.user_id),s=source.get(k);
   if(!s||used.has(k)||seenGames.has(ref.game_id)){warnings.push('Missing or overlapping saved player references.');continue}
   used.add(k);seenGames.add(ref.game_id);
   const player=s.player,net=player.net!;
   const cashout=nonnegative(player.cashout)?player.cashout:null;
   // Zero saved buy-in with positive entries is often an old placeholder.
   // Do not substitute the club's present-day default or infer cash paid.
   const buyin=nonnegative(player.buy_in_total)&&(player.buy_in_total>0||player.buy_ins===0&&cashout===net)?player.buy_in_total:null;
   if(buyin!==null&&cashout!==null&&(!cents(cashout-buyin)||cashout-buyin!==net))warnings.push('Saved buy-in, cash-out and net result differ; review the original settlement.');
   group.push({game:s.game,sourceId:ref.user_id,ownerId:l.user_id,name:l.display_name,net,buyin,cashout,buyinCount:nonnegative(player.buy_ins)?player.buy_ins:null,historical:s.historical});
  }
  if(group.length!==l.games_played||total(group,'net')!==l.total_net||group.filter(r=>r.net>0).length!==l.games_won)warnings.push('Saved results do not reconcile to the server standings.');
  rows.push(...group);
 }
 if(used.size!==source.size)warnings.push('Some recorded results are not linked to a verified player identity.');
 const problems=[...new Set(warnings)];
 return {games,rows:problems.length?[]:rows.sort((a,b)=>a.game.scheduled_at-b.game.scheduled_at||a.game.id.localeCompare(b.game.id)||a.ownerId.localeCompare(b.ownerId)),names,verified:problems.length===0&&incomplete.size===0,reconciled:problems.length===0,warnings:[...problems,...(incomplete.size?['Some saved sessions have missing player results.']:[])],incompleteGames:[...new Set([...incomplete,...failedIds])]};
}
export function incompleteSessions(report:Report|null|undefined,games:Game[]){const ids=new Set(report?.incompleteGames||[]);return games.filter(g=>ids.has(g.id)).length}
export async function loadReport(roomId:string,memberId:string,signal?:AbortSignal):Promise<Report>{
 await verifyAccess(roomId,memberId);abort(signal);
 const [history,list,leaders]=await Promise.all([api.events.history(roomId),api.games.list(roomId),api.events.leaderboard(roomId).catch(()=>null)]);abort(signal);
 const games=gameList(history,roomId),settled=gameList(list,roomId).filter(g=>g.status==='settled');
 const historyById=new Map(games.map(g=>[g.id,g]));
 if(games.some(g=>g.status!=='settled')||settled.length!==games.length||settled.some(g=>{const h=historyById.get(g.id);return !h||h.scheduled_at!==g.scheduled_at||h.historical_import!==undefined&&g.historical_import!==undefined&&!!h.historical_import!==!!g.historical_import||JSON.stringify(unusedIds(h.reporting_unused_player_ids))!==JSON.stringify(unusedIds(g.reporting_unused_player_ids))}))throw Error('Saved game lists do not reconcile. Refresh your club before reporting.');
 const projected=await collectReportingPages(roomId,games,(offset,version)=>api.events.reportPage(roomId,offset,version,signal),()=>!!signal?.aborted);
 const details:ReportDetail[]=projected||[];let unavailable=0;
 for(let i=0;projected===null&&i<games.length;i+=4){
  abort(signal);
  const batch=await Promise.allSettled(games.slice(i,i+4).map(async g=>{
   const saved=await api.games.get(g.id,{cache:'no-store',signal});
   if(saved.id!==g.id||saved.event_id!==roomId||saved.scheduled_at!==g.scheduled_at||saved.status!=='settled'||!Array.isArray(saved.players))throw Error('Saved game changed.');
   return saved;
  }));
  abort(signal);for(const result of batch)if(result.status==='fulfilled')details.push(result.value);else unavailable++;
 }
 await verifyAccess(roomId,memberId);abort(signal);
 return buildReport(games,details,leaders,unavailable);
}
export function inPeriod(g:Game,period:Period,now=Date.now()/1000,range?:DateRange){return withinReportPeriod(g.scheduled_at,period,now,range)}
export function periodLabel(period:Period){return period==='All time'?'All saved sessions':period==='Custom'?'Inclusive date range (Brisbane)':periodName(period)+' (Brisbane)'+(period==='Financial year'?' · 1 July–30 June':'')}
export function standings(rows:SavedPlayer[]){const groups=new Map<string,SavedPlayer[]>();for(const r of rows){const group=groups.get(r.ownerId)||[];group.push(r);groups.set(r.ownerId,group)}const board=[...groups].map(([id,rs])=>({id,name:rs[0].name,games:rs.length,wins:rs.filter(r=>r.net>0).length,net:total(rs,'net')}));if(board.some(r=>r.net===null))return null;return board.sort((a,b)=>b.net!-a.net!||b.games-a.games||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))}
export function cumulative(rows:SavedPlayer[]){const points=[{value:0,time:rows[0]?.game.scheduled_at??0}];let value=0;for(const r of rows){value+=r.net;if(!cents(value))return null;points.push({value,time:r.game.scheduled_at})}return points}
