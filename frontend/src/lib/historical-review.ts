import type {Game,GameDetail} from './api';
import {brisbaneDate,parseImported,recap,type ImportedSession} from './smart-host';

export type HistoryMatch={sourceName:string;savedId:string|null;savedName:string|null;sourceIn:number;sourceOut:number;savedIn:number|null;savedOut:number|null;status:'matched'|'unmapped'|'duplicate'|'unavailable'|'different'};
export function historyCandidates(session:ImportedSession,games:Game[],roomId:string){
 return [...new Map(games.filter(g=>g.event_id===roomId&&typeof g.id==='string'&&g.id&&Number.isSafeInteger(g.scheduled_at)&&g.scheduled_at>0&&brisbaneDate(g.scheduled_at*1000)===session.date).map(g=>[g.id,g])).values()].sort((a,b)=>a.scheduled_at-b.scheduled_at);
}
export function verifyHistoricalSession(session:ImportedSession,game:GameDetail,roomId:string,mapping:Record<string,string>){
 const [source]=parseImported([session]);
 if(game.event_id!==roomId||game.status!=='settled'||!Number.isSafeInteger(game.scheduled_at)||brisbaneDate(game.scheduled_at*1000)!==source.date||!Array.isArray(game.players)||game.players.some(p=>p.game_id!==game.id))throw Error('The saved game does not belong to this club, date or settled history.');
 const played=game.players.filter(p=>Number.isSafeInteger(p.buy_ins)&&p.buy_ins>0);
 const assigned=source.players.map((p,i)=>mapping[String(i)]||'');
 const rows:HistoryMatch[]=source.players.map((p,i)=>{
  const id=assigned[i],matches=played.filter(x=>x.user_id===id),saved=matches.length===1?matches[0]:null;
  const valid=!!saved&&Number.isSafeInteger(saved.buy_in_total)&&Number.isSafeInteger(saved.cashout)&&Number(saved.buy_in_total)>=0&&Number(saved.cashout)>=0;
  const status=!id?'unmapped':assigned.filter(x=>x===id).length>1?'duplicate':!valid?'unavailable':saved!.buy_in_total===p.buyIn&&saved!.cashout===p.cashOut?'matched':'different';
  return {sourceName:p.player,savedId:id||null,savedName:saved?.display_name||null,sourceIn:p.buyIn,sourceOut:p.cashOut,savedIn:valid?saved!.buy_in_total!:null,savedOut:valid?saved!.cashout!:null,status};
 });
 const unmappedSaved=played.filter(p=>!assigned.includes(p.user_id)).map(p=>({id:p.user_id,name:p.display_name}));
 const official=recap(game);
 const matches=official.reconciled&&rows.every(r=>r.status==='matched')&&!unmappedSaved.length&&played.length===source.players.length;
 return {sourceId:source.id,date:source.date,gameId:game.id,roomId,rows,unmappedSaved,officialReconciled:official.reconciled,matches};
}
