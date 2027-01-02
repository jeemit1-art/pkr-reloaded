// Read-only reporting transport. Never mix pages from different revisions.
export class ReportingPageUnavailable extends Error{}
export type ReportPlayer={game_id:string;user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;settled_at:number|null};
export type ReportDetail={id:string;event_id:string;scheduled_at:number;status:string;historical_import?:boolean;reporting_unused_player_ids?:string[];players:ReportPlayer[]};
export type ReportPage={event_id:string;version:string;total_games:number;offset:number;next_offset:number|null;games:ReportDetail[]};
type Expected={id:string;event_id:string;scheduled_at:number;status:string;historical_import?:boolean;player_count?:number;reporting_unused_player_ids?:string[]};
function unused(raw:unknown){if(raw===undefined)return '[]';if(!Array.isArray(raw)||raw.some(x=>typeof x!=='string'||!x)||new Set(raw).size!==raw.length)throw Error('Invalid unused seat evidence.');return JSON.stringify([...raw].sort());}
export async function collectReportingPages(roomId:string,expected:Expected[],read:(offset:number,version:string|null)=>Promise<unknown>,cancelled:()=>boolean=()=>false):Promise<ReportDetail[]|null>{
 const seen=new Set<string>(),byId=new Map(expected.map(g=>[g.id,g])),details:ReportDetail[]=[];
 if(byId.size!==expected.length||expected.some(g=>!g.id||g.event_id!==roomId||g.status!=='settled'||!Number.isSafeInteger(g.scheduled_at)))throw Error('Invalid saved report game list.');
 let version:string|null=null,offset=0;
 const ordered=[...expected].sort((a,b)=>a.scheduled_at-b.scheduled_at||(a.id<b.id?-1:a.id>b.id?1:0));
 do{
  if(cancelled())throw Error('Report cancelled.');
  let raw:unknown;
  try{raw=await read(offset,version)}catch(e){if(offset===0&&version===null&&e instanceof ReportingPageUnavailable)return null;throw e;}
  if(cancelled())throw Error('Report cancelled.');
  const p=raw as ReportPage;
  if(!p||p.event_id!==roomId||typeof p.version!=='string'||!/^[a-f0-9]{64}$/.test(p.version)||version!==null&&p.version!==version||p.total_games!==expected.length||p.offset!==offset||!Array.isArray(p.games)||p.games.length!==Math.min(50,expected.length-offset)||p.next_offset!==(offset+p.games.length<expected.length?offset+p.games.length:null))throw Error('Saved report coverage or version changed. Refresh before reporting.');
  version=p.version;
  for(const g of p.games){
   const known=byId.get(g?.id);
   if(!known||ordered[details.length]?.id!==g.id||seen.has(g.id)||g.event_id!==roomId||g.status!=='settled'||g.scheduled_at!==known.scheduled_at||known.historical_import!==undefined&&!!known.historical_import!==!!g.historical_import||unused(g.reporting_unused_player_ids)!==unused(known.reporting_unused_player_ids)||!Array.isArray(g.players)||Number.isSafeInteger(known.player_count)&&g.players.length!==known.player_count)throw Error('A saved report session or its roster changed. Refresh before reporting.');
   seen.add(g.id);details.push(g);
  }
  if(p.next_offset===null)break;
  offset=p.next_offset;
 }while(offset<expected.length);
 if(seen.size!==expected.length)throw Error('Saved report pages are incomplete.');
 return details;
}
