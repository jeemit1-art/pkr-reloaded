import type {Env} from './types';
import {canonicalNotificationPath,notificationInboxPath} from './notification-link';

import {evaluateDeliveryPolicy,unavailablePolicy,type DeliveryPolicy,type QuietWindow,type NotificationCategory} from './notification-policy';
export type {NotificationCategory} from './notification-policy';
export type NotificationPayload={title:string;body:string;data?:Record<string,unknown>};
export const notificationCentreEnabled=(env:Env)=>env.PKR_NOTIFICATION_CENTRE_V1==='1';
const supported=new Set<NotificationCategory>(['game','rsvp','results','payment','host']);
export function categoryFor(kind:string):NotificationCategory{
  if(/payment|settlement/.test(kind))return 'payment';
  if(/rsvp|waitlist/.test(kind))return 'rsvp';
  if(/result|cashout|buyin|rebuy|game_settled/.test(kind))return 'results';
  if(/join_request|member_joined|player_request|approval/.test(kind))return 'host';
  return 'game';
}
export function privateTitle(payload:NotificationPayload,category:NotificationCategory):string{
  return category==='payment'?'PKR · Private payment update':payload.title.slice(0,140);
}
export function privateBody(payload:NotificationPayload,category:NotificationCategory):string{
  // Lock-screen text is discreet by default. Details remain behind PKR sign-in.
  if(category==='payment')return 'Open PKR to review a private payment update.';
  return payload.body.slice(0,260);
}
export function targetFor(payload:NotificationPayload,scope?:string):string{
  const eventId=scope??payload.data?.eventId;
  if(typeof payload.data?.type==='string'&&typeof eventId==='string'){
    if(payload.data.eventId!==undefined&&payload.data.eventId!==eventId)return '/account/notifications?unavailable=1';
    return canonicalNotificationPath({kind:payload.data.type,eventId,gameId:payload.data.gameId,target:payload.data.url})??'/account/notifications?unavailable=1';
  }
  const url=payload.data?.url;
  const fallback=typeof payload.data?.eventId==='string'?'/events/'+encodeURIComponent(payload.data.eventId):'/dashboard';
  if(typeof url!=='string')return fallback;
  const gameId=payload.data?.gameId;
  // Only an exact, server-identified waitlist destination is newly allowed.
  if(payload.data?.type==='waitlist_offer'&&typeof gameId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(gameId)&&url==='/invited-games/'+gameId)return url;
  try{
    const parsed=new URL(url,'https://mypkr.app');
    if(parsed.origin==='https://mypkr.app' && /^\/(dashboard|events|games|schedule|insights|install|payments|results|account)(\/|$)/.test(parsed.pathname))
      return parsed.pathname+parsed.search;
  }catch{}
  return fallback;
}
export function notificationDataFor(payload:NotificationPayload,eventId:string):Record<string,unknown>{
  const data=payload.data||{};
  const target=targetFor(payload,eventId);
  const open=notificationInboxPath({kind:data.type,eventId,gameId:data.gameId,target});
  const safe:Record<string,unknown>={...data,eventId,url:target,notificationOpenPath:open??'/account/notifications'};
  delete safe.results_token;
  return safe;
}
// One readback/calculation contract for dispatch and the member's status panel.
export async function readDeliveryPolicy(env:Env,eventId:string,userId:string,at=Math.floor(Date.now()/1000)):Promise<DeliveryPolicy>{
 if(!notificationCentreEnabled(env)||!eventId||!userId)return unavailablePolicy(eventId,at);
 try{
  const [rows,quiet]=await Promise.all([
   env.DB.prepare('SELECT category,enabled FROM pkr_notification_preferences WHERE event_id=? AND user_id=?').bind(eventId,userId).all<{category:string;enabled:number}>(),
   env.DB.prepare('SELECT start_hour,end_hour,timezone FROM pkr_notification_quiet_hours WHERE event_id=? AND user_id=?').bind(eventId,userId).first<QuietWindow>(),
  ]);
  return evaluateDeliveryPolicy(eventId,rows.results,quiet,at);
 }catch{console.error('Notification preference lookup failed');return unavailablePolicy(eventId,at)}
}
export async function preferenceAllows(env:Env,eventId:string,userId:string,kind:string,at=Math.floor(Date.now()/1000)):Promise<boolean>{
 if(!notificationCentreEnabled(env))return true;
 const policy=await readDeliveryPolicy(env,eventId,userId,at);
 return policy.available&&policy.categories.find(row=>row.category===categoryFor(kind))?.reason==='allowed';
}
// Reuse one authoritative decision per account in a single dispatch, even
// when the same member has several registered devices.
export function deliveryPermission(env:Env,eventId:string,kind:string){
 const decisions=new Map<string,Promise<boolean>>(),at=Math.floor(Date.now()/1000);
 return (userId:string|undefined|null):Promise<boolean>=>{
  if(!notificationCentreEnabled(env))return Promise.resolve(true);
  if(!userId)return Promise.resolve(false);
  let decision=decisions.get(userId);
  if(!decision){decision=preferenceAllows(env,eventId,userId,kind,at);decisions.set(userId,decision)}
  return decision;
 };
}
export async function storeNotification(env:Env,eventId:string,userId:string,payload:NotificationPayload):Promise<void>{
  if(!notificationCentreEnabled(env)||!userId)return;
  const kind=typeof payload.data?.type==='string'?payload.data.type:'general',category=categoryFor(kind);
  if(!supported.has(category))return;
  // Use stable supplied ID where available; fallback is not reused across unrelated event occurrences.
  const key=typeof payload.data?.notificationId==='string'?payload.data.notificationId.slice(0,160):
    crypto.randomUUID();
  try{
    await env.DB.prepare(
      'INSERT OR IGNORE INTO pkr_notification_items(id,event_id,user_id,category,kind,title,body,target,dedup_key) '+
      'SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM event_members WHERE event_id=? AND user_id=?)'
    ).bind(crypto.randomUUID(),eventId,userId,category,kind,payload.title.slice(0,140),
      privateBody(payload,category),targetFor(payload,eventId),kind+':'+key,eventId,userId).run();
  }catch(e){console.error('Notification inbox write failed',e);}
}
export async function storeToMembers(env:Env,eventId:string,payload:NotificationPayload,roles?:readonly string[]):Promise<void>{
  if(!notificationCentreEnabled(env))return;
  try{
    const rows=await env.DB.prepare('SELECT user_id,role FROM event_members WHERE event_id=?').bind(eventId)
      .all<{user_id:string;role:string}>();
    await Promise.allSettled(rows.results.filter(r=>!roles||roles.includes(r.role))
      .map(r=>storeNotification(env,eventId,r.user_id,payload)));
  }catch(e){console.error('Notification membership lookup failed',e);}
}
