// PL01, PL04, PL07, R08: read-only, account-scoped summaries of existing records.
import {paymentProjection,type PaymentLike} from './payment-state';
import {canShare} from './invitation-lifecycle';
type Club={id:string;role?:string;status?:string};
type Invitation={id:string;event_id:string;state:string;expires_at:number;accepted:number;max_uses:number};
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function verifiedPlayerAccess(viewer:string,roomId:string,player:string,person:{id:string},clubs:Club[]){
 if(!validId(viewer)||!validId(roomId)||!validId(player)||person?.id!==viewer||!Array.isArray(clubs))throw Error('Account or club access unavailable.');
 const matches=clubs.filter(c=>c.id===roomId&&c.status!=='ended'&&['host','cohost','member'].includes(c.role||''));
 if(matches.length!==1)throw Error('Club access could not be verified.');
 const role=matches[0].role!;
 if(viewer!==player&&role!=='host'&&role!=='cohost')throw Error('Private settlement records are restricted to the player and authorised club managers.');
 return role;
}
export function activeIssuedInvitations(raw:unknown,roomId:string,now=Math.floor(Date.now()/1000)){
 const r=raw as {event_id?:string;items:Invitation[]};
 if(!r||r.event_id!==undefined&&r.event_id!==roomId||!Array.isArray(r.items))return null;
 const seen=new Set<string>();
 for(const i of r.items){
  if(!i||i.event_id!==roomId||!validId(i.id)||seen.has(i.id)||!['active','accepted','expired','revoked','closed'].includes(i.state)||!Number.isSafeInteger(i.expires_at)||i.expires_at<=0||!Number.isSafeInteger(i.accepted)||i.accepted<0||!Number.isSafeInteger(i.max_uses)||i.max_uses<=0||i.accepted>i.max_uses)return null;
  seen.add(i.id);
 }
 return r.items.filter(i=>canShare(i,now)).length;
}
export function activeReceivedInvitations(raw:unknown,roomId:string,viewer:string,now=Math.floor(Date.now()/1000)){
 const r=raw as {viewer_id:string;complete:boolean;items:{id:string;event_id:string;status:string;expires_at:number;revoked_at:number|null;link_state:string}[]};
 if(!r||r.viewer_id!==viewer||r.complete!==true||!Array.isArray(r.items))return null;
 const seen=new Set<string>();
 for(const i of r.items){
  if(!i||!validId(i.id)||seen.has(i.id)||!validId(i.event_id)||!Number.isSafeInteger(i.expires_at)||i.expires_at<=0||!(i.revoked_at===null||Number.isSafeInteger(i.revoked_at)&&i.revoked_at>0)||!['active','accepted','expired','revoked','closed'].includes(i.link_state)||typeof i.status!=='string')return null;
  seen.add(i.id);
 }
 return r.items.filter(i=>i.event_id===roomId&&i.status==='not_requested'&&i.link_state==='active'&&i.revoked_at===null&&i.expires_at>now).length;
}
type Transfer=PaymentLike&{id?:string;game_id?:string};
export const resultSettlementNote='Game results record poker performance. Payments record whether the original obligations have been settled. Confirming payment does not change the saved game result.';
export function playerSettlementProjection(rows:readonly Transfer[]|null,playerId:string,complete:boolean,gameId?:string){
 if(!rows||!complete||!validId(playerId))return null;
 const seen=new Set<string>();
 for(const r of rows){
  if(!r||!validId(r.id)||!validId(r.game_id)||seen.has(r.id))return null;
  seen.add(r.id);
 }
 const selected=gameId?rows.filter(r=>r.game_id===gameId):rows;
 const p=paymentProjection(selected,playerId);
 return p&&!p.unverifiedCount?p:null;
}
