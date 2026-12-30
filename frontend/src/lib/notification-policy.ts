// Shared, pure contract for ordinary device notification suppression.
export const notificationCategories=['game','rsvp','results','payment','host'] as const;
export type NotificationCategory=typeof notificationCategories[number];
export type SuppressionReason='allowed'|'category_muted'|'quiet_hours';
export type QuietWindow={start_hour:number;end_hour:number;timezone:string};
export type PolicyRow={category:NotificationCategory;enabled:boolean;reason:SuppressionReason};
export type DeliveryPolicy={event_id:string;available:boolean;checked_at:number;quiet:(QuietWindow&{active:boolean})|null;categories:PolicyRow[]};
const hour=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<24;
export const categoryLabels:Record<NotificationCategory,string>={game:'Game updates',rsvp:'RSVP and waitlist',results:'Results',payment:'Payments',host:'Host requests'};
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export function quietWindowActive(quiet:QuietWindow|null,at:number){
 if(!quiet)return false;
 if(!hour(quiet.start_hour)||!hour(quiet.end_hour)||quiet.start_hour===quiet.end_hour||typeof quiet.timezone!=='string'||!quiet.timezone||quiet.timezone.length>90)throw Error('Invalid saved quiet hours');
 const parts=new Intl.DateTimeFormat('en-AU',{timeZone:quiet.timezone,hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at*1000));
 const localHour=Number(parts.find(p=>p.type==='hour')?.value);
 if(!hour(localHour))throw Error('Local time unavailable');
 return quiet.start_hour<quiet.end_hour?localHour>=quiet.start_hour&&localHour<quiet.end_hour:localHour>=quiet.start_hour||localHour<quiet.end_hour;
}
export function evaluateDeliveryPolicy(eventId:string,preferences:readonly {category:string;enabled:number|boolean}[],quiet:QuietWindow|null,at:number):DeliveryPolicy{
 if(!eventId||!stamp(at)||!Array.isArray(preferences))throw Error('Invalid notification policy');
 const seen=new Set<string>();
 for(const p of preferences){if(!p||!notificationCategories.includes(p.category as NotificationCategory)||seen.has(p.category)||![0,1,true,false].includes(p.enabled))throw Error('Invalid saved alert preference');seen.add(p.category)}
 const active=quietWindowActive(quiet,at);
 return {event_id:eventId,available:true,checked_at:at,quiet:quiet?{start_hour:quiet.start_hour,end_hour:quiet.end_hour,timezone:quiet.timezone,active}:null,categories:notificationCategories.map(category=>{
  const saved=preferences.find(p=>p.category===category)?.enabled;
  const enabled=saved!==0&&saved!==false;
  return {category,enabled,reason:!enabled?'category_muted':active?'quiet_hours':'allowed'};
 })};
}
export const unavailablePolicy=(eventId:string,at:number):DeliveryPolicy=>({event_id:eventId,available:false,checked_at:at,quiet:null,categories:[]});
// A client accepts only a complete, same-club readback consistent with the
// server's timestamp and dispatch calculation. Missing records stay unknown.
export function verifyDeliveryPolicy(value:unknown,eventId:string):DeliveryPolicy{
 if(!value||typeof value!=='object')throw Error('Delivery policy unavailable');
 const v=value as DeliveryPolicy;
 if(v.event_id!==eventId||typeof v.available!=='boolean'||!stamp(v.checked_at)||!Array.isArray(v.categories))throw Error('Delivery policy unavailable');
 if(!v.available){if(v.categories.length||v.quiet!==null)throw Error('Unexpected unavailable policy');return unavailablePolicy(eventId,v.checked_at)}
 if(v.quiet!==null&&(!v.quiet||typeof v.quiet!=='object'||typeof v.quiet.active!=='boolean')||v.categories.length!==notificationCategories.length||v.categories.some(p=>typeof p?.enabled!=='boolean'))throw Error('Incomplete alert preferences');
 const verified=evaluateDeliveryPolicy(eventId,v.categories,v.quiet,v.checked_at);
 if(v.quiet&&v.quiet.active!==verified.quiet?.active||verified.categories.some(p=>v.categories.find(r=>r.category===p.category)?.reason!==p.reason))throw Error('Delivery policy differs from dispatch');
 return verified;
}
export const reasonLabel=(reason:SuppressionReason)=>reason==='category_muted'?'Muted category':reason==='quiet_hours'?'Quiet hours active':'Allowed by club alert preferences';
export function quietWindowLabel(policy:DeliveryPolicy){
 if(!policy.available)return 'Quiet hours not verified';
 const q=policy.quiet;if(!q)return 'Quiet hours off';
 const time=(h:number)=>String(h).padStart(2,'0')+':00';
 return time(q.start_hour)+' – '+time(q.end_hour)+' ('+q.timezone+(q.start_hour>q.end_hour?', overnight':'')+') · '+(q.active?'Active':'Not active');
}
