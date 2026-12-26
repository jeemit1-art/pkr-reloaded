import {readSessionAux,type SessionAux} from './offline-session-aux.ts';
import {readHandStage,stageChanged,stageTerms,type HandStage} from './hand-stage.ts';
import {readEntryPolicy,readTournamentEntries,reviewEntryBatch,type ObservedTournamentEntry,type TournamentEntryPolicy} from './tournament-entry-observations.ts';
import {readEliminations,tournamentContinuation,type ObservedElimination} from './tournament-hand-transition.ts';
import {readBlindTerms,type BlindTerms} from './poker/hand-blind-terms.ts';

import type {NativeHand} from './api';
import {activeHandPlayers,type LiveDetail} from './host-records.ts';
import {suggestNextDealer} from './poker/hand-start-layout.ts';
import {cashRows,originalCashRows,readGuestPrefix,removeCashGuests,reviewTournamentGuests,readTournamentGuestTerms,type TournamentGuestTerms,type ObservedGuest,type CashRow,type ObservedRebuy,type SeatMove} from './cash-hand-transition.ts';
import {localLayout,validateStackEvidence,checkMove,resultAccounting,localCompletion,resultId,type StackEvidence,type LocalOpening,type LocalResult} from './offline-hand-accounting.ts';
export const observedStreets=['pre','flop','turn','river'] as const;
export const observedActions=['ante','bbante','post','straddle','fold','check','call','bet','raise','allin'] as const;
type Street=typeof observedStreets[number];type Action=typeof observedActions[number];
export type PeerObserver={pair:string;secret:string;target:string;acknowledged:number};
export type PeerAuthority={role:'standby'|'retired'|'primary'|'replica'|'released'|'observer'|'closing'|'detached';pair:string;secret:string;live?:{source:string;target:string;sequence:number;acknowledged:number;observers?:PeerObserver[]}};
type Roster=[string,number,number]; // account, seat, recorded buy-in count
export type HandRoster=[string,number,number,string];
export type Observation={id:string;user:string;seat:number;street:Street;action:Action;chips:number};
export type HandJournal={v:1;session:string;owner:string;id:string;room:string;at:number;hand:string;number:number;mode:'manual'|'full';
 roster:Roster[];rosterHash:string;base:{hash:string;count:number;last:string|null;street:Street;pot:number;board:string[]};board:string[];actions:Observation[];start?:{capacity:number;previous:number;dealer_hint?:number;guests?:ObservedGuest[];tournamentGuests?:ObservedGuest[];lateRegistration?:true;continuation?:{hand:string;result:string;opening:LocalOpening[];rebuys?:ObservedRebuy[];moves?:SeatMove[];eliminations?:ObservedElimination[];entries?:ObservedTournamentEntry[]}};cash?:CashRow[];cashIdentityVersion?:2;guestCapable?:true;cashGuestPrefix?:ObservedGuest[];peer?:PeerAuthority;aux?:SessionAux;tournamentGuestTerms?:TournamentGuestTerms;tournamentGuestCutoff?:number;tournamentGuestClosed?:true;tournamentGuestPrefix?:ObservedGuest[];tournamentEntriesRevision?:string;tournamentEntryPolicy?:TournamentEntryPolicy;stage?:HandStage;tournamentEntryPrefix?:ObservedTournamentEntry[];termsCapable?:true;anteCapable?:true;stack?:StackEvidence;result?:LocalResult;terminal?:{eliminations:ObservedElimination[];survivor:string}};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const actionId=(v:unknown):v is string=>typeof v==='string'&&/^native-observed-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export const localHandId=(v:unknown):v is string=>typeof v==='string'&&/^native-hand-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const street=(v:unknown):v is Street=>typeof v==='string'&&(observedStreets as readonly string[]).includes(v);
