/** Read-only account membership presentation, never a permission grant.
 * Server role/entitlement checks continue to authorise each protected action.
 * Older/malformed responses, account changes, expiry and offline state are
 * explicitly unverified; no cached snapshot can unlock new access.
 */
export type Membership={accountId:string;plan:'trial'|'starter'|'pro'|'lifetime';active:boolean;hasPayment:boolean;portalAvailable:boolean;freeGame:boolean;freeInProgress:boolean;maxGroups:number|null;maxSeats:number;expires:number|null;serverCheckedAt:number;receivedAt:number};
export type MembershipView={state:'unverified'|'player'|'free_game'|'free_in_progress'|'starter'|'pro'|'lifetime'|'billing_attention';label:string;detail:string;limits:string|null};
const MAX_AGE=300000;
function safePositive(v:unknown):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>0}
export function parseMembership(value:unknown,expectedAccount:string,receivedAt=Date.now()):Membership|null{
 if(!value||typeof value!=='object'||Array.isArray(value)||!expectedAccount||!safePositive(receivedAt))return null;
 const v=value as Record<string,unknown>;
 if(v.id!==expectedAccount||(typeof v.plan!=='string'||!['trial','starter','pro','lifetime'].includes(v.plan))||
   typeof v.is_active!=='boolean'||typeof v.has_payment!=='boolean'||(v.billing_portal_available!==undefined&&typeof v.billing_portal_available!=='boolean')||
   typeof v.free_game_available!=='boolean'||typeof v.free_game_in_progress!=='boolean'||
   !safePositive(v.access_checked_at)||(v.plan_expires_at!==null&&!safePositive(v.plan_expires_at)))return null;
 const plan=v.plan as Membership['plan'],premium=plan==='pro'||plan==='lifetime';
 if(v.max_groups!==(premium?null:1)||v.max_seats!==(premium?15:9))return null;
 if(plan==='starter'||plan==='pro'){
  if(!v.is_active||!v.has_payment||!safePositive(v.plan_expires_at)||v.plan_expires_at<=v.access_checked_at)return null;
 }else if(plan==='lifetime'&&!v.is_active)return null;
 if(plan!=='trial'&&(v.free_game_available||v.free_game_in_progress))return null;
 if(v.free_game_available&&v.free_game_in_progress)return null;
 if(plan==='trial'&&v.is_active!==v.free_game_available)return null;
 return {accountId:expectedAccount,plan,active:v.is_active,hasPayment:v.has_payment,portalAvailable:v.billing_portal_available===true,freeGame:v.free_game_available,freeInProgress:v.free_game_in_progress,
  maxGroups:premium?null:1,maxSeats:premium?15:9,expires:v.plan_expires_at as number|null,serverCheckedAt:v.access_checked_at,receivedAt};
}
const unverified:MembershipView={state:'unverified',label:'Membership not verified',detail:'Refresh your saved account when connected. Your existing club access and records are separate from this status.',limits:null};
export function membershipView(snapshot:Membership|null,accountId:string,connected:boolean,now=Date.now()):MembershipView{
 if(!snapshot||!connected||snapshot.accountId!==accountId||!safePositive(now)||now<snapshot.receivedAt||now-snapshot.receivedAt>=MAX_AGE)return unverified;
 const serverNow=snapshot.serverCheckedAt+Math.floor((now-snapshot.receivedAt)/1000);
 if((snapshot.plan==='starter'||snapshot.plan==='pro')&&(!snapshot.expires||snapshot.expires<=serverNow))return unverified;
 if(snapshot.plan==='lifetime')return {state:'lifetime',label:'Lifetime host access',detail:'Verified account membership. No recurring payment is required for lifetime access.',limits:'Unlimited groups · Up to 15 seats'};
 if(snapshot.plan==='starter'||snapshot.plan==='pro')return {state:snapshot.plan,label:snapshot.plan==='pro'?'Pro host access':'Starter host access',
  detail:'Verified saved membership for this account. The server determines access to individual clubs and game controls.',limits:snapshot.plan==='pro'?'Unlimited groups · Up to 15 seats':'One group · Up to 9 seats'};
 if(snapshot.hasPayment)return {state:'billing_attention',label:'Subscription needs attention',detail:'Your account has a saved subscription reference but paid host access is not currently verified. Refresh your membership or contact the operator for account support.',limits:null};
 if(snapshot.freeInProgress)return {state:'free_in_progress',label:'First-game record in progress',detail:'Your existing first-game record is subject to server verification.',limits:null};
 if(snapshot.freeGame)return {state:'free_game',label:'One free cash game available',detail:'The saved introductory offer is subject to server eligibility and room permissions.',limits:'One group · Up to 9 seats'};
 return {state:'player',label:'Player access',detail:'Invited players do not require a paid host subscription. Your club membership and historical records are separate from host subscription status.',limits:null};
}

// Presentation only. Existing server-side entitlement and billing gates stay authoritative.
// No provider identifier, current card information, renewal promise or purchase link.
export type EntitlementEvidence={source:string;status:string;dateLabel:string|null;date:string|null;checked:string;manageExisting:boolean};
const time=(seconds:number)=>new Date(seconds*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})+' (Brisbane)';
export function entitlementEvidence(snapshot:Membership|null,account:string,connected:boolean,now=Date.now()):EntitlementEvidence|null{
 const view=membershipView(snapshot,account,connected,now);
 if(!snapshot||view.state==='unverified')return null;
 const lifetime=view.state==='lifetime',paid=view.state==='starter'||view.state==='pro',linked=snapshot.hasPayment||snapshot.portalAvailable;
 const ended=view.state==='billing_attention'&&snapshot.expires!==null&&snapshot.expires<=snapshot.serverCheckedAt;
 return {
  source:lifetime?'Complimentary lifetime access':linked?'Stripe — saved billing link':'No paid billing link verified',
  status:lifetime?'Active — no recurring payment required':paid?'Active — saved paid entitlement':ended?'Recorded access expiry has passed':view.state==='billing_attention'?'Paid access not currently verified':view.state==='free_game'?'Introductory first-game offer':view.state==='free_in_progress'?'First game in progress':'Player access — no active paid host plan',
  dateLabel:lifetime?'Renewal':paid?'Recorded paid-through':ended?'Saved access expiry':null,
  date:lifetime?'Not applicable':(paid||ended)&&snapshot.expires!==null?time(snapshot.expires):null,
  checked:time(snapshot.serverCheckedAt),
  manageExisting:!lifetime&&snapshot.portalAvailable
 };
}
export async function readOwnEntitlement(accountId:string,readAccount:()=>Promise<{id:string}>,readPlan:()=>Promise<unknown>,active:()=>boolean=()=>true,now:()=>number=Date.now):Promise<Membership>{
 if(!accountId||!active()||(await readAccount()).id!==accountId||!active())throw Error('The signed-in account changed. Reopen subscription settings.');
 const raw=await readPlan();
 const receivedAt=now(),saved=parseMembership(raw,accountId,receivedAt);
 if(!saved)throw Error('Saved entitlement could not be verified. Refresh your original account.');
 if(!active()||(await readAccount()).id!==accountId||!active()||membershipView(saved,accountId,true,now()).state==='unverified')throw Error('The signed-in account or saved entitlement changed. Recheck your access.');
 return saved;
}
