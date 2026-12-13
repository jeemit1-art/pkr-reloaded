
import type {NativeHand} from './api';
import type {LiveDetail} from './host-records';
export const observedStreets=['pre','flop','turn','river'] as const;
export const observedActions=['post','straddle','fold','check','call','bet','raise','allin'] as const;
type Street=typeof observedStreets[number];type Action=typeof observedActions[number];
type Roster=[string,number,number]; // account, seat, recorded buy-in count
export type HandRoster=[string,number,number,string];
export type Observation={id:string;user:string;seat:number;street:Street;action:Action;chips:number};
export type HandJournal={v:1;session:string;owner:string;id:string;room:string;at:number;hand:string;number:number;mode:'manual'|'full';
 roster:Roster[];rosterHash:string;base:{hash:string;count:number;last:string|null;street:Street;pot:number;board:string[]};board:string[];actions:Observation[]};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const actionId=(v:unknown):v is string=>typeof v==='string'&&/^native-observed-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const street=(v:unknown):v is Street=>typeof v==='string'&&(observedStreets as readonly string[]).includes(v);
const action=(v:unknown):v is Action=>typeof v==='string'&&(observedActions as readonly string[]).includes(v);
const validBoard=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=5&&v.every(c=>typeof c==='string'&&/^[2-9TJQKA][♠♥♦♣]$/.test(c))&&new Set(v).size===v.length;
const chips=(v:unknown,a:Action)=>n(v)&&v<=1000000000&&(['fold','check'].includes(a)?v===0:v>0);
export function handRoster(g:LiveDetail):HandRoster[]{
 const rows:HandRoster[]=g.players.filter(p=>p.buy_ins>0&&p.seat_number!==null).map(p=>[p.user_id,p.seat_number!,p.buy_ins,p.display_name]);
 rows.sort((a,b)=>a[1]-b[1]);
 if(rows.length<2||rows.length>15||rows.some(r=>!id(r[0])||!n(r[1])||r[1]<1||r[1]>g.seats||!n(r[2])||r[2]<1||typeof r[3]!=='string'||!r[3].trim()||r[3].length>120)||
  new Set(rows.map(r=>r[0])).size!==rows.length||new Set(rows.map(r=>r[1])).size!==rows.length)throw Error('Review the seated player identities.');
 return rows;
}
export function actionFingerprint(rows:NativeHand['actions']){
 if(!Array.isArray(rows)||rows.length>2000||rows.some(a=>!a||!id(a.id)||!(a.user_id===null||id(a.user_id))||typeof a.display_name!=='string'||!street(a.street)||!action(a.action)||!n(a.chips))||
   new Set(rows.map(a=>a.id)).size!==rows.length)throw Error('Saved hand action history is invalid.');
 return JSON.stringify(rows.map(a=>[a.id,a.user_id,a.display_name,a.street,a.action,a.chips]));
}
export function prepareHand(g:LiveDetail,h:NativeHand,owner:string,session:string,baseHash:string,rosterHash:string,now=Date.now()):HandJournal{
 if(g.status!=='active'||g.historical_import||h.game_id!==g.id||h.voided||h.result||(h.mode!=='manual'&&h.mode!=='full')||!id(h.id)||!n(h.hand_no)||h.hand_no<1||!n(h.pot_chips)||!validBoard(h.board))throw Error('Prepare an active, unfinished saved hand.');
 actionFingerprint(h.actions);
 const roster: Roster[]=handRoster(g).map(r=>[r[0],r[1],r[2]]);
 const last=h.actions[h.actions.length-1];
 return readHandJournal(JSON.stringify({v:1,session,owner,id:g.id,room:g.event_id,at:now,hand:h.id,number:h.hand_no,mode:h.mode,roster,rosterHash,
  base:{hash:baseHash,count:h.actions.length,last:last?.id??null,street:last?.street??'pre',pot:h.pot_chips,board:h.board},board:h.board,actions:[]}),session,now);
}
export function readHandJournal(raw:string,session:string,now=Date.now(),allowExpired=false):HandJournal{
 const r=JSON.parse(raw) as HandJournal;
 if(!r||r.v!==1||!session||r.session!==session||!id(r.owner)||!id(r.id)||!id(r.room)||!id(r.hand)||!n(r.at)||now<r.at||(!allowExpired&&now-r.at>=43200000)||
    !n(r.number)||r.number<1||(r.mode!=='manual'&&r.mode!=='full')||!hash(r.rosterHash)||!r.base||!hash(r.base.hash)||!n(r.base.count)||r.base.count>2000||
    (r.base.count===0?r.base.last!==null:!id(r.base.last))||!street(r.base.street)||!n(r.base.pot)||!validBoard(r.base.board)||!validBoard(r.board))throw Error('Hand recovery unavailable or expired.');
 if(!Array.isArray(r.roster)||r.roster.length<2||r.roster.length>15||r.roster.some(p=>!Array.isArray(p)||p.length!==3||!id(p[0])||!n(p[1])||p[1]<1||p[1]>15||!n(p[2])||p[2]<1)||
  new Set(r.roster.map(p=>p[0])).size!==r.roster.length||new Set(r.roster.map(p=>p[1])).size!==r.roster.length)throw Error('Invalid local hand roster.');
 if(!Array.isArray(r.actions)||r.actions.length>200||r.actions.some(a=>!a||!actionId(a.id)||!r.roster.some(p=>p[0]===a.user&&p[1]===a.seat)||!street(a.street)||!action(a.action)||!chips(a.chips,a.action))||
  new Set(r.actions.map(a=>a.id)).size!==r.actions.length)throw Error('Invalid local action journal.');
 let previous=observedStreets.indexOf(r.base.street);
 for(const a of r.actions){const index=observedStreets.indexOf(a.street);if(index<previous)throw Error('Observed streets cannot go backwards.');previous=index;}
 return r;
}
export const pendingHand=(r:HandJournal)=>r.actions.length>0||JSON.stringify(r.board)!==JSON.stringify(r.base.board);
export function addObservation(r:HandJournal,a:Observation,now=Date.now()){
 return readHandJournal(JSON.stringify({...r,actions:[...r.actions,a]}),r.session,now);
}
export function setObservedBoard(r:HandJournal,board:string[],now=Date.now()){
 return readHandJournal(JSON.stringify({...r,board}),r.session,now);
}
export function observedPot(r:HandJournal){
 const pot=r.base.pot+r.actions.reduce((sum,a)=>sum+a.chips,0);
 if(!n(pot))throw Error('Local recorded chips exceed supported precision.');
 return pot;
}
// A matching, durable client action ID proves a previous uncertain write
// exists. Never infer success from equal monetary/chip values alone.
export function handPrefix(r:HandJournal,g:LiveDetail,h:NativeHand,freshBaseHash:string,freshRosterHash:string){
 if(g.id!==r.id||g.event_id!==r.room||g.status!=='active'||g.historical_import||h.game_id!==g.id||h.id!==r.hand||h.hand_no!==r.number||h.mode!==r.mode||h.voided||h.result||
  freshBaseHash!==r.base.hash||freshRosterHash!==r.rosterHash||
  JSON.stringify(handRoster(g).map(p=>p.slice(0,3)))!==JSON.stringify(r.roster))throw Error('The saved hand or roster changed on another device.');
 actionFingerprint(h.actions);
 if(h.actions.length<r.base.count||h.actions.length>r.base.count+r.actions.length||
    (h.actions[r.base.count-1]?.id??null)!==r.base.last)throw Error('The original action sequence changed.');
 const count=h.actions.length-r.base.count;
 for(let i=0;i<count;i++){
  const a=h.actions[r.base.count+i],d=r.actions[i],p=g.players.find(x=>x.user_id===d.user);
  if(a.id!==d.id||a.user_id!==d.user||a.display_name!==p?.display_name||a.street!==d.street||a.action!==d.action||a.chips!==d.chips)throw Error('Another device recorded a different hand action.');
 }
 const original=JSON.stringify(h.board)===JSON.stringify(r.base.board),wanted=JSON.stringify(h.board)===JSON.stringify(r.board);
 if(!original&&!(count===r.actions.length&&wanted))throw Error('The saved board changed on another device.');
 if(h.pot_chips!==r.base.pot+r.actions.slice(0,count).reduce((sum,a)=>sum+a.chips,0))throw Error('Saved pot chips changed.');
 return {count,boardMatched:wanted,done:count===r.actions.length&&wanted};
}
export function observedContext(g:LiveDetail,h:NativeHand){
 return {expected_mode:h.mode,expected_board:h.board,expected_pot_chips:h.pot_chips,expected_action_count:h.actions.length,
  expected_last_action_id:h.actions[h.actions.length-1]?.id??null,expected_roster:handRoster(g)};
}