const action=(v:unknown):v is Action=>typeof v==='string'&&(observedActions as readonly string[]).includes(v);
const validBoard=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=5&&v.every(c=>typeof c==='string'&&/^[2-9TJQKA][♠♥♦♣]$/.test(c))&&new Set(v).size===v.length;
const chips=(v:unknown,a:Action)=>n(v)&&v<=1000000000&&(['fold','check'].includes(a)?v===0:v>0);
export function handRoster(g:LiveDetail):HandRoster[]{
 const rows:HandRoster[]=activeHandPlayers(g).map(p=>[p.user_id,p.seat_number!,p.buy_ins,p.display_name]);
 rows.sort((a,b)=>a[1]-b[1]);
 if(rows.length<2||rows.length>15||rows.some(r=>!id(r[0])||!n(r[1])||r[1]<1||r[1]>g.seats||!n(r[2])||r[2]<1||typeof r[3]!=='string'||!r[3].trim()||r[3].length>120)||
  new Set(rows.map(r=>r[0])).size!==rows.length||new Set(rows.map(r=>r[1])).size!==rows.length)throw Error('Review the seated player identities.');
 return rows;
}
// Preserve names as a digest only, and keep the exact money/revision evidence
// separately. Rebuy count changes do not alter the stable identity digest.
export function cashHandSnapshot(g:LiveDetail):CashRow[]|undefined{
 if(g.format!=='cash'||g.status!=='active'||g.historical_import)return;
 const roster=handRoster(g);
 try{return cashRows(roster.map(r=>{
  const p=g.players.find(p=>p.user_id===r[0])!;
  if(p.cashout!==null||p.net!==null&&p.net!==undefined||p.settled_at!=null)throw Error('Cash record closed.');
  return [r[0],r[1],r[2],p.buy_in_total,p.revision];
 }));}catch{return;}
}
export function tournamentEntryRevision(g:LiveDetail){
 return g.format==='tournament'&&Array.isArray(g.eliminated_player_ids)&&typeof g.tournament_entries_revision==='string'&&/^[a-f0-9]{64}$/.test(g.tournament_entries_revision)?g.tournament_entries_revision:undefined;
}
export function rosterFingerprint(g:LiveDetail,cash:boolean,identityVersion?:2,tournamentRevision?:string){
 if(tournamentRevision!==undefined){
  if(tournamentEntryRevision(g)!==tournamentRevision)throw Error('Tournament additional entry receipts changed. Retain the local records.');
  return JSON.stringify([tournamentRevision,g.players.filter(p=>p.buy_ins>0).map(p=>[p.user_id,p.seat_number,p.buy_ins,p.display_name,p.buy_in_total]).sort((a,b)=>String(a[0])<String(b[0])?-1:String(a[0])>String(b[0])?1:0)]);
 }
 const rows=handRoster(g);
 // Version 2 binds member identity/name across physical seat changes. Exact
 // seat and money evidence is checked separately on every reconciliation.
 if(cash&&identityVersion===2)return JSON.stringify(rows.map(r=>[r[0],r[3]]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));
 return JSON.stringify(cash?rows.map(r=>[r[0],r[1],r[3]]):rows);
}
export function journalRosterFingerprint(g:LiveDetail,r:HandJournal,before=false){
 const guests=r.cashGuestPrefix??r.tournamentGuestPrefix??[],batch=r.start?.guests??r.start?.tournamentGuests??[];
 if(guests.length){
  for(const guest of guests){
   const player=g.players.find(p=>p.user_id===guest[0]);
   if(before&&batch.some(x=>x[0]===guest[0])){if(player)throw Error('A provisional guest was already recorded elsewhere.');}
   else if(!player||player.display_name!==guest[2]||r.tournamentGuestTerms&&(player.seat_number!==guest[1]||player.buy_ins!==1||player.buy_in_total!==guest[4]))throw Error('Provisional guest identity or registered tournament entry changed.');
  }
 }
 return rosterFingerprint(guests.length?{...g,players:g.players.filter(p=>!guests.some(x=>x[0]===p.user_id))}:g,!!r.cash,r.cashIdentityVersion,r.tournamentEntriesRevision);
}
export function checkCashHand(g:LiveDetail,r:HandJournal,before=false){
 if(!r.cash)return;
 const actual=cashHandSnapshot(g);
 const expected=before?originalCashRows(removeCashGuests(r.cash,r.start?.guests??[],r.start?.capacity??15),r.start?.continuation?.rebuys??[],r.start?.continuation?.moves??[],r.start?.capacity??15):r.cash;
 if(!actual||JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Recorded cash amounts, seats or revisions changed on another device.');
}
export function actionFingerprint(rows:NativeHand['actions']){
 if(!Array.isArray(rows)||rows.length>2200||rows.some(a=>!a||!id(a.id)||!(a.user_id===null||id(a.user_id))||typeof a.display_name!=='string'||!street(a.street)||!action(a.action)||!n(a.chips))||
   new Set(rows.map(a=>a.id)).size!==rows.length)throw Error('Saved hand action history is invalid.');
 return JSON.stringify(rows.map(a=>[a.id,a.user_id,a.display_name,a.street,a.action,a.chips]));
}
export function prepareHand(g:LiveDetail,h:NativeHand,owner:string,session:string,baseHash:string,rosterHash:string,now=Date.now()):HandJournal{
 if(g.status!=='active'||g.historical_import||h.game_id!==g.id||h.voided||h.result||(h.mode!=='manual'&&h.mode!=='full')||!id(h.id)||!n(h.hand_no)||h.hand_no<1||!n(h.pot_chips)||!validBoard(h.board))throw Error('Prepare an active, unfinished saved hand.');
 actionFingerprint(h.actions);
 const roster: Roster[]=handRoster(g).map(r=>[r[0],r[1],r[2]]);
 const last=h.actions[h.actions.length-1];
 return readHandJournal(JSON.stringify({v:1,session,owner,id:g.id,room:g.event_id,at:now,hand:h.id,number:h.hand_no,mode:h.mode,roster,rosterHash,
  ...(g.format==='cash'&&g.offline_guests_enabled===true?{guestCapable:true}:{}),...(g.hand_terms_enabled===true?{termsCapable:true}:{}),...(g.hand_ante_enabled===true&&g.hand_terms_enabled===true?{anteCapable:true}:{}),...(tournamentEntryRevision(g)?{tournamentEntriesRevision:tournamentEntryRevision(g)}:{}),base:{hash:baseHash,count:h.actions.length,last:last?.id??null,street:last?.street??'pre',pot:h.pot_chips,board:h.board},board:h.board,actions:[]}),session,now);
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
 if(r.start&&(!localHandId(r.hand)||r.mode!=='full'||!n(r.start.capacity)||r.start.capacity<2||r.start.capacity>15||!n(r.start.previous)||r.start.previous>=1000000||r.number!==r.start.previous+1||r.base.count!==0||r.base.pot!==0||r.base.board.length||(!r.stack&&(r.actions.length||r.board.length||r.result))))throw Error('Invalid prepared next hand.');
 if(r.tournamentEntriesRevision!==undefined&&(!hash(r.tournamentEntriesRevision)||r.cash!==undefined))throw Error('Invalid tournament entry evidence.');
 const stage=r.stage===undefined?undefined:readHandStage(r.stage,Math.floor(now/1000));
 if(stage&&(!r.tournamentEntriesRevision||!r.termsCapable||!r.tournamentEntryPolicy||r.tournamentEntryPolicy[0]!==stage.after[1]||stage.levels[stage.after[1]-1][3]>0&&!r.anteCapable))throw Error('Saved tournament stage, capability or entry policy changed.');
 if(stage&&r.start&&r.stack)stageTerms(stage,r.stack.layout);
 const prefix=readTournamentEntries(r.tournamentEntryPrefix??[]);
 if((prefix.length||r.tournamentEntryPolicy!==undefined)&&!r.tournamentEntriesRevision)throw Error('Additional entries require verified tournament evidence.');
 if(r.tournamentEntryPolicy!==undefined)readEntryPolicy(r.tournamentEntryPolicy);
 if(prefix.length){if(!r.start?.continuation||!r.tournamentEntryPolicy)throw Error('Additional entry chain is missing its predecessor.');for(const e of prefix){if(stage&&(e[6]>stage.after[1]||!stage.levels[e[6]-1]||stage.levels[e[6]-1][5]))throw Error('Entry receipt refers to an unreviewed stage.');reviewEntryBatch([e],stage?readEntryPolicy([e[6],...r.tournamentEntryPolicy.slice(1)]):r.tournamentEntryPolicy,[[e[1],e[2]]],[]);}}
 if(r.anteCapable!==undefined&&(r.anteCapable!==true||!r.termsCapable))throw Error('Invalid recorded ante capability.');
 if(r.actions.some(a=>a.action==='ante'||a.action==='bbante')&&!r.stack?.layout.nominal_ante)throw Error('An observed ante requires verified immutable hand terms.');
 if(r.termsCapable!==undefined&&r.termsCapable!==true)throw Error('Invalid recorded blind capability.');
 if(r.start?.dealer_hint!==undefined&&(!n(r.start.dealer_hint)||!r.roster.some(p=>p[1]===r.start!.dealer_hint)||r.start.dealer_hint>r.start.capacity))throw Error('Suggested dealer is not an occupied seat.');
 if(r.start?.continuation){
  const c=r.start.continuation;
  const elims=readEliminations(c.eliminations??[]);
  const entries=reviewEntryBatch(c.entries??[],r.tournamentEntryPolicy,r.roster,elims.map(e=>e[0]));
  if(entries.length&&JSON.stringify(prefix.slice(-entries.length))!==JSON.stringify(entries))throw Error('Local entry receipt chain changed.');
  if(elims.length&&(!r.tournamentEntriesRevision||elims.some(e=>r.roster.some(p=>p[0]===e[0]||p[1]===e[1]))))throw Error('The remaining active tournament roster is invalid.');
  if(r.start.previous<1||!id(c.hand)||c.hand===r.hand||!resultId(c.result)||!Array.isArray(c.opening)||c.opening.length!==r.roster.length||
   c.opening.some(p=>!Array.isArray(p)||p.length!==2||!r.roster.some(x=>x[1]===p[0])||!n(p[1])||p[1]<1||p[1]>1000000000)||new Set(c.opening.map(p=>p[0])).size!==c.opening.length)throw Error('Invalid previous hand closing counts.');
 }
 if(r.peer!==undefined){
  const p=r.peer,l=p?.live;
  const privateIP=(ip:unknown)=>typeof ip==='string'&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(ip)&&ip.split('.').length===4&&ip.split('.').every(x=>/^\d{1,3}$/.test(x)&&Number(x)<=255&&String(Number(x))===x);
  if(!p||!['standby','retired','primary','replica','released','observer','closing','detached'].includes(p.role)||!/^[a-f0-9]{32}$/.test(p.pair)||!/^[a-f0-9]{64}$/.test(p.secret)||((p.role==='primary'||p.role==='replica'||p.role==='released'||p.role==='observer'||p.role==='closing'||p.role==='detached')&&!l)||p.role==='standby'&&l||l&&(!privateIP(l.source)||!privateIP(l.target)||l.source===l.target||!n(l.sequence)||l.sequence<1||!n(l.acknowledged)||l.acknowledged>l.sequence||(p.role==='replica'||p.role==='released'||p.role==='observer'||p.role==='detached')&&l.acknowledged!==l.sequence))throw Error('Invalid local peer authority.');
  if(p.role==='closing'&&l?.observers?.length)throw Error('Close optional observer pairing before ending the recovery session.');
  if(l?.observers!==undefined){
   const o=l.observers;
   if(!['primary','retired'].includes(p.role)||!Array.isArray(o)||o.length<1||o.length>3||o.some(x=>!x||!/^([a-f0-9]{32})$/.test(x.pair)||!/^[a-f0-9]{64}$/.test(x.secret)||x.pair===p.pair||x.secret===p.secret||!privateIP(x.target)||x.target===l.source||x.target===l.target||!n(x.acknowledged)||x.acknowledged>l.sequence)||new Set(o.map(x=>x.pair)).size!==o.length||new Set(o.map(x=>x.secret)).size!==o.length||new Set(o.map(x=>x.target)).size!==o.length)throw Error('Invalid read-only observer pairing.');
  }
 }
 if(r.aux!==undefined)readSessionAux(r.aux,r,now,allowExpired);
 const tGuests=r.tournamentGuestPrefix??[],tBatch=r.start?.tournamentGuests??[];
 if(r.tournamentGuestCutoff!==undefined&&(!r.tournamentGuestTerms||!n(r.tournamentGuestCutoff)||r.tournamentGuestCutoff>100||r.stage&&r.tournamentGuestCutoff>r.stage.levels.length))throw Error('Invalid tournament registration cutoff.');
 if(r.tournamentGuestClosed!==undefined&&(r.tournamentGuestClosed!==true||!r.tournamentGuestTerms))throw Error('Invalid registration closure.');
 if(r.tournamentGuestTerms!==undefined){
  readTournamentGuestTerms(r.tournamentGuestTerms);
  if(!r.tournamentEntriesRevision||r.cash||r.guestCapable)throw Error('Initial tournament registration requires verified tournament evidence.');
  reviewTournamentGuests(tGuests,r.tournamentGuestTerms,15);
  reviewTournamentGuests(tBatch,r.tournamentGuestTerms,r.start?.capacity??15);
 }else if(tGuests.length||tBatch.length)throw Error('Tournament guest registration requires verified entry terms.');
 if(tBatch.length&&(!r.start||r.tournamentGuestClosed||!r.tournamentGuestTerms||JSON.stringify(tBatch)!==JSON.stringify(tGuests.slice(-tBatch.length))||tBatch.some(g=>!r.roster.some(x=>x[0]===g[0]&&x[1]===g[1]&&x[2]===1))||r.start.previous>0&&(!r.start.lateRegistration||!r.start.continuation||!r.stage||r.stage.before[1]>(r.tournamentGuestCutoff??1)||r.stage.after[1]>(r.tournamentGuestCutoff??1)||prefix.length||r.start.continuation.eliminations?.length)))throw Error('New tournament registration requires a verified open registration boundary.');
 if(r.start?.lateRegistration!==undefined&&(r.start.lateRegistration!==true||r.start.previous<1||!tBatch.length))throw Error('Invalid explicit late registration approval.');
 if(r.tournamentGuestTerms&&r.start?.previous===0&&tGuests.length&&!tBatch.length)throw Error('Missing initial tournament registration batch.');
 const guests=readGuestPrefix(r.cashGuestPrefix??[]),guestBatch=readGuestPrefix(r.start?.guests??[]);
 if(r.guestCapable!==undefined&&r.guestCapable!==true||((guests.length||guestBatch.length)&&(!r.guestCapable||!r.cash||r.cashIdentityVersion!==2||!r.start))||guestBatch.length&&JSON.stringify(guests.slice(-guestBatch.length))!==JSON.stringify(guestBatch)||guests.some(g=>!r.roster.some(p=>p[0]===g[0])))throw Error('Invalid provisional guest chain.');
 if(r.cash!==undefined){
  const rows=cashRows(r.cash);
  if(JSON.stringify(rows)!==JSON.stringify(r.cash)||JSON.stringify(rows.map(p=>p.slice(0,3)))!==JSON.stringify(r.roster))throw Error('Saved cash evidence does not match the hand roster.');
  if(r.cashIdentityVersion!==undefined&&r.cashIdentityVersion!==2)throw Error('Unknown cash identity version.');
  const moves=r.start?.continuation?.moves??[];
  if(moves.length&&r.cashIdentityVersion!==2)throw Error('Reprepare the older cash journal before moving seats.');
  originalCashRows(removeCashGuests(rows,guestBatch,r.start?.capacity??15),r.start?.continuation?.rebuys??[],moves,r.start?.capacity??15);
 }else if(r.cashIdentityVersion!==undefined||r.start?.continuation?.rebuys?.length||r.start?.continuation?.moves?.length)throw Error('Cash changes require original recorded financial evidence.');
 validateStackEvidence(r);
 if(r.stack&&[...guestBatch,...tBatch].some(g=>!r.stack!.opening.some(o=>o[0]===g[1]&&o[1]===g[3])))throw Error('New guest opening chips must match the observed entry.');
 if(r.stack&&tBatch.length&&r.start?.previous===0&&r.stack.opening.some(o=>o[1]!==r.tournamentGuestTerms![0]))throw Error('Every initial tournament stack must equal the configured starting chips.');
 if(r.result){
  if(!resultId(r.result.id)||!Array.isArray(r.result.choices)||r.result.choices.some(x=>!Array.isArray(x)||x.some(seat=>!n(seat))))throw Error('Invalid observed result.');
  resultAccounting(r,r.result.choices);
 }
 if(r.terminal!==undefined){
  if(!r.terminal||!r.tournamentEntriesRevision||!r.result||!r.stack)throw Error('A tournament finish requires a completed verified hand.');
  const projected=terminalProjection(r,r.terminal.eliminations);
  if(r.terminal.survivor!==projected.survivor)throw Error('The remaining tournament player changed.');
 }
 return r;
}
export const pendingBoundary=(r:HandJournal)=>!!r.start?.guests?.length||!!r.start?.tournamentGuests?.length||!!(r.start&&stageChanged(r.stage))||!!(r.start?.continuation&&(r.start.continuation.rebuys?.length||r.start.continuation.moves?.length||r.start.continuation.eliminations?.length||r.start.continuation.entries?.length));
export const pendingHand=(r:HandJournal)=>!!(r.start&&r.stack)||!!r.result||r.actions.length>0||JSON.stringify(r.board)!==JSON.stringify(r.base.board);
export function prepareNextHand(g:LiveDetail,owner:string,session:string,handId:string,emptyHash:string,rosterHash:string,now=Date.now()){
 const previous=g.current_hand_no??0;
 if(!localHandId(handId)||!n(previous)||previous>=1000000)throw Error('Saved hand counter needs review.');
 const h:NativeHand={id:handId,game_id:g.id,hand_no:previous+1,dealer_seat:0,sb_seat:0,bb_seat:0,straddle:0,mode:'full',voided:0,board:[],pot_chips:0,actions:[],result:null};
 const dealer=suggestNextDealer(g.seats,handRoster(g).map(p=>p[1]),g.current_dealer_seat);
 return readHandJournal(JSON.stringify({...prepareHand(g,h,owner,session,emptyHash,rosterHash,now),start:{capacity:g.seats,previous,...(dealer!==null?{dealer_hint:dealer}:{})}}),session,now);
}
function confirmPreparedStart(r:HandJournal,dealer:number,opening:LocalOpening[],now:number,straddle:0|1,terms:BlindTerms|undefined,allowExpired:boolean){
 if(!r.start||r.stack||pendingHand(r))throw Error('Prepare a new local hand first.');
 const confirmed=readBlindTerms(terms??{});
 if(confirmed?.nominal_ante&&!r.anteCapable)throw Error('Per-player antes must be enabled before preparing this hand.');
 if(r.termsCapable&&!confirmed)throw Error('Confirm the actual nominal blind amounts before starting.');
 const layout={...localLayout(r,r.start.capacity,dealer,straddle),...(confirmed??{})};
 return readHandJournal(JSON.stringify({...r,stack:{layout,opening:opening.slice().sort((a,b)=>a[0]-b[0]),history:[]}}),r.session,now,allowExpired);
}
export function startLocalHand(r:HandJournal,dealer:number,opening:LocalOpening[],now=Date.now(),straddle:0|1=0,terms?:BlindTerms){
 return confirmPreparedStart(r,dealer,opening,now,straddle,terms,false);
}
/** Called only after fresh authenticated online predecessor/roster review.
 * Do not renew the lease or enable offline actions on an expired journal. */
export function confirmExpiredBoundary(r:HandJournal,dealer:number,opening:LocalOpening[],now=Date.now(),straddle:0|1=0,terms?:BlindTerms){
 readHandJournal(JSON.stringify(r),r.session,now,true);
 if(now-r.at<43200000||!pendingBoundary(r)||!r.start?.continuation||r.stack||pendingHand(r))throw Error('Only an expired, unstarted hand with pending boundary observations can be reviewed online.');
 return confirmPreparedStart(r,dealer,opening,now,straddle,terms,true);
}
export function recordLocalResult(r:HandJournal,id:string,choices:number[][],now=Date.now()){
 if(r.result)throw Error('An observed result is already recorded.');
 const completion=localCompletion(r);if(!completion.ready)throw Error(completion.reason);
 return readHandJournal(JSON.stringify({...r,result:{id,choices}}),r.session,now);
}
export function clearLocalResult(r:HandJournal,now=Date.now()){
 if(r.terminal)throw Error('The final finishing order is saved. Review it before changing the result.');
 const {result,...rest}=r;return readHandJournal(JSON.stringify(rest),r.session,now);
}
function terminalProjection(r:HandJournal,eliminations:ObservedElimination[]){
 if(!r.tournamentEntriesRevision||!r.result||!r.stack)throw Error('A verified completed tournament hand is required.');
 const completion=localCompletion(r);if(!completion.ready)throw Error(completion.reason);
 const audit=resultAccounting(r,r.result.choices).audit;
 if(audit.unsettled_pot_chips!==0)throw Error('The observed result is not reconciled.');
 const projected=tournamentContinuation(r.roster,audit.stacks.map(p=>[p.seat_number,p.closing_chips]),eliminations,true);
 return {eliminations:projected.eliminated,survivor:projected.roster[0][0]};
}
export function recordTournamentFinish(r:HandJournal,eliminations:ObservedElimination[],now=Date.now()){
 if(r.terminal)throw Error('A final finishing order is already saved.');
 const terminal=terminalProjection(r,eliminations);
 return readHandJournal(JSON.stringify({...r,terminal}),r.session,now);
}
/** Reconstruct the original hand roster only after the exact terminal
 * receipts are read back. Matching a place alone cannot prove success. */
export function terminalReadback(r:HandJournal,g:LiveDetail,receipts:{id?:string;player_name:string;finishing_position:number}[]){
 if(!r.terminal||!r.result)return null;
 const rows=r.terminal.eliminations;
 const matched=rows.filter((e,i)=>receipts.some(x=>x.id===e[2]&&x.player_name===g.players.find(p=>p.user_id===e[0])?.display_name&&x.finishing_position===r.roster.length-i));
 if(matched.length===0){
  if(rows.some(e=>receipts.some(x=>x.id===e[2]||x.player_name===g.players.find(p=>p.user_id===e[0])?.display_name)))throw Error('Another record already exists for a final elimination.');
  return null;
 }
 if(matched.length!==rows.length||g.current_hand_no!==r.number||g.format!=='tournament'||g.tournament_entries_revision!==r.tournamentEntriesRevision||
  !rows.every(e=>g.eliminated_player_ids?.includes(e[0]))||
  g.players.filter(p=>p.buy_ins>0&&!(g.eliminated_player_ids??[]).includes(p.user_id)).length!==1||
  !activeHandPlayers(g).some(p=>p.user_id===r.terminal!.survivor))throw Error('Final elimination records or the remaining roster differ. Retain the journal.');
 return {...g,eliminated_player_ids:g.eliminated_player_ids!.filter(id=>!rows.some(e=>e[0]===id))};
}
export function addObservation(r:HandJournal,a:Observation,now=Date.now()){
 checkMove(r,a);
 return readHandJournal(JSON.stringify({...r,actions:[...r.actions,a]}),r.session,now);
}
export function setObservedBoard(r:HandJournal,board:string[],now=Date.now()){
 if(r.result||r.start&&!r.stack)throw Error('The local hand is not open for board changes.');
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
 if(g.id!==r.id||g.event_id!==r.room||g.status!=='active'||g.historical_import||h.game_id!==g.id||h.id!==r.hand||h.hand_no!==r.number||h.mode!==r.mode||h.voided||(h.result&&(!r.result||h.result.id!==r.result.id))||
  freshBaseHash!==r.base.hash||freshRosterHash!==r.rosterHash||
  JSON.stringify(handRoster(g).map(p=>p.slice(0,3)))!==JSON.stringify(r.roster))throw Error('The saved hand or roster changed on another device.');
 checkCashHand(g,r);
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
 if(h.result&&(count!==r.actions.length||!wanted))throw Error('A result exists but observed history is incomplete.');
 return {count,boardMatched:wanted,done:count===r.actions.length&&wanted};
}
export function observedContext(g:LiveDetail,h:NativeHand){
 return {expected_mode:h.mode,expected_board:h.board,expected_pot_chips:h.pot_chips,expected_action_count:h.actions.length,
  expected_last_action_id:h.actions[h.actions.length-1]?.id??null,expected_roster:handRoster(g)};
}

/** Late entry is explicit and confined to the first playing level, before any
 * elimination or additional entry. A completed local predecessor is mandatory. */
export function tournamentRegistrationAvailable(r:HandJournal){
 return !!(r.tournamentGuestTerms&&r.start&&!r.stack&&!r.tournamentGuestClosed&&(r.start.previous===0||r.start.continuation&&r.stage&&r.stage.before[1]<=(r.tournamentGuestCutoff??1)&&r.stage.after[1]<=(r.tournamentGuestCutoff??1)&&!r.tournamentEntryPrefix?.length&&!r.start.continuation.eliminations?.length));
}
